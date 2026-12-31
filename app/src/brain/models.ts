import { abortable, authHeaders, BrainError, endpoint, exchange } from './http';
import type { Provider } from './types';

export async function fetchModels(
  provider: Provider,
  apiKey: string | null,
  fetcher: typeof fetch,
  signal: AbortSignal,
): Promise<string[]> {
  const server = { provider, apiKey };
  const openRouter = /\/\/openrouter\.ai\//.test(provider.baseUrl);
  // OpenRouter's model list is public, so the key is checked on its own.
  if (openRouter && apiKey) {
    await exchange(fetcher, server, endpoint(provider, '/key'), { headers: authHeaders(server) }, signal, 15_000, async () => {});
  }
  // Its default list leaves out the speech models.
  const path = openRouter ? '/models?output_modalities=all' : '/models';
  const url = endpoint(provider, provider.schema === 'anthropic' ? '/v1/models?limit=1000' : path);
  return exchange(fetcher, server, url, { headers: authHeaders(server) }, signal, 15_000, async (x) => {
    const json = await abortable(x.response.json(), x.signal).catch(() => null);
    if (!Array.isArray(json?.data)) {
      throw new BrainError(`${provider.name} sent no model list. Check the address in settings.`);
    }
    return json.data.map((model: { id?: unknown }) => model.id).filter((id: unknown) => typeof id === 'string').sort();
  });
}
