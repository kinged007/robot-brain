import { listModels, ModelPurpose, Provider } from '../brain';
import { getApiKey } from '../settings/store';
import { appFetch } from './assistant';

const TIMEOUT_MS = 15000;

/** `key`: undefined uses the stored key. */
export async function fetchModels(
  provider: Provider,
  key?: string,
  purpose?: ModelPurpose,
): Promise<string[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const apiKey = key ?? (await getApiKey(provider.id));
    return await listModels(provider, apiKey, appFetch, controller.signal, purpose);
  } catch (error) {
    if (controller.signal.aborted) throw new Error('The server did not answer in time');
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
