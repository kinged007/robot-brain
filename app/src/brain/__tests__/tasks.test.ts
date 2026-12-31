import { MAX_HISTORY_CHARS, MAX_ROUNDS, MAX_TASK_MS } from '../brain';
import { claude, claudeReply, config, json, openaiReply, setup, settle, stream } from '../testFakes';

const turnStep = () => openaiReply('', [['turn', { degrees: 30 }]]);
const look = (i: number) => claudeReply([{ type: 'tool_use', id: `l${i}`, name: 'look', input: {} }], 'tool_use');

test('a task of many steps finishes and says what it found', async () => {
  const s = setup();
  for (let i = 0; i < 12; i++) s.replies.push(turnStep());
  s.replies.push(openaiReply('I found the cat.'));
  await s.say('find the cat');
  await settle();
  expect(s.deps.body.turn).toHaveBeenCalledTimes(12);
  expect(s.log.at(-1)).toBe('speak I found the cat.');
  expect(s.chats()[0].body.messages[0].content).toContain('several steps');
});

test(`no step is run after ${MAX_ROUNDS}`, async () => {
  const s = setup();
  for (let i = 0; i <= MAX_ROUNDS; i++) s.replies.push(turnStep());
  await s.say('spin');
  for (let i = 0; i < 10; i++) await settle();
  expect(MAX_ROUNDS).toBe(40);
  expect(s.deps.body.turn).toHaveBeenCalledTimes(MAX_ROUNDS);
  expect(s.log.at(-1)).toBe('speak That took too many steps, so I stopped.');
});

test('no step is run after the time for the command', async () => {
  const s = setup();
  const start = Date.now();
  const clock = jest.spyOn(Date, 'now').mockReturnValue(start);
  s.replies.push(turnStep(), () => {
    clock.mockReturnValue(start + MAX_TASK_MS);
    return stream([turnStep()]);
  });
  await s.say('spin');
  expect(MAX_TASK_MS).toBe(600_000);
  expect(s.deps.body.turn).toHaveBeenCalledTimes(1);
  expect(s.log.at(-1)).toBe('speak That took too long, so I stopped.');
  clock.mockRestore();
});

test('each step can wait for a rate limit', async () => {
  jest.useFakeTimers();
  const s = setup();
  const limited = () => json({ error: { message: 'Rate limit' } }, 429, { 'retry-after': '18' });
  for (let i = 0; i < 3; i++) s.replies.push(limited, turnStep());
  s.replies.push(openaiReply('Done.'));
  s.brain.sendText('spin');
  await jest.advanceTimersByTimeAsync(60_000);
  expect(s.errors).toEqual([]);
  expect(s.deps.body.turn).toHaveBeenCalledTimes(3);
  jest.useRealTimers();
});

test.each(['wake', 'cancel'] as const)('%s stops a task between steps', async (how) => {
  const s = setup();
  s.replies.push(turnStep(), turnStep(), () => new Promise<never>(() => {}));
  await s.say('spin');
  if (how === 'wake') s.brain.wake(9);
  else s.brain.cancel();
  await settle();
  expect(s.chats()).toHaveLength(3);
  expect(s.chats()[2].signal.aborted).toBe(true);
  expect(s.states.at(-1)).toBe('idle');
});

test('a long task keeps the photos and the size of the history bounded with Anthropic', async () => {
  const s = setup(claude());
  for (let i = 0; i < 30; i++) s.replies.push(look(i));
  s.replies.push(claudeReply([{ type: 'text', text: 'No cat.' }]));
  await s.say('find the cat');
  for (let i = 0; i < 10; i++) await settle();

  const requests = s.chats().map((r) => r.body.messages);
  expect(requests).toHaveLength(31);
  const photos = requests.map((messages) => JSON.stringify(messages).match(/"data":"PHOTO"/g)?.length ?? 0);
  expect(Math.max(...photos)).toBeLessThanOrEqual(Math.ceil(MAX_HISTORY_CHARS.anthropic / 6000));
  const restarted = requests.findIndex((messages, i) => i > 0 && messages.length === 1);
  expect(restarted).toBeGreaterThan(0);
  expect(requests[restarted][0].content.map((block: { type: string }) => block.type)).toEqual(['image', 'text']);
  expect(requests[restarted][0].content[1].text).toMatch(/middle of this task[^]*look: Photo taken\.]\nfind the cat$/);
  expect(s.errors).toEqual([]);
  expect(s.log.at(-1)).toBe('speak No cat.');
});

test('long tool results start the history again with the OpenAI schema', async () => {
  const lights = { id: 'h', name: 'read', description: 'Reads', parameters: {}, method: 'GET' as const, url: 'http://x/read', headers: {} };
  const s = setup(config({ httpTools: [lights] }));
  const fetch = s.deps.fetch;
  s.deps.fetch = (async (url: string, init: RequestInit) =>
    url.startsWith('http://x/') ? new Response('a'.repeat(3900)) : fetch(url, init)) as typeof globalThis.fetch;
  for (let i = 0; i < 12; i++) s.replies.push(openaiReply('', [['read', {}]]));
  s.replies.push(openaiReply('Read.'));
  await s.say('read it all');
  for (let i = 0; i < 10; i++) await settle();

  const sizes = s.chats().map((r) => JSON.stringify(r.body.messages.slice(1)).length);
  expect(Math.max(...sizes)).toBeLessThan(MAX_HISTORY_CHARS.openai + 500);
  const last = s.chats().at(-1)!.body.messages;
  expect(last.map((m: { role: string }) => m.role)[1]).toBe('user');
  expect(JSON.stringify(last)).toContain('aaaa');
  expect(s.errors).toEqual([]);
});
