import { synthesize } from '../audioApi';
import { ELEVENLABS_MODEL, elevenLabsModels, elevenLabsVoices } from '../elevenlabs';
import { fetchModels } from '../models';
import { json } from '../testFakes';
import type { Provider } from '../types';

const provider: Provider = { id: 'e', name: 'ElevenLabs', schema: 'elevenlabs', baseUrl: 'https://api.elevenlabs.io' };
const server = { provider, apiKey: 'sk_secret', model: ELEVENLABS_MODEL };
const signal = new AbortController().signal;

const fetcher = (...responses: Response[]) => jest.fn(async (_url: string, _init: RequestInit) => responses.shift()!);
const as = (f: ReturnType<typeof fetcher>) => f as unknown as typeof fetch;
const speak = (response: Response) => synthesize(as(fetcher(response)), server, 'v1', 'Hi.', signal);

test('requests speech as mp3 with the voice in the path and the key in xi-api-key', async () => {
  const f = fetcher(new Response('mp3', { headers: { 'content-type': 'audio/mpeg' } }));
  const audio = await synthesize(as(f), server, 'v1', 'Hi.', signal);
  const [url, init] = f.mock.calls[0];
  expect(url).toBe('https://api.elevenlabs.io/v1/text-to-speech/v1?output_format=mp3_44100_128');
  expect(init.headers).toEqual({ 'content-type': 'application/json', 'xi-api-key': 'sk_secret' });
  expect(JSON.parse(init.body as string)).toEqual({ text: 'Hi.', model_id: ELEVENLABS_MODEL });
  expect(audio.mediaType).toBe('audio/mpeg');
  expect(new TextDecoder().decode(audio.bytes)).toBe('mp3');
});

const detail = (status: number, code: string, message = 'no') => json({ detail: { code, status: code, message } }, status);

test.each([
  [402, 'paid_plan_required', 'does not allow this voice on your plan'],
  [401, 'missing_permissions', 'lacks a permission'],
  [401, 'quota_exceeded', 'no credits left'],
  [404, 'voice_not_found', 'does not have this voice'],
  [401, 'invalid_api_key', 'refused the API key'],
  [400, 'invalid_api_key', 'refused the API key'],
  [429, 'concurrent_limit_exceeded', 'rate limit reached'],
])('explains %i %s', async (status, code, message) => {
  await expect(speak(detail(status, code))).rejects.toThrow(message);
});

test('quotes a validation error and an unknown one, without the key', async () => {
  await expect(speak(json({ detail: [{ msg: 'Field required' }] }, 422))).rejects.toThrow('(422): Field required');
  await expect(speak(detail(400, 'other', 'bad sk_secret'))).rejects.toThrow('(400): bad ***');
});

const model = (model_id: string, can_do_text_to_speech = true) => ({ model_id, name: `N ${model_id}`, can_do_text_to_speech });

test('lists the speech models by name, the suggested one first', async () => {
  const f = fetcher(json([model('eleven_v4'), model('sts', false), model(ELEVENLABS_MODEL)]));
  await expect(elevenLabsModels(as(f), server, signal)).resolves.toEqual([
    { value: ELEVENLABS_MODEL, label: `N ${ELEVENLABS_MODEL}` },
    { value: 'eleven_v4', label: 'N eleven_v4' },
  ]);
  expect(f.mock.calls[0][0]).toBe('https://api.elevenlabs.io/v1/models');
});

test('lists the voices of all pages, those for the free plan first', async () => {
  const f = fetcher(
    json({
      voices: [
        { voice_id: '1', name: 'Ann', category: 'professional' },
        { voice_id: '2', name: 'Bob', category: 'generated', sharing: { status: 'copied' } },
      ],
      has_more: true,
      next_page_token: 't',
    }),
    json({ voices: [{ voice_id: '3', name: 'Zed', category: 'premade' }], has_more: false }),
  );
  await expect(elevenLabsVoices(as(f), server, signal)).resolves.toEqual([
    { value: '3', label: 'Zed' },
    { value: '1', label: 'Ann (may need a paid plan)' },
    { value: '2', label: 'Bob (may need a paid plan)' },
  ]);
  expect(f.mock.calls[1][0]).toBe('https://api.elevenlabs.io/v2/voices?page_size=100&next_page_token=t');
});

test('the connection test needs access to the voices and the models', async () => {
  const voices = () => json({ voices: [], has_more: false });
  const ok = fetcher(voices(), json([model('m')]));
  await expect(fetchModels(provider, 'k', as(ok), signal, 'tts')).resolves.toEqual(['m']);
  const noVoices = fetcher(detail(401, 'missing_permissions'));
  await expect(fetchModels(provider, 'k', as(noVoices), signal, 'llm')).rejects.toThrow('lacks a permission');
  const noModels = fetcher(voices(), detail(401, 'missing_permissions'));
  await expect(fetchModels(provider, 'k', as(noModels), signal, 'llm')).rejects.toThrow('lacks a permission');
});

test('says that a key is needed when the model list is not found without one', async () => {
  const f = fetcher(json({}, 404));
  await expect(elevenLabsModels(as(f), { provider, apiKey: null }, signal)).rejects.toThrow('needs an API key');
});
