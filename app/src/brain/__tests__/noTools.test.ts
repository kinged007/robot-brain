import { claude, claudeReply, config, json, openaiReply, setup } from '../testFakes';

const rejections = [
  ['Ollama', 400, 'registry.ollama.ai/library/gemma3:4b does not support tools'],
  ['Groq', 400, '`tool calling` is not supported with this model'],
  ['OpenRouter', 404, 'No endpoints found that support tool use. Try disabling "move".'],
  ['vLLM', 400, '"auto" tool choice requires --enable-auto-tool-choice and --tool-call-parser to be set'],
  ['llama.cpp', 500, 'tools param requires --jinja flag'],
] as const;

const off = { enabledTools: [], httpTools: [] };
const reject = (status: number, message: string) => () => json({ error: { message } }, status);

const cases = rejections.flatMap(([name, status, message]) =>
  [true, false].map((on) => [name, on ? 'on' : 'off', status, message] as const),
);

test.each(cases)('%s rejects tools, which are %s', async (_name, tools, status, message) => {
  const s = setup(config(tools === 'on' ? {} : off));
  s.replies.push(reject(status, message), openaiReply('Hello.'), openaiReply('Again.'));
  await s.say('hi');
  await s.say('once more');

  const chats = s.chats().map((r) => r.body);
  expect(chats).toHaveLength(3);
  expect(chats[0].tools.length).toBeGreaterThan(0);
  for (const body of chats.slice(1)) {
    expect(body.tools).toBeUndefined();
    expect(body.messages[0].content).not.toMatch(/end_conversation|drive|returned by tools/);
  }
  expect(chats[1].messages.slice(1)).toEqual([{ role: 'user', content: 'hi' }]);
  expect(chats[2].messages.slice(1).map((m: { role: string }) => m.role)).toEqual(['user', 'assistant', 'user']);
  expect(s.log).toEqual(expect.arrayContaining(['speak Hello.', 'speak Again.']));
  expect(s.errors).toEqual(tools === 'on' ? [expect.stringContaining('"llm" cannot use tools')] : []);
});

test('the Anthropic schema does the same', async () => {
  const s = setup(claude());
  s.replies.push(reject(400, rejections[0][2]), claudeReply([{ type: 'text', text: 'Hello.' }]));
  await s.say('hi');
  expect(s.chats()[1].body.tools).toBeUndefined();
  expect(s.chats()[1].body.messages).toHaveLength(1);
  expect(s.log).toContain('speak Hello.');
});

test('a rejection later in a conversation starts a new one without repeating what was done', async () => {
  const s = setup();
  s.replies.push(
    openaiReply('', [['move', { centimeters: 10 }]]),
    reject(400, rejections[1][2]),
    openaiReply('Done.'),
  );
  await s.say('move');
  const { messages } = s.chats()[2].body;
  expect(messages).toHaveLength(2);
  expect(messages[1].content).toContain('[You already did this: move 10 cm');
  expect(s.deps.body.move).toHaveBeenCalledTimes(1);
});

test.each([
  "Invalid schema for function 'lights': object schema missing properties.",
  "'tools': array too long. Expected an array with maximum length 128.",
  'registry.ollama.ai/library/gemma3:4b does not support thinking',
])('another rejection is reported: %s', async (message) => {
  const s = setup();
  s.replies.push(reject(400, message));
  await s.say('hi');
  expect(s.chats()).toHaveLength(1);
  expect(s.errors).toEqual([expect.stringContaining('rejected the request (400)')]);
});

test('another model is tried with tools again', async () => {
  const s = setup();
  s.replies.push(reject(400, rejections[0][2]), openaiReply('Hello.'), openaiReply('Hello.'));
  await s.say('hi');
  s.brain.configure(config({ llm: { providerId: 'o', model: 'other', maxTokens: 500 } }), 'hey robot');
  await s.say('hi');
  expect(s.chats()[2].body.tools.length).toBeGreaterThan(0);
});
