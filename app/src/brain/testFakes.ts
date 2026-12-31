import { createBrain } from '.';
import { DEFAULT_HOME } from './homeConfig';
import type { Memory } from './memory';
import type { Brain, BrainConfig, BrainDeps, BrainState, Provider } from './types';

const encoder = new TextEncoder();

export const OPENAI: Provider = { id: 'o', name: 'Groq', schema: 'openai', baseUrl: 'https://groq.test/openai/v1/' };
export const ANTHROPIC: Provider = {
  id: 'a',
  name: 'Claude',
  schema: 'anthropic',
  baseUrl: 'https://api.anthropic.com',
};

export function config(patch: Partial<BrainConfig> = {}): BrainConfig {
  return {
    providers: [OPENAI, ANTHROPIC],
    llm: { providerId: 'o', model: 'llm', maxTokens: 500 },
    stt: { providerId: 'o', model: 'stt' },
    tts: { kind: 'device' },
    personality: 'Be cheerful.',
    enabledTools: ['move', 'turn', 'stop', 'look'],
    httpTools: [],
    home: { ...DEFAULT_HOME, weather: false, timers: false, lookUp: false, dice: false },
    discardWithoutPhrase: true,
    memory: false,
    ...patch,
  };
}

export const claude = (patch: Partial<BrainConfig> = {}) =>
  config({ llm: { providerId: 'a', model: 'claude-sonnet-5-6', maxTokens: 500 }, ...patch });

/** The date and time line that starts each message, as it is in a JSON request. */
export const TIME_NOTE = /\[\w+day, [^\]]*\]\\n/g;

/** `body` is parsed without the time lines, so that tests can compare whole messages. `text` is as sent. */
export type Request = { url: string; headers: Record<string, string>; body: any; text: string; signal: AbortSignal };

export type Handler = (request: Request) => Response | Promise<Response>;

/** A streamed body, delivered in the given pieces, that stays open when `open` is set. */
export function stream(pieces: (string | Uint8Array)[], open = false): Response {
  const queue = pieces.map((p) => (typeof p === 'string' ? encoder.encode(p) : p));
  const reader = {
    read: () => {
      const value = queue.shift();
      if (value) return Promise.resolve({ done: false, value });
      return open ? new Promise(() => {}) : Promise.resolve({ done: true, value: undefined });
    },
    cancel: () => Promise.resolve(),
  };
  return { ok: true, status: 200, headers: new Headers(), body: { getReader: () => reader } } as unknown as Response;
}

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

export const sse = (events: unknown[]) =>
  events.map((e) => `data: ${typeof e === 'string' ? e : JSON.stringify(e)}\n\n`).join('');

type Call = [name: string, args: unknown];

export function openaiReply(text: string, calls: Call[] = [], finish = calls.length ? 'tool_calls' : 'stop') {
  const chunk = (delta: unknown, finish_reason: string | null = null) => ({ choices: [{ delta, finish_reason }] });
  return sse([
    ...(text ? [chunk({ content: text })] : []),
    ...calls.map(([name, args], index) =>
      chunk({ tool_calls: [{ index, id: `c${index}`, function: { name, arguments: JSON.stringify(args) } }] }),
    ),
    chunk({}, finish),
    '[DONE]',
  ]);
}

export function claudeReply(blocks: any[], stop = 'end_turn') {
  const events: unknown[] = [{ type: 'message_start' }];
  blocks.forEach((block, index) => {
    const start = (content_block: unknown) => events.push({ type: 'content_block_start', index, content_block });
    const delta = (d: unknown) => events.push({ type: 'content_block_delta', index, delta: d });
    if (block.type === 'text') {
      start({ type: 'text', text: '' });
      delta({ type: 'text_delta', text: block.text });
    } else if (block.type === 'tool_use') {
      start({ ...block, input: {} });
      const args = JSON.stringify(block.input);
      delta({ type: 'input_json_delta', partial_json: args.slice(0, 3) });
      delta({ type: 'input_json_delta', partial_json: args.slice(3) });
    } else if (block.type === 'thinking') {
      start({ type: 'thinking', thinking: '', signature: '' });
      delta({ type: 'thinking_delta', thinking: block.thinking });
      delta({ type: 'signature_delta', signature: block.signature });
    } else start(block);
    events.push({ type: 'content_block_stop', index });
  });
  events.push({ type: 'message_delta', delta: { stop_reason: stop } }, { type: 'message_stop' });
  return sse(events);
}

/** Lets every pending promise run. */
export async function settle() {
  for (let i = 0; i < 20; i++) await new Promise((done) => setTimeout(done, 0));
}

const brains: Brain[] = [];
// Stops the timers of requests that a test left open.
afterEach(() => brains.splice(0).forEach((brain) => brain.cancel()));

export function setup(start: BrainConfig = config(), memory?: Memory) {
  const transcripts: (string | Handler)[] = [];
  const replies: (string | Handler)[] = [];
  const speech: Handler[] = [];
  const requests: Request[] = [];
  /** Body, camera, audio and events in the order they happened. */
  const log: string[] = [];
  const errors: string[] = [];
  const states: BrainState[] = [];
  /** `ended` of each `onTurnEnd`. */
  const ends: boolean[] = [];

  const route = (url: string) => {
    if (url.endsWith('/audio/transcriptions')) return transcripts;
    if (url.endsWith('/audio/speech') || url.includes('/v1/speak')) return speech;
    return replies;
  };
  const fetch = (async (url: string, init: RequestInit) => {
    const raw = init.body;
    const text = raw instanceof Uint8Array ? new TextDecoder().decode(raw) : (raw as string | undefined);
    const request: Request = {
      url,
      headers: init.headers as Record<string, string>,
      body: text?.startsWith('{') ? JSON.parse(text.replace(TIME_NOTE, '')) : text,
      text: text ?? '',
      signal: init.signal!,
    };
    requests.push(request);
    const next = route(url).shift();
    if (next === undefined) throw new Error(`Unexpected request to ${url}`);
    if (typeof next === 'function') return next(request);
    return url.endsWith('/audio/transcriptions') ? json({ text: next }) : stream([next]);
  }) as unknown as typeof globalThis.fetch;

  const deps: BrainDeps = {
    memory,
    fetch,
    getApiKey: async (id) => `secret-key-${id}`,
    camera: { takePhoto: jest.fn(async () => ({ base64: 'PHOTO', mediaType: 'image/jpeg' as const })) },
    body: {
      move: jest.fn(async (cm: number) => (log.push(`move ${cm}`), `Moved ${cm} cm`)),
      turn: jest.fn(async (deg: number) => (log.push(`turn ${deg}`), `Turned ${deg} degrees`)),
      stop: jest.fn(async () => {}),
    },
    audioOut: {
      play: jest.fn(async (audio: Uint8Array) => void log.push(`play ${new TextDecoder().decode(audio)}`)),
      speak: jest.fn(async (text: string) => void log.push(`speak ${text}`)),
    },
    events: {
      onState: (state) => states.push(state),
      onExpression: (e) => log.push(`face ${e}`),
      onRemark: (line) => log.push(`remark ${line}`),
      onTranscript: (t) => log.push(`heard ${t}`),
      onReply: jest.fn(),
      onDiscard: (t) => log.push(`discard ${t}`),
      onError: (e) => errors.push(e),
      onTurnEnd: (ended) => ends.push(ended),
    },
  };
  const brain = createBrain(deps);
  brains.push(brain);
  brain.configure(start, 'hey robot');

  const chats = () => requests.filter((r) => r.url.endsWith('/chat/completions') || r.url.endsWith('/v1/messages'));
  const capture = async (id: number) => {
    brain.capture(id, encoder.encode('WAV'));
    await settle();
  };
  const hear = async (transcript: string, id = 1) => {
    transcripts.push(transcript);
    await capture(id);
  };
  const say = async (text: string) => {
    brain.sendText(text);
    await settle();
  };
  return { brain, deps, transcripts, replies, speech, requests, chats, log, errors, states, ends, capture, hear, say, brainEvents: deps.events };
}
