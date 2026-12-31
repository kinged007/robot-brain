import { listModels } from '..';
import { ANTHROPIC, json, OPENAI, openaiReply, setup, stream } from '../testFakes';

test.each([
  [401, 'Groq refused the API key. Check the key in settings.'],
  [404, 'Groq does not have the model "llm", or its address is wrong. Check both in settings.'],
  [429, 'Groq rate limit reached. Try again in 25 s.'],
  [503, 'Groq is overloaded. Try again shortly.'],
  [502, 'Groq had a server error (502). Try again.'],
  [400, 'Groq rejected the request (400): bad key ***'],
])('explains status %i', async (status, message) => {
  const s = setup();
  s.replies.push(() => json({ error: { message: 'bad key secret-key-o' } }, status, { 'retry-after': '24.5' }));
  await s.say('hi');
  expect(s.errors).toEqual([message]);
  expect(s.states.at(-1)).toBe('idle');
});

test('explains an unreachable server without quoting the failure', async () => {
  const s = setup();
  s.replies.push(() => Promise.reject(new TypeError('failed with secret-key-o')));
  await s.say('hi');
  expect(s.errors).toEqual(['Cannot reach Groq. Check the address and your network.']);
});

test('gives up on a stream that stalls', async () => {
  jest.useFakeTimers();
  const s = setup();
  s.replies.push(() => stream([], true));
  s.brain.sendText('hi');
  await jest.advanceTimersByTimeAsync(121_000);
  jest.useRealTimers();
  expect(s.errors).toEqual(['Groq did not answer in time. Check that the server is running.']);
});

test('reports a cut off stream, and drops the failed turn', async () => {
  const s = setup();
  s.replies.push('data: {"choices":[{"delta":{"content":"He"}}]}\n\n', openaiReply('Ok.'));
  await s.say('hi');
  await s.say('again');
  expect(s.errors).toEqual(['The reply from Groq was cut off. Try again.']);
  expect(s.chats()[1].body.messages).toHaveLength(2);
});

test('explains a reply that is not valid', async () => {
  const s = setup();
  s.replies.push('data: <html>\n\n');
  await s.say('hi');
  expect(s.errors).toEqual(['Groq sent a reply that could not be read.']);
});

const signal = new AbortController().signal;

test.each([
  [OPENAI, 'https://groq.test/openai/v1/models', { Authorization: 'Bearer k' }],
  [ANTHROPIC, 'https://api.anthropic.com/v1/models?limit=1000', { 'x-api-key': 'k' }],
])('lists models for $schema', async (provider, url, headers) => {
  const fetcher = jest.fn(async () => json({ data: [{ id: 'b' }, { id: 'a' }, {}] }));
  await expect(listModels(provider, 'k', fetcher, signal)).resolves.toEqual(['a', 'b']);
  expect(fetcher).toHaveBeenCalledWith(url, expect.objectContaining({ headers: expect.objectContaining(headers) }));
});

test('listModels explains a wrong key and a wrong address', async () => {
  await expect(listModels(OPENAI, 'k', async () => json({}, 401), signal)).rejects.toThrow('refused the API key');
  await expect(listModels(OPENAI, null, async () => json({}), signal)).rejects.toThrow('sent no model list');
});

const OPENROUTER = { ...OPENAI, baseUrl: 'https://openrouter.ai/api/v1' };

test.each([
  ['llm', 'https://openrouter.ai/api/v1/models'],
  ['stt', 'https://openrouter.ai/api/v1/models?output_modalities=transcription'],
  ['tts', 'https://openrouter.ai/api/v1/models?output_modalities=speech'],
] as const)('checks an OpenRouter key on its own and lists the %s models', async (purpose, url) => {
  const fetcher = jest.fn(async (requested: string) => json({ data: [{ id: requested }] }));
  await expect(listModels(OPENROUTER, 'k', fetcher as never, signal, purpose)).resolves.toEqual([url]);
  expect(fetcher.mock.calls.map(([called]) => called)).toEqual(['https://openrouter.ai/api/v1/key', url]);
});

test('lists the OpenRouter language models for the connection test, and refuses a bad key', async () => {
  const fetcher = jest.fn(async (requested: string) => json({ data: [{ id: requested }] }));
  await expect(listModels(OPENROUTER, null, fetcher as never, signal)).resolves.toEqual([
    'https://openrouter.ai/api/v1/models',
  ]);
  await expect(listModels(OPENROUTER, 'bad', async () => json({}, 401), signal)).rejects.toThrow('refused the API key');
});
