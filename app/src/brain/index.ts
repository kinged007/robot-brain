import { RobotBrain } from './brain';
import { fetchModels, ModelPurpose } from './models';
import type { Brain, BrainDeps, Provider } from './types';

export type * from './types';
export type { ModelPurpose } from './models';

export function createBrain(deps: BrainDeps): Brain {
  return new RobotBrain(deps);
}

/** Model ids the server offers. Also serves as the connection test in the settings. */
export async function listModels(
  provider: Provider,
  apiKey: string | null,
  fetcher: typeof fetch,
  signal: AbortSignal,
  purpose: ModelPurpose = 'llm',
): Promise<string[]> {
  return fetchModels(provider, apiKey, fetcher, signal, purpose);
}
