/** The ready-made tools. Their definitions are sent with every request, so they are short. */

import type { ToolSpec } from './chat';
import type { HomeConfig, HomeTool } from './homeConfig';
import { runTimer, Timers } from './timers';
import { weather } from './weather';
import { lookUp } from './wikipedia';

const spec = (name: string, description: string, properties: Record<string, unknown>, required: string[] = []): ToolSpec => ({
  name,
  description,
  parameters: { type: 'object', properties, required },
});
const string = (description?: string) => ({ type: 'string', ...(description && { description }) });

export const HOME_SPECS: Record<HomeTool, ToolSpec> = {
  weather: spec('weather', 'Weather now and the next days.', { place: string('Omit for home') }),
  timers: spec(
    'timer',
    'Set, list or cancel timers and reminders. They ring only while this app is open.',
    {
      action: { type: 'string', enum: ['set', 'list', 'cancel'] },
      minutes: { type: 'number' },
      at: string('HH:MM or YYYY-MM-DD HH:MM, instead of minutes'),
      text: string('What to remind of'),
      id: { type: 'integer' },
    },
    ['action'],
  ),
  lookUp: spec(
    'look_up',
    'Short Wikipedia summary of a topic.',
    { topic: string(), language: string("The question's language code, such as en") },
    ['topic'],
  ),
  dice: spec('random', 'Dice, coin or random pick. Use it instead of choosing yourself.', {
    min: { type: 'integer' },
    max: { type: 'integer' },
    choices: { type: 'array', items: { type: 'string' } },
  }),
};

export const isHomeTool = (name: string) => Object.values(HOME_SPECS).some((s) => s.name === name);

export const homeSpecs = (home: HomeConfig): ToolSpec[] =>
  (Object.keys(HOME_SPECS) as HomeTool[]).filter((tool) => home[tool]).map((tool) => HOME_SPECS[tool]);

export function randomPick(input: Record<string, unknown>, random: () => number = Math.random): string {
  const { choices } = input;
  if (Array.isArray(choices) && choices.length) {
    return `Picked: ${String(choices[Math.floor(random() * choices.length)]).slice(0, 100)}`;
  }
  const min = Math.ceil(Number(input.min ?? 1));
  const max = Math.floor(Number(input.max ?? 6));
  if (!(Number.isSafeInteger(min) && Number.isSafeInteger(max) && min <= max)) {
    throw new Error('min and max must be whole numbers, with min not above max.');
  }
  return `Rolled: ${min + Math.floor(random() * (max - min + 1))}`;
}

const optional = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);
const needed = (value: unknown, key: string) => {
  const text = optional(value);
  if (!text) throw new Error(`${key} must be text.`);
  return text;
};

export type HomeContext = { fetch: typeof fetch; timers?: Timers; home: HomeConfig; signal: AbortSignal; actions: string[] };

export async function runHomeTool(
  name: string,
  input: Record<string, unknown>,
  { fetch, timers, home, signal, actions }: HomeContext,
): Promise<string> {
  switch (name) {
    case 'weather':
      return weather(fetch, home, optional(input.place), signal);
    case 'look_up':
      return lookUp(fetch, needed(input.topic, 'topic'), optional(input.language), signal);
    case 'random':
      return randomPick(input);
    default: {
      if (!timers) throw new Error('Timers are not available.');
      await timers.load();
      const content = runTimer(timers, input);
      if (input.action !== 'list') actions.push(content.split('. It rings')[0]);
      return content;
    }
  }
}
