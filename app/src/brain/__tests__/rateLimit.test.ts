import { createMemory } from '../memory';
import { claude, claudeReply, config, Handler, json, openaiReply, Request, setup, stream } from '../testFakes';
import { DEFAULT_HOME } from '../homeConfig';

beforeEach(() => jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask'] }));
afterEach(() => jest.useRealTimers());

const reject =
  (status: number, message = 'slow down', headers: Record<string, string> = {}): Handler =>
  () =>
    json({ error: { message } }, status, headers);

const tpm = (limit: number, requested: number, wait?: string) =>
  `Rate limit reached on tokens per minute (TPM): Limit ${limit}, Used 100, Requested ${requested}.` +
  (wait ? ` Please try again in ${wait}. Need more tokens?` : '');

type Setup = ReturnType<typeof setup>;

const run = (ms = 0) => jest.advanceTimersByTimeAsync(ms);

/** `say` and `hear` without real timers. */
async function say(s: Setup, text: string) {
  s.brain.sendText(text);
  await run();
}

async function hear(s: Setup, transcript: string, id = 1) {
  s.transcripts.push(transcript);
  s.brain.capture(id, new TextEncoder().encode('WAV'));
  await run();
}

test.each([
  ['the header', reject(429, 'slow down', { 'retry-after': '3' }), 3000],
  ['seconds in the message', reject(429, tpm(8000, 2000, '2.91s')), 2910],
  ['minutes and milliseconds', reject(429, 'Please try again in 0m19s500ms.'), 19_500],
])('waits as long as %s says, then repeats the request', async (_, rejection, ms) => {
  const s = setup();
  s.replies.push(rejection, openaiReply('Ok.'));
  await say(s, 'hi');
  await run(ms - 1);
  expect(s.chats()).toHaveLength(1);
  expect(s.states.at(-1)).toBe('thinking');
  await run(1);
  expect(s.chats()).toHaveLength(2);
  expect(s.chats()[1].body).toEqual(s.chats()[0].body);
  expect(s.log).toContain('speak Ok.');
  expect(s.errors).toEqual([]);
});

test.each([
  [reject(429, 'Please try again in 1m2.5s.'), 'Groq rate limit reached. Try again in 63 s.'],
  [reject(429, 'slow down', { 'retry-after': '21' }), 'Groq rate limit reached. Try again in 21 s.'],
  [reject(429), 'Groq rate limit reached. Try again shortly.'],
])('reports a long or unknown wait and keeps the history', async (rejection, message) => {
  const s = setup();
  s.replies.push(openaiReply('Hi.'), rejection, openaiReply('Ok.'));
  await say(s, 'hi');
  await say(s, 'wave');
  expect(s.errors).toEqual([message]);
  await say(s, 'again');
  expect(s.chats()[2].body.messages.map((m: any) => m.content).slice(1)).toEqual(['hi', 'Hi.', 'again']);
});

test.each([
  ['requests per minute', 'Rate limit reached on requests per minute (RPM): Limit 30, Used 30, Requested 1.'],
  ['an unstated reason', 'slow down'],
  ['tokens per minute', tpm(8000, 2000)],
])('a follow-up that meets a limit on %s is answered after the wait, with the conversation', async (_, message) => {
  const s = setup();
  s.replies.push(openaiReply('Hi.'), openaiReply('Sunny.'), reject(429, message, { 'retry-after': '8' }), openaiReply('Rain.'));
  await say(s, 'hi');
  await say(s, 'weather today?');
  await say(s, 'and tomorrow?');
  await run(8000);
  expect(s.log).toContain('speak Rain.');
  expect(s.errors).toEqual([]);
  expect(s.chats()[3].body.messages).toEqual(s.chats()[2].body.messages);
});

test('a longer wait than for tokens is kept for other limits', async () => {
  const s = setup();
  s.replies.push(openaiReply('Hi.'), reject(429, 'requests per minute (RPM)', { 'retry-after': '18' }), openaiReply('Ok.'));
  await say(s, 'hi');
  await say(s, 'again');
  await run(18_000);
  expect(s.log).toContain('speak Ok.');
  expect(s.chats()[2].body.messages).toEqual(s.chats()[1].body.messages);
});

const contents = (request: Request) => request.body.messages.slice(1).map((m: any) => m.content);

describe.each([false, true])('a limit that drops the older history, memory %s', (on) => {
  const start = async () => {
    const memory = createMemory({ read: async () => null, write: () => {} });
    const s = setup(config({ memory: on }), memory);
    s.replies.push(openaiReply('Hi.'), openaiReply('Sunny.'));
    await say(s, 'hi');
    await say(s, 'weather today?');
    return s;
  };

  test.each([
    ['413', reject(413)],
    ['429 for its size', reject(429, tpm(8000, 9000, '1s'))],
    ['tokens per minute after 11 s', reject(429, tpm(8000, 2000, '11s'))],
  ])('keeps the latest exchange after %s', async (_, rejection) => {
    const s = await start();
    s.replies.push(rejection, openaiReply('Rain.'));
    await say(s, 'and tomorrow?');
    expect(contents(s.chats()[3])).toEqual(['weather today?', 'Sunny.', 'and tomorrow?']);
    expect(s.errors).toEqual([]);
  });

  test('drops it too when the request still does not fit', async () => {
    const s = await start();
    s.replies.push(reject(413), reject(413), openaiReply('Rain.'));
    await say(s, 'and tomorrow?');
    expect(s.chats()).toHaveLength(5);
    expect(contents(s.chats()[4]).at(-1)).toContain('and tomorrow?');
    expect(contents(s.chats()[4])).toHaveLength(1);
    expect(s.errors).toEqual([]);
  });
});

test('the kept exchange has no tool calls or results', async () => {
  const s = setup();
  s.replies.push(openaiReply('', move), openaiReply('There.'), reject(413), openaiReply('Ok.'));
  await say(s, 'come here');
  await say(s, 'thanks');
  expect(contents(s.chats()[3])).toEqual(['come here', 'There.', 'thanks']);
  expect(s.chats()[3].body.messages.some((m: any) => m.role === 'tool' || m.tool_calls)).toBe(false);
});

test('waits at most 30 s in one turn', async () => {
  const s = setup();
  const wait = reject(429, 'slow down', { 'retry-after': '14' });
  s.replies.push(wait, wait, wait);
  await say(s, 'hi');
  await run(60_000);
  expect(s.chats()).toHaveLength(3);
  expect(s.errors).toEqual(['Groq rate limit reached. Try again in 14 s.']);
});

test('stops waiting at once on abort', async () => {
  const s = setup();
  s.replies.push(reject(429, 'slow down', { 'retry-after': '20' }), openaiReply('Ok.'));
  await say(s, 'hi');
  s.brain.wake(1);
  await say(s, 'again');
  expect(s.chats()).toHaveLength(2);
  expect(s.log).toContain('speak Ok.');
  await run(30_000);
  expect(s.chats()).toHaveLength(2);
  expect(s.errors).toEqual([]);
});

test('waits during transcription too, from the same time budget', async () => {
  const s = setup();
  s.transcripts.push(reject(429, 'slow down', { 'retry-after': '18' }));
  s.replies.push(reject(429, 'slow down', { 'retry-after': '13' }));
  await hear(s, 'hey robot go');
  await run(18_000);
  expect(s.log).toContain('heard go');
  expect(s.errors).toEqual(['Groq rate limit reached. Try again in 13 s.']);
});

test('speech does not wait', async () => {
  const s = setup(config({ tts: { kind: 'server', providerId: 'o', model: 'tts', voice: 'v' } }));
  s.speech.push(reject(429, 'slow down', { 'retry-after': '2' }));
  s.replies.push(openaiReply('Ok.'));
  await say(s, 'hi');
  expect(s.log).toContain('speak Ok.');
  expect(s.errors).toEqual(['Speech failed, using the device voice. Groq rate limit reached. Try again in 2 s.']);
});

const move: [string, unknown][] = [['move', { centimeters: 30 }]];

test.each([
  ['413', reject(413)],
  ['429', reject(429, tpm(8000, 9000, '1s'))],
])('openai: after %s in the middle of a turn, only older history is trimmed', async (_, rejection) => {
  const s = setup();
  s.replies.push(openaiReply('Hi.'), openaiReply('', move), rejection, openaiReply('Done.'));
  await say(s, 'hi');
  await say(s, 'come here');

  expect(s.deps.body.move).toHaveBeenCalledTimes(1);
  expect(s.chats()[3].body.messages.slice(1)).toMatchObject([
    { role: 'user', content: 'hi' },
    { role: 'assistant', content: 'Hi.' },
    { role: 'user', content: 'come here' },
    { role: 'assistant', tool_calls: [{ id: 'c0' }] },
    { role: 'tool', tool_call_id: 'c0', content: 'Moved 30 cm' },
  ]);
  expect(s.errors).toEqual([]);
});

test.each([
  [4000, 2000],
  [600, 512],
])('retries a request that is too large by itself with fewer than %i tokens', async (maxTokens, retried) => {
  const s = setup(config({ llm: { providerId: 'o', model: 'llm', maxTokens } }));
  s.replies.push(openaiReply('', move), reject(413), openaiReply('Done.'));
  await say(s, 'come here');
  expect(s.chats().map((r) => r.body.max_tokens)).toEqual([maxTokens, maxTokens, retried]);
  expect(s.deps.body.move).toHaveBeenCalledTimes(1);
  expect(s.errors).toEqual([]);
});

test('retries with fewer tokens once, and not at the minimum', async () => {
  const s = setup(config({ llm: { providerId: 'o', model: 'llm', maxTokens: 4000 } }));
  s.replies.push(reject(429, tpm(1000, 5000)), reject(413));
  await say(s, 'hi');
  expect(s.chats()).toHaveLength(2);
  s.brain.configure(config({ llm: { providerId: 'o', model: 'llm', maxTokens: 512 } }), 'hey robot');
  s.replies.push(reject(413));
  await say(s, 'hi');
  expect(s.chats()).toHaveLength(3);
  expect(s.errors).toHaveLength(2);
});

test('anthropic: repeats the command with a note when the history is too large', async () => {
  const s = setup(claude());
  s.replies.push(
    claudeReply([{ type: 'text', text: 'Hi.' }]),
    claudeReply([{ type: 'tool_use', id: 't', name: 'move', input: { centimeters: 30 } }], 'tool_use'),
    reject(413),
    claudeReply([{ type: 'text', text: 'Done.' }]),
  );
  await say(s, 'hi');
  await say(s, 'come here');
  const { messages } = s.chats()[3].body;
  expect(messages).toHaveLength(3);
  expect(messages[2].content[0].text).toMatch(/^\[You already did this: move 30 cm/);
  expect(s.deps.body.move).toHaveBeenCalledTimes(1);
});

/** 8000 tokens per minute, refilled continuously, with `max_tokens` counted up front. */
function tokenBucket() {
  const rate = 8000 / 60_000;
  let tokens = 8000;
  let last = Date.now();
  return (request: Request) => {
    tokens = Math.min(8000, tokens + (Date.now() - last) * rate);
    last = Date.now();
    const cost = Math.ceil(request.text.length / 4) + request.body.max_tokens;
    if (cost > tokens) {
      const wait = `${((cost - tokens) / rate / 1000).toFixed(2)}s`;
      return json({ error: { message: tpm(8000, cost, wait) } }, 429);
    }
    tokens -= cost;
    const after = request.body.messages.at(-1).role === 'tool';
    return stream([after ? openaiReply('Turned left.') : openaiReply('', [['turn', { degrees: -90 }]])]);
  };
}

test.each([false, true])('keeps up with a tokens-per-minute limit at one command per 30 s, memory %s', async (on) => {
  const memory = createMemory({ read: async () => null, write: () => {} });
  const s = setup(config({ memory: on, llm: { providerId: 'o', model: 'llm', maxTokens: 1024 } }), memory);
  const bucket = tokenBucket();
  for (let i = 0; i < 400; i++) s.replies.push(bucket);
  for (let i = 0; i < 60; i++) {
    const before = Date.now();
    await say(s, 'turn left');
    await run(30_000 - (Date.now() - before));
  }
  expect(s.errors).toEqual([]);
  expect(s.deps.body.turn).toHaveBeenCalledTimes(60);
  expect(s.log.filter((l) => l === 'speak Turned left.')).toHaveLength(60);
});

test.each([false, true])('a task of 30 steps finishes within 8000 tokens per minute, memory %s', async (on) => {
  const memory = createMemory({ read: async () => null, write: () => {} });
  const s = setup(config({ memory: on, llm: { providerId: 'o', model: 'llm', maxTokens: 1024 } }), memory);
  let tokens = 8000;
  let last = Date.now();
  let steps = 0;
  const step = (request: Request) => {
    tokens = Math.min(8000, tokens + ((Date.now() - last) * 8000) / 60_000);
    last = Date.now();
    const cost = Math.ceil(request.text.length / 4) + request.body.max_tokens;
    if (cost > tokens) {
      const wait = `${(((cost - tokens) * 60) / 8000).toFixed(2)}s`;
      return json({ error: { message: tpm(8000, cost, wait) } }, 429);
    }
    tokens -= cost;
    return stream([steps++ < 30 ? openaiReply('', [['turn', { degrees: 30 }]]) : openaiReply('Found it.')]);
  };
  for (let i = 0; i < 200; i++) s.replies.push(step);
  s.brain.sendText('find the cat');
  await run(9 * 60_000);
  expect(s.errors).toEqual([]);
  expect(s.deps.body.turn).toHaveBeenCalledTimes(30);
  expect(s.log.at(-1)).toBe('speak Found it.');
});

test.each([false, true])('keeps up with one command per 40 s with the ready-made tools on, memory %s', async (on) => {
  const memory = createMemory({ read: async () => null, write: () => {} });
  const llm = { providerId: 'o', model: 'llm', maxTokens: 1024 };
  const s = setup(config({ memory: on, llm, home: DEFAULT_HOME }), memory);
  const bucket = tokenBucket();
  for (let i = 0; i < 400; i++) s.replies.push(bucket);
  for (let i = 0; i < 60; i++) {
    const before = Date.now();
    await say(s, 'turn left');
    await run(40_000 - (Date.now() - before));
  }
  expect(JSON.stringify(s.chats()[0].body.tools)).toContain('look_up');
  expect(s.errors).toEqual([]);
  expect(s.log.filter((l) => l === 'speak Turned left.')).toHaveLength(60);
});
