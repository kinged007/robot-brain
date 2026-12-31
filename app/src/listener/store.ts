import { File, Paths } from 'expo-file-system';

import { recommendedSettings, Settings } from '../defaults';

export type Counts = { wakes: number; missed: number; falseWakes: number };

export type Stored = { settings: Settings; counts: Counts };

// Detection values saved in another version belong to another model.
const VERSION = 2;

const file = new File(Paths.document, 'state.json');
const ZERO: Counts = { wakes: 0, missed: 0, falseWakes: 0 };

export async function load(): Promise<Stored> {
  let saved: Partial<Stored> & { version?: number } = {};
  try {
    if (file.exists) saved = JSON.parse(await file.text());
  } catch (error) {
    console.warn('Saved state is unreadable, using defaults', error);
  }
  const previous = saved.settings;
  const recommended = recommendedSettings(previous?.phrase);
  const usable = saved.version === VERSION && previous?.phrase === recommended.phrase;
  return {
    settings: { ...recommended, ...(usable && previous), chime: previous?.chime ?? false },
    counts: { ...ZERO, ...saved.counts },
  };
}

export function save(state: Stored): void {
  try {
    file.writeSync(JSON.stringify({ version: VERSION, ...state }));
  } catch (error) {
    console.warn('Could not save state', error);
  }
}
