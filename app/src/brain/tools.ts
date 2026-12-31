import type { ToolCall, ToolResult, ToolSpec } from './chat';
import type { HomeConfig } from './homeConfig';
import { homeSpecs, isHomeTool, readsOutside, runHomeTool } from './homeTools';
import { abortable, abortError, deadline, redact } from './http';
import type { BrainConfig, BrainDeps, BrainState, HttpTool } from './types';

export const MAX_DISTANCE_CM = 200;
export const MAX_TURN_DEGREES = 360;
export const MAX_RESULT_CHARS = 4000;
const HTTP_TIMEOUT_MS = 15_000;

const object = (properties: Record<string, unknown> = {}) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
});

const BUILT_IN: Record<string, ToolSpec> = {
  move: {
    name: 'move',
    description: `Drive straight. Positive is forward, negative is backward, at most ${MAX_DISTANCE_CM} cm.`,
    parameters: object({ centimeters: { type: 'number' } }),
  },
  turn: {
    name: 'turn',
    description: `Turn on the spot. Positive is clockwise seen from above, at most ${MAX_TURN_DEGREES} degrees.`,
    parameters: object({ degrees: { type: 'number' } }),
  },
  stop: { name: 'stop', description: 'Stop moving.', parameters: object() },
  look: { name: 'look', description: 'Take a photo with your camera and see what is in front of you.', parameters: object() },
};

/** Always sent, and not one of the tools that can be switched off. */
export const END_CONVERSATION: ToolSpec = {
  name: 'end_conversation',
  description:
    'Stop moving and speaking, and stop listening until you are called again. Call it when the person wants you to stop, be quiet, cancel or end the conversation, in any words or language, or when the words are clearly not meant for you. Not for "stop the music", "don\'t stop" or "stop joking and tell me a story".',
  parameters: object(),
};

/** Sent while memory is on, and not among the tools that can be switched off. */
export const MEMORY_TOOLS: ToolSpec[] = [
  {
    name: 'remember',
    description: 'Save a lasting fact for later conversations, in one short sentence. Write dates in full: "tomorrow" becomes a date.',
    parameters: object({ fact: { type: 'string' } }),
  },
  {
    name: 'forget',
    description: 'Delete a saved fact that is wrong or no longer wanted.',
    parameters: object({ fact: { type: 'string' } }),
  },
];
export const isMemoryTool = (name: string) => MEMORY_TOOLS.some((tool) => tool.name === name);

export type Toolbox = { specs: ToolSpec[]; http: Map<string, HttpTool>; home?: HomeConfig };

export function toolbox({ enabledTools, httpTools, home }: BrainConfig, remembers: boolean): Toolbox {
  const specs = [
    ...enabledTools.map((name) => BUILT_IN[name]).filter(Boolean),
    ...homeSpecs(home),
    ...(remembers ? MEMORY_TOOLS : []),
    END_CONVERSATION,
  ];
  const http = new Map<string, HttpTool>();
  for (const tool of httpTools) {
    // One invalid or repeated name makes a server reject the whole request.
    const base = tool.name.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60) || 'tool';
    let name = base;
    for (let n = 2; name in BUILT_IN || name === END_CONVERSATION.name || isMemoryTool(name) || isHomeTool(name) || http.has(name); n++) name = `${base}_${n}`;
    http.set(name, tool);
    specs.push({
      name,
      description: tool.description,
      parameters: { properties: {}, ...tool.parameters, type: 'object' },
    });
  }
  return { specs, http, home };
}

export type ToolContext = {
  deps: BrainDeps;
  toolbox: Toolbox;
  signal: AbortSignal;
  setState(state: BrainState): void;
  /** Movements and requests that have had an effect, for the model to be told if the turn is dropped. */
  actions: string[];
  /** The model has read text from outside in this command, which blocks home commands. */
  readOutside: boolean;
};

/** Whether the results of these calls carry text from outside. */
export const bringsOutsideText = (calls: ToolCall[], { http }: Toolbox) =>
  calls.some(({ name }) => name === 'look' || readsOutside(name) || http.has(name));

export async function runTool(call: ToolCall, context: ToolContext): Promise<ToolResult> {
  const { id } = call;
  if (context.signal.aborted) return { id, content: 'Not run: the user interrupted.', isError: true };
  try {
    return { id, ...(await run(call, context)) };
  } catch (error) {
    const content = context.signal.aborted
      ? 'Interrupted by the user before it finished.'
      : error instanceof Error
        ? error.message
        : String(error);
    return { id, content, isError: true };
  }
}

async function run(
  { name, input }: ToolCall,
  { deps, toolbox, signal, setState, actions, readOutside }: ToolContext,
): Promise<Omit<ToolResult, 'id'>> {
  if (!toolbox.specs.some((spec) => spec.name === name)) throw new Error(`There is no tool called ${name}.`);
  if (!input) throw new Error('The arguments were not a JSON object.');

  const http = toolbox.http.get(name);
  if (http) return callHttp(deps.fetch, http, toolbox, name, input, signal, actions);
  if (isHomeTool(name)) {
    const { fetch, timers, homeAssistant } = deps;
    const context = { fetch, timers, homeAssistant, home: toolbox.home!, signal, actions, readOutside };
    return { content: await runHomeTool(name, input, context) };
  }

  switch (name) {
    case 'remember':
    case 'forget': {
      const { fact } = input;
      if (typeof fact !== 'string') throw new Error('fact must be text.');
      const content = name === 'remember' ? deps.memory!.remember(fact) : deps.memory!.forget(fact);
      actions.push(`${name} "${fact}"`);
      return { content };
    }
    case 'move':
    case 'turn': {
      const [key, max, unit] =
        name === 'move' ? ['centimeters', MAX_DISTANCE_CM, 'cm'] : ['degrees', MAX_TURN_DEGREES, 'degrees'];
      const value = number(input[key], key);
      const amount = Math.max(-max, Math.min(max, value));
      const at = actions.push(`${name} ${amount} ${unit} (interrupted, maybe only partly done)`) - 1;
      setState('moving');
      try {
        const moving = name === 'move' ? deps.body.move(amount, signal) : deps.body.turn(amount, signal);
        const result = await abortable(moving, signal);
        actions[at] = `${name} ${amount} ${unit} (${result})`;
        return { content: amount === value ? result : `${result} (limited to ${amount} ${unit})` };
      } catch (error) {
        if (!signal.aborted) actions.splice(at, 1);
        throw error;
      }
    }
    case 'stop':
      await abortable(deps.body.stop(), signal);
      return { content: 'Stopped.' };
    case 'look': {
      setState('looking');
      const photo = await abortable(deps.camera.takePhoto(signal), signal);
      return { content: 'Photo taken.', photo };
    }
    default:
      throw new Error(`There is no tool called ${name}.`);
  }
}

function number(value: unknown, key: string): number {
  // Small models often quote numbers.
  const result = typeof value === 'string' && value.trim() ? Number(value) : value;
  if (typeof result !== 'number' || !Number.isFinite(result)) throw new Error(`${key} must be a number.`);
  return result;
}

async function callHttp(
  fetcher: typeof fetch,
  tool: HttpTool,
  toolbox: Toolbox,
  name: string,
  input: Record<string, unknown>,
  signal: AbortSignal,
  actions: string[],
): Promise<Omit<ToolResult, 'id'>> {
  const { required } = toolbox.specs.find((spec) => spec.name === name)!.parameters;
  const missing = Array.isArray(required) ? required.filter((key) => input[String(key)] === undefined) : [];
  if (missing.length) throw new Error(`Missing arguments: ${missing.join(', ')}.`);

  let url = tool.url;
  const headers: Record<string, string> = { ...tool.headers };
  let body: string | undefined;
  if (tool.method === 'GET') {
    const query = Object.entries(input)
      .map(([key, value]) => {
        const text = typeof value === 'string' ? value : JSON.stringify(value);
        return `${encodeURIComponent(key)}=${encodeURIComponent(text)}`;
      })
      .join('&');
    if (query) url += (url.includes('?') ? '&' : '?') + query;
  } else {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(input);
  }

  const limit = deadline(signal, HTTP_TIMEOUT_MS);
  const action = `${name} ${JSON.stringify(input).slice(0, 100)}`;
  const at = actions.push(`${action} (sent, outcome unknown)`) - 1;
  try {
    const response = await abortable(fetcher(url, { method: tool.method, headers, body, signal: limit.signal }), limit.signal);
    const text = await readCapped(response, limit.signal);
    actions[at] = `${action} (HTTP ${response.status})`;
    if (!response.ok) {
      // Error pages often echo the request.
      return { content: `HTTP ${response.status}: ${redact(text, Object.values(tool.headers))}`, isError: true };
    }
    return { content: text || 'Done.' };
  } catch {
    if (signal.aborted) throw abortError();
    throw new Error(limit.expired ? 'The request timed out.' : 'The request failed.');
  } finally {
    limit.close();
  }
}

async function readCapped(response: Response, signal: AbortSignal): Promise<string> {
  const reader = response.body?.getReader();
  let text = '';
  if (!reader) text = await abortable(response.text(), signal);
  else {
    const decoder = new TextDecoder();
    const chunks: Uint8Array[] = [];
    let length = 0;
    // A character takes up to 4 bytes.
    while (length <= MAX_RESULT_CHARS * 4) {
      const { done, value } = await abortable(reader.read(), signal);
      if (done) break;
      chunks.push(value);
      length += value.length;
    }
    reader.cancel().catch(() => {});
    const all = new Uint8Array(length);
    chunks.reduce((offset, chunk) => (all.set(chunk, offset), offset + chunk.length), 0);
    text = decoder.decode(all);
  }
  return text.length > MAX_RESULT_CHARS ? `${text.slice(0, MAX_RESULT_CHARS)} [cut]` : text;
}
