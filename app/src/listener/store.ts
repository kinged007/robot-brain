import { File, Paths } from 'expo-file-system';

import { DEFAULT_SETTINGS, Settings } from '../defaults';

export type Counts = { wakes: number; missed: number; falseWakes: number };

export type Stored = { settings: Settings; counts: Counts };

const file = new File(Paths.document, 'state.json');
const ZERO: Counts = { wakes: 0, missed: 0, falseWakes: 0 };

export async function load(): Promise<Stored> {
  let saved: Partial<Stored> = {};
  try {
    if (file.exists) saved = JSON.parse(await file.text());
  } catch (error) {
    console.warn('Saved state is unreadable, using defaults', error);
  }
  return {
    settings: { ...DEFAULT_SETTINGS, ...saved.settings },
    counts: { ...ZERO, ...saved.counts },
  };
}

export function save(state: Stored): void {
  try {
    file.writeSync(JSON.stringify(state));
  } catch (error) {
    console.warn('Could not save state', error);
  }
}
