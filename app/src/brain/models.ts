import { checkDeepgramKey, deepgramVoices } from './deepgram';
import { elevenLabsModels, elevenLabsVoices } from './elevenlabs';
import { abortable, authHeaders, BrainError, endpoint, exchange } from './http';
import type { Provider } from './types';

export type ModelPurpose = 'llm' | 'stt' | 'tts';

// OpenRouter's default list holds the language models.
const OPENROUTER_LISTS: Record<ModelPurpose, string> = {
  llm: '/models',
  stt: '/models?output_modalities=transcription',
  tts: '/models?output_modalities=speech',
};

export async function fetchModels(
  provider: Provider,
  apiKey: string | null,
  fetcher: typeof fetch,
  signal: AbortSignal,
  purpose: ModelPurpose,
): Promise<string[]> {
  const server = { provider, apiKey };
  if (provider.schema === 'elevenlabs') {
    // Also the connection test, so a key without access to the voices is reported at once.
    await elevenLabsVoices(fetcher, server, signal);
    return (await elevenLabsModels(fetcher, server, signal)).map((model) => model.value);
  }
  if (provider.schema === 'deepgram') {
    await checkDeepgramKey(fetcher, server, signal);
    return (await deepgramVoices(fetcher, server, signal)).map((voice) => voice.value);
  }
  const openRouter = /\/\/openrouter\.ai\//.test(provider.baseUrl);
  // OpenRouter's model list is public, so the key is checked on its own.
  if (openRouter && apiKey) {
    await exchange(fetcher, server, endpoint(provider, '/key'), { headers: authHeaders(server) }, signal, 15_000, async () => {});
  }
  const path = openRouter ? OPENROUTER_LISTS[purpose] : '/models';
  const url = endpoint(provider, provider.schema === 'anthropic' ? '/v1/models?limit=1000' : path);
  return exchange(fetcher, server, url, { headers: authHeaders(server) }, signal, 15_000, async (x) => {
    const json = await abortable(x.response.json(), x.signal).catch(() => null);
    if (!Array.isArray(json?.data)) {
      throw new BrainError(`${provider.name} sent no model list. Check the address in settings.`);
    }
    return json.data.map((model: { id?: unknown }) => model.id).filter((id: unknown) => typeof id === 'string').sort();
  });
}
