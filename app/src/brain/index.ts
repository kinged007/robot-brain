import type { Brain, BrainDeps, Provider } from './types';

export type * from './types';

export function createBrain(_deps: BrainDeps): Brain {
  throw new Error('Not implemented');
}

/** Model ids the server offers. Also serves as the connection test in the settings. */
export async function listModels(
  _provider: Provider,
  _apiKey: string | null,
  _fetch: typeof fetch,
  _signal: AbortSignal,
): Promise<string[]> {
  throw new Error('Not implemented');
}
