import { RobotBrain } from './brain';
import { fetchModels } from './models';
import type { Brain, BrainDeps, Provider } from './types';

export type * from './types';

export function createBrain(deps: BrainDeps): Brain {
  return new RobotBrain(deps);
}

/** Model ids the server offers. Also serves as the connection test in the settings. */
export async function listModels(
  provider: Provider,
  apiKey: string | null,
  fetcher: typeof fetch,
  signal: AbortSignal,
): Promise<string[]> {
  return fetchModels(provider, apiKey, fetcher, signal);
}
