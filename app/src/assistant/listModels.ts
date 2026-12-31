import { Choice, deepgramVoices, elevenLabsModels, elevenLabsVoices, listModels, ModelPurpose, Provider } from '../brain';
import { getApiKey } from '../settings/store';
import { appFetch } from './assistant';

const TIMEOUT_MS = 15000;

/** `key`: undefined uses the stored key. */
async function request<T>(
  provider: Provider,
  key: string | undefined,
  send: (apiKey: string | null, signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await send(key ?? (await getApiKey(provider.id)), controller.signal);
  } catch (error) {
    if (controller.signal.aborted) throw new Error('The server did not answer in time');
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export const fetchModels = (provider: Provider, key?: string, purpose?: ModelPurpose): Promise<string[]> =>
  request(provider, key, (apiKey, signal) => listModels(provider, apiKey, appFetch, signal, purpose));

export const fetchElevenLabsModels = (provider: Provider): Promise<Choice[]> =>
  request(provider, undefined, (apiKey, signal) => elevenLabsModels(appFetch, { provider, apiKey }, signal));

export const fetchElevenLabsVoices = (provider: Provider): Promise<Choice[]> =>
  request(provider, undefined, (apiKey, signal) => elevenLabsVoices(appFetch, { provider, apiKey }, signal));

export const fetchDeepgramVoices = (provider: Provider): Promise<Choice[]> =>
  request(provider, undefined, (apiKey, signal) => deepgramVoices(appFetch, { provider, apiKey }, signal));
