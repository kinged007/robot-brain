import { synthesize } from '../audioApi';
import { DEEPGRAM_MODEL, DEEPGRAM_VOICE, deepgramVoices } from '../deepgram';
import { fetchModels } from '../models';
import { config, json, OPENAI, openaiReply, setup } from '../testFakes';
import type { Provider } from '../types';

const provider: Provider = { id: 'd', name: 'Deepgram', schema: 'deepgram', baseUrl: 'https://api.deepgram.com' };
const server = { provider, apiKey: 'secretkey', model: DEEPGRAM_MODEL };
const signal = new AbortController().signal;

const fetcher = (...responses: Response[]) => jest.fn(async (_url: string, _init: RequestInit) => responses.shift()!);
const as = (f: ReturnType<typeof fetcher>) => f as unknown as typeof fetch;

const voice = (name: string, language = 'en', architecture = 'aura-2', metadata = {}) => ({
  canonical_name: `${architecture}-${name}-${language}`,
  name,
  architecture,
  languages: [language],
  metadata: { accent: 'American', tags: ['feminine'], display_name: null, ...metadata },
});
const list = () =>
  json({
    tts: [
      voice('alvaro', 'es', 'aura-2', { accent: 'Peninsular', tags: ['masculine'] }),
      voice('zeus'),
      voice('old', 'en', 'aura'),
      voice('amalthea', 'en', 'aura-2', { accent: null, display_name: 'Amalthea' }),
      voice('thalia'),
    ],
  });

test('requests mp3 speech with the voice as the model and a token header', async () => {
  const f = fetcher(new Response('mp3', { headers: { 'content-type': 'audio/mpeg' } }));
  const audio = await synthesize(as(f), server, DEEPGRAM_VOICE, 'Hi.', signal);
  const [url, init] = f.mock.calls[0];
  expect(url).toBe('https://api.deepgram.com/v1/speak?model=aura-2-thalia-en&encoding=mp3&mip_opt_out=true');
  expect(init.headers).toEqual({ 'content-type': 'application/json', Authorization: 'Token secretkey' });
  expect(JSON.parse(init.body as string)).toEqual({ text: 'Hi.' });
  expect(audio.mediaType).toBe('audio/mpeg');
});

test.each([
  [401, 'refused the API key'],
  [402, 'credit is used up'],
  [429, 'rate limit reached'],
  [400, '(400): bad ***'],
])('explains %i without the key', async (status, message) => {
  const error = json({ err_code: 'x', err_msg: 'bad secretkey', request_id: 'r' }, status);
  const failure = await synthesize(as(fetcher(error)), server, DEEPGRAM_VOICE, 'Hi.', signal).catch((e) => e);
  expect(failure.message).toContain(message);
  expect(failure.message + failure.detail).not.toContain('secretkey');
});

test('lists the aura-2 voices by name, accent and gender, the default first and then English', async () => {
  await expect(deepgramVoices(as(fetcher(list())), server, signal)).resolves.toEqual([
    { value: DEEPGRAM_VOICE, label: 'Thalia, American, feminine' },
    { value: 'aura-2-amalthea-en', label: 'Amalthea, en, feminine' },
    { value: 'aura-2-zeus-en', label: 'Zeus, American, feminine' },
    { value: 'aura-2-alvaro-es', label: 'Alvaro, Peninsular, masculine' },
  ]);
});

test('rejects a wrong key although the voice list would answer', async () => {
  const f = fetcher(new Response('Invalid credentials.', { status: 401 }), list());
  await expect(fetchModels(provider, 'wrong', as(f), signal, 'llm')).rejects.toThrow('refused the API key');
  expect(f.mock.calls.map(([url]) => url)).toEqual(['https://api.deepgram.com/v1/auth/token']);
});

test('accepts a key that passes the check', async () => {
  const f = fetcher(json({}), list());
  await expect(fetchModels(provider, 'good', as(f), signal, 'tts')).resolves.toHaveLength(4);
});

test('leaves out the opt-out when model improvement is allowed', async () => {
  const f = fetcher(new Response('mp3'));
  await synthesize(as(f), server, DEEPGRAM_VOICE, 'Hi.', signal, true);
  expect(f.mock.calls[0][0]).not.toContain('mip_opt_out');
});

test.each([undefined, false, true])('the brain sends the setting %s with each sentence', async (modelImprovement) => {
  const tts = { kind: 'server', providerId: 'd', model: DEEPGRAM_MODEL, voice: DEEPGRAM_VOICE, modelImprovement } as const;
  const s = setup(config({ providers: [OPENAI, provider], tts }));
  s.replies.push(openaiReply('Hello there, my friend. I must go now.'));
  s.speech.push(() => new Response('a'), () => new Response('b'));
  await s.say('hi');
  const urls = s.requests.map((r) => r.url).filter((url) => url.includes('/v1/speak'));
  expect(urls).toHaveLength(2);
  for (const url of urls) expect(url.includes('mip_opt_out=true')).toBe(modelImprovement !== true);
});
