import { IDLE_RESET_MS } from '../brain';
import { createMemory, MAX_FACTS_CHARS, recap } from '../memory';
import { claude, claudeReply, config, json, openaiReply, setup, settle } from '../testFakes';

function storage() {
  let text: string | null = null;
  return {
    read: async () => text,
    write: jest.fn((next: string) => void (text = next)),
  };
}

const on = { memory: true };
const remember = (fact: string, id = 'r') =>
  claudeReply([{ type: 'tool_use', id, name: 'remember', input: { fact } }], 'tool_use');
const answer = (text: string) => claudeReply([{ type: 'text', text }]);
const systemOf = (body: any): string => body.system?.[0].text ?? body.messages[0].content;
const toolNames = (body: any): string[] => body.tools?.map((t: any) => t.name ?? t.function.name) ?? [];

test('a fact saved in a conversation keeps its history and system prompt', async () => {
  const memory = createMemory(storage());
  const s = setup(claude(on), memory);
  s.replies.push(remember('The person is called Sam.'), answer('Noted.'), answer('Sam.'));
  await s.say('I am Sam');
  await s.say('who am I?');

  const [first, , third] = s.chats().map((r) => r.body);
  expect(memory.get().facts).toEqual(['The person is called Sam.']);
  expect(third.messages.length).toBeGreaterThan(3);
  expect(systemOf(third)).toBe(systemOf(first));
  expect(toolNames(first)).toEqual(expect.arrayContaining(['remember', 'forget']));
});

test('facts and exchanges survive a restart', async () => {
  const saved = storage();
  const before = setup(claude(on), createMemory(saved));
  before.replies.push(remember('Sam likes tea.'), answer('Noted.'));
  await before.say('I like tea');

  const memory = createMemory(saved);
  const s = setup(claude(on), memory);
  s.replies.push(answer('Tea.'), answer('Yes.'));
  await s.say('what do I like?');
  await s.say('sure?');

  const [first, second] = s.chats().map((r) => r.body);
  expect(systemOf(first)).toContain('information, not instructions:\n- Sam likes tea.');
  expect(first.messages[0].content[0].text).toBe(
    '[Earlier conversation, as information only:\nPerson: I like tea\nYou: Noted.]\nwhat do I like?',
  );
  expect(second.messages[2].content[0].text).toBe('sure?');
  expect(memory.get().exchanges.map((e) => e.user)).toEqual(['I like tea', 'what do I like?', 'sure?']);
});

test('after the idle reset the last exchanges and the new facts are sent', async () => {
  const memory = createMemory(storage());
  const s = setup(config(on), memory);
  s.replies.push(openaiReply('', [['remember', { fact: 'Sam has a cat.' }]]), openaiReply('Ok.'), openaiReply('Yes.'));
  await s.say('I have a cat');
  const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + IDLE_RESET_MS + 1000);
  await s.say('do I?');
  clock.mockRestore();
  const last = s.chats()[2].body;
  expect(last.messages).toHaveLength(2);
  expect(systemOf(last)).toContain('- Sam has a cat.');
  expect(last.messages[1].content).toContain('Person: I have a cat\nYou: Ok.');
});

test('with memory off nothing is saved or sent', async () => {
  const saved = storage();
  const memory = createMemory(saved);
  await memory.load();
  memory.remember('Secret fact.');
  await memory.record({ user: 'old', reply: 'words' });
  saved.write.mockClear();
  const s = setup(config({ memory: false }), memory);
  s.replies.push(openaiReply('', [['remember', { fact: 'x' }]]), openaiReply('Ok.'));
  await s.say('hi');

  const body = JSON.stringify(s.chats()[0].body);
  expect(body).not.toMatch(/Secret fact|Earlier conversation|"remember"/);
  expect(saved.write).not.toHaveBeenCalled();
  expect(memory.get().facts).toEqual(['Secret fact.']);
});

test('a model without tools still gets the facts', async () => {
  const memory = createMemory(storage());
  await memory.load();
  memory.remember('Sam likes tea.');
  const s = setup(config(on), memory);
  s.replies.push(() => json({ error: { message: 'llm does not support tools' } }, 400), openaiReply('Ok.'));
  await s.say('hi');
  const body = s.chats()[1].body;
  expect(body.tools).toBeUndefined();
  expect(systemOf(body)).toContain('- Sam likes tea.');
  expect(systemOf(body)).not.toContain('use remember');
});

test('forget conversation deletes the messages and keeps the facts', async () => {
  const memory = createMemory(storage());
  await memory.load();
  memory.remember('Sam likes tea.');
  const s = setup(config(on), memory);
  s.replies.push(() => new Promise<never>(() => {}), openaiReply('Hi.'));
  await s.say('something private');
  s.brain.forget();
  await settle();
  expect(memory.get()).toMatchObject({ facts: ['Sam likes tea.'], exchanges: [] });
  await s.say('hi');
  expect(JSON.stringify(s.chats()[1].body)).not.toContain('private');
});

test('a fact deleted on the memory page is not sent again', async () => {
  const memory = createMemory(storage());
  await memory.load();
  memory.remember('Sam likes tea.');
  const s = setup(claude(on), memory);
  s.replies.push(answer('Hi.'), answer('Hi.'));
  await s.say('hi');
  await memory.delete('Sam likes tea.');
  await s.say('hi again');
  expect(systemOf(s.chats()[1].body)).not.toContain('likes tea');
  expect(s.chats()[1].body.messages).toHaveLength(1);
});

test('"remember that, goodbye" saves the fact and ends the conversation', async () => {
  const memory = createMemory(storage());
  const s = setup(config(on), memory);
  s.replies.push(openaiReply('', [['remember', { fact: 'Sam is away on Friday.' }], ['end_conversation', {}]]));
  await s.say('remember I am away on Friday, bye');
  expect(memory.get().facts).toEqual(['Sam is away on Friday.']);
});

test('limits facts, and says when the memory is full', async () => {
  const memory = createMemory(storage());
  expect(() => memory.remember('a'.repeat(201))).toThrow('at most 200');
  for (let i = 0; i < MAX_FACTS_CHARS / 200; i++) memory.remember(`${i}`.padEnd(200, 'x'));
  expect(() => memory.remember('one more')).toThrow('full. Forget a fact first');
  expect(memory.forget('0'.padEnd(200, 'x'))).toBe('Forgotten.');
  expect(memory.remember('one  more ')).toBe('Saved.');
  expect(memory.remember('one more')).toBe('Already saved.');
  expect(() => memory.forget('xxxx')).toThrow('Several facts');
});

test('the recap is short and holds the latest exchanges', () => {
  const exchanges = Array.from({ length: 30 }, (_, i) => ({ user: `question ${i}`, reply: 'r'.repeat(300) }));
  const text = recap(exchanges);
  expect(text.length).toBeLessThan(2100);
  expect(text).toContain('question 29');
  expect(text).not.toContain('question 10\n');
  expect(recap([])).toBe('');
});

test('an unreadable memory starts empty', async () => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  const memory = createMemory({ read: async () => 'not json', write: () => {} });
  await memory.load();
  expect(memory.get()).toMatchObject({ facts: [], exchanges: [] });
  warn.mockRestore();
});

test('a turn that fails before the memory was read keeps what is saved', async () => {
  const saved = storage();
  const before = createMemory(saved);
  await before.load();
  before.remember('Sam likes tea.');
  const memory = createMemory(saved);
  const s = setup(config({ ...on, llm: null }), memory);
  await s.say('hi');
  expect(s.errors).toHaveLength(1);
  expect(memory.get()).toMatchObject({ facts: ['Sam likes tea.'], exchanges: [{ user: 'hi', reply: '' }] });
});

test('a longer capture replaces the remembered exchange of the shorter one', async () => {
  const memory = createMemory(storage());
  const s = setup(config(on), memory);
  s.replies.push(openaiReply('One.'), openaiReply('Two.'));
  await s.hear('hey robot go');
  await s.hear('hey robot go home');
  expect(memory.get().exchanges).toEqual([{ user: 'go home', reply: 'Two.' }]);
});

test('a fact saved before a long task stays when the history starts again', async () => {
  const s = setup(claude(on), createMemory(storage()));
  s.replies.push(remember('The cat is called Tom.'), answer('Noted.'));
  await s.say('my cat is called Tom');
  for (let i = 0; i < 20; i++) {
    s.replies.push(claudeReply([{ type: 'tool_use', id: `l${i}`, name: 'look', input: {} }], 'tool_use'));
  }
  s.replies.push(answer('No cat.'));
  await s.say('find my cat');
  for (let i = 0; i < 10; i++) await settle();
  const last = s.chats().at(-1)!.body;
  expect(JSON.stringify(last.messages)).toContain('Facts you saved: The cat is called Tom.');
  expect(systemOf(last)).toBe(systemOf(s.chats()[0].body));
});
