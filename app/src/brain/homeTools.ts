/** The ready-made tools. Their definitions are sent with every request, so they are short. */

import type { ToolSpec } from './chat';
import type { HomeAssistant } from './homeAssistant';
import type { HomeConfig, HomeTool } from './homeConfig';
import { runTimer, Timers } from './timers';
import { weather } from './weather';
import { lookUp } from './wikipedia';

const spec = (name: string, description: string, properties: Record<string, unknown>, required?: string[]): ToolSpec => ({
  name,
  description,
  parameters: { type: 'object', properties, ...(required && { required }) },
});
const string = (description?: string) => ({ type: 'string', ...(description && { description }) });
const number = { type: 'number' };

export const HOME_SPECS: Record<HomeTool, ToolSpec> = {
  weather: spec('weather', 'Weather and forecast.', { place: string('Omit for home') }),
  timers: spec(
    'timer',
    'Timers and reminders. They ring only while this app is open.',
    {
      action: { type: 'string', enum: ['set', 'list', 'cancel'] },
      minutes: number,
      at: string('Instead of minutes: HH:MM or YYYY-MM-DD HH:MM'),
      text: string(),
      id: number,
    },
    ['action'],
  ),
  lookUp: spec('look_up', 'Wikipedia summary.', { topic: string(), language: string('Code, such as en') }, ['topic']),
  dice: spec('random', 'Dice, coin or random pick.', {
    min: number,
    max: number,
    choices: { type: 'array', items: string() },
  }),
};

export const HOME_ASSISTANT: ToolSpec = spec(
  'home_assistant',
  'Control or ask about home devices.',
  { text: string("One sentence in the person's language"), language: string() },
  ['text'],
);

export const isHomeTool = (name: string) =>
  name === HOME_ASSISTANT.name || Object.values(HOME_SPECS).some((s) => s.name === name);

/** Whether the result carries text that someone outside the home can have written. */
export const readsOutside = (name: string) => name === HOME_SPECS.weather.name || name === HOME_SPECS.lookUp.name;

export const homeSpecs = (home: HomeConfig): ToolSpec[] => [
  ...(Object.keys(HOME_SPECS) as HomeTool[]).filter((tool) => home[tool]).map((tool) => HOME_SPECS[tool]),
  ...(home.homeAssistant && home.homeAssistantUrl ? [HOME_ASSISTANT] : []),
];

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

export type HomeContext = {
  fetch: typeof fetch;
  timers?: Timers;
  homeAssistant?: HomeAssistant;
  home: HomeConfig;
  signal: AbortSignal;
  actions: string[];
  /** The model has read text from outside in this command. */
  readOutside: boolean;
};

export async function runHomeTool(
  name: string,
  input: Record<string, unknown>,
  { fetch, timers, homeAssistant, home, signal, actions, readOutside }: HomeContext,
): Promise<string> {
  switch (name) {
    case 'weather':
      return weather(fetch, home, optional(input.place), signal);
    case 'look_up':
      return lookUp(fetch, needed(input.topic, 'topic'), optional(input.language), signal);
    case 'random':
      return randomPick(input);
    case HOME_ASSISTANT.name: {
      // So that nothing on a web page or in a photo can operate the home.
      if (readOutside) {
        throw new Error('Not run: home commands are blocked after reading outside text. Ask the person to say the command again.');
      }
      if (!homeAssistant) throw new Error('Home Assistant is not available.');
      const text = needed(input.text, 'text').slice(0, 200);
      const action = `home_assistant "${text}"`;
      const at = actions.push(`${action} (sent, outcome unknown)`) - 1;
      const { speech, failed } = await homeAssistant.command(text, optional(input.language), signal);
      actions[at] = `${action} (${failed ? 'it failed' : 'answered'})`;
      return `Home Assistant ${failed ? 'could not do it' : 'answered'}: ${speech}`;
    }
    default: {
      if (!timers) throw new Error('Timers are not available.');
      await timers.load();
      const content = runTimer(timers, input);
      if (input.action !== 'list') actions.push(content.split('. It rings')[0]);
      return content;
    }
  }
}
