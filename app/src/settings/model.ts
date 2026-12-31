import type {
  BrainConfig,
  BuiltInTool,
  HttpTool,
  LlmConfig,
  Provider,
  Schema,
  SttConfig,
  TtsConfig,
} from '../brain/types';
import { parseHome } from './home';
import { DEFAULT_HOME } from '../brain/homeConfig';
import { isHttpUrl } from './url';

export type DeviceSettings = {
  camera: 'front' | 'back';
  /** Screen brightness in Bot mode, from 0 to 1. */
  brightness: number;
  captions: boolean;
  /** How long speech without the wake word is heard after a reply. Zero is off. */
  followUpSeconds: number;
  eyeColor: string;
  /** How long nothing happens before the robot falls asleep in Bot mode. Zero is never. */
  sleepAfterMinutes: number;
  /** What the robot does about noises and voices around it. */
  sounds: SoundReactions;
  setupDone: boolean;
};

export type AppSettings = { brain: BrainConfig; device: DeviceSettings };

export const BUILT_IN_TOOLS: BuiltInTool[] = ['move', 'turn', 'stop', 'look'];
export const SOUND_REACTIONS = ['off', 'face', 'voice'] as const;
export type SoundReactions = (typeof SOUND_REACTIONS)[number];
export const EFFORTS = ['low', 'medium', 'high'] as const;
export const FOLLOW_UP_SECONDS = [0, 5, 10, 20, 30];
export const SLEEP_AFTER_MINUTES = [0, 1, 5, 15, 30];
export const EYE_COLORS = [
  { name: 'Blue', value: '#3a7bd5' },
  { name: 'Green', value: '#35c759' },
  { name: 'Yellow', value: '#ffc933' },
  { name: 'Orange', value: '#ff8a2b' },
  { name: 'Red', value: '#ff4d5e' },
  { name: 'Pink', value: '#ff5fae' },
  { name: 'Purple', value: '#a66bff' },
  { name: 'White', value: '#e4e4ee' },
];

export const textToSpeechOnly = (schema: Schema | undefined) =>
  schema === 'elevenlabs' || schema === 'deepgram';

/**
 * Some servers count `max_tokens` against a per-minute limit in advance. Anthropic counts thinking
 * towards it.
 */
export const defaultMaxTokens = (schema: Schema) => (schema === 'anthropic' ? 4096 : 1024);

/** For a change of provider: a default follows the schema, and a typed value is kept. */
export function nextMaxTokens(current: number, from: Schema | undefined, to: Schema): number {
  return from && current !== defaultMaxTokens(from) ? current : defaultMaxTokens(to);
}

export const DEFAULT_SETTINGS: AppSettings = {
  brain: {
    providers: [],
    llm: null,
    stt: null,
    tts: { kind: 'device' },
    personality: 'You are a friendly small robot. Answer briefly, in words that sound natural aloud.',
    enabledTools: BUILT_IN_TOOLS,
    httpTools: [],
    home: DEFAULT_HOME,
    discardWithoutPhrase: true,
    memory: true,
  },
  device: {
    camera: 'front',
    brightness: 0.2,
    captions: true,
    followUpSeconds: 10,
    eyeColor: EYE_COLORS[0].value,
    sleepAfterMinutes: 5,
    sounds: 'voice',
    setupDone: false,
  },
};

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const object = (value: unknown): Json => (isObject(value) ? value : {});
const text = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() !== '' ? value : null;
// Ids are part of secure storage keys, which allow only these characters.
const id = (value: unknown): string | null =>
  typeof value === 'string' && /^[\w.-]+$/.test(value) ? value : null;
const bool = (value: unknown, fallback: boolean) =>
  typeof value === 'boolean' ? value : fallback;

function parseList<T extends { id: string }>(value: unknown, parse: (item: Json) => T | null): T[] {
  if (!Array.isArray(value)) return [];
  const items: T[] = [];
  for (const raw of value) {
    const item = parse(object(raw));
    if (item && !items.some((other) => other.id === item.id)) items.push(item);
  }
  return items;
}

function parseProvider(raw: Json): Provider | null {
  const { schema } = raw;
  const providerId = id(raw.id);
  const name = text(raw.name);
  const baseUrl = text(raw.baseUrl);
  if (!providerId || !name || !baseUrl || !isHttpUrl(baseUrl)) return null;
  if (schema !== 'openai' && schema !== 'anthropic' && !textToSpeechOnly(schema as Schema)) return null;
  return { id: providerId, name, schema: schema as Schema, baseUrl };
}

export const TOOL_NAME = /^[a-zA-Z0-9_-]{1,64}$/;

function parseTool(raw: Json): HttpTool | null {
  const { method, parameters } = raw;
  const toolId = id(raw.id);
  const name = text(raw.name);
  const url = text(raw.url);
  if (!toolId || !name || !TOOL_NAME.test(name) || !url || !isHttpUrl(url)) return null;
  if (BUILT_IN_TOOLS.includes(name as BuiltInTool)) return null;
  if ((method !== 'GET' && method !== 'POST') || !isObject(parameters)) return null;
  const description = typeof raw.description === 'string' ? raw.description : '';
  // Headers are read from secure storage only.
  return { id: toolId, name, description, parameters, method, url, headers: {} };
}

/** Each part is checked on its own, so that one invalid part does not discard the others. */
export function parseSettings(value: unknown): AppSettings {
  const root = object(value);
  const brain = object(root.brain);
  const device = object(root.device);
  const defaults = DEFAULT_SETTINGS;
  const providers = parseList(brain.providers, parseProvider);
  const known = (providerId: unknown) => providers.find((p) => p.id === providerId)?.id;

  const rawLlm = object(brain.llm);
  let llm: LlmConfig | null = null;
  const chatProviders = providers.filter((p) => !textToSpeechOnly(p.schema));
  const llmProvider = chatProviders.find((p) => p.id === rawLlm.providerId);
  const llmModel = text(rawLlm.model);
  if (llmProvider && llmModel) {
    const { maxTokens } = rawLlm;
    const effort = EFFORTS.find((e) => e === rawLlm.effort);
    llm = {
      providerId: llmProvider.id,
      model: llmModel,
      maxTokens:
        typeof maxTokens === 'number' && Number.isInteger(maxTokens) && maxTokens > 0
          ? maxTokens
          : defaultMaxTokens(llmProvider.schema),
      ...(effort && { effort }),
    };
  }

  const rawStt = object(brain.stt);
  let stt: SttConfig | null = null;
  const sttProvider = chatProviders.find((p) => p.id === rawStt.providerId)?.id;
  const sttModel = text(rawStt.model);
  if (sttProvider && sttModel) {
    const language = text(rawStt.language);
    stt = { providerId: sttProvider, model: sttModel, ...(language && { language }) };
  }

  const rawTts = object(brain.tts);
  let tts: TtsConfig = defaults.brain.tts;
  const ttsProvider = known(rawTts.providerId);
  const ttsModel = text(rawTts.model);
  const voice = text(rawTts.voice);
  if (rawTts.kind === 'server' && ttsProvider && ttsModel && voice) {
    const improve = rawTts.modelImprovement === true;
    tts = { kind: 'server', providerId: ttsProvider, model: ttsModel, voice, ...(improve && { modelImprovement: true }) };
  } else if (rawTts.kind === 'device' && voice) {
    tts = { kind: 'device', voice };
  }

  const { brightness } = device;
  return {
    brain: {
      providers,
      llm,
      stt,
      tts,
      personality:
        typeof brain.personality === 'string' ? brain.personality : defaults.brain.personality,
      enabledTools: Array.isArray(brain.enabledTools)
        ? BUILT_IN_TOOLS.filter((tool) => (brain.enabledTools as unknown[]).includes(tool))
        : defaults.brain.enabledTools,
      httpTools: parseList(brain.httpTools, parseTool),
      home: parseHome(brain.home),
      discardWithoutPhrase: bool(
        brain.discardWithoutPhrase,
        defaults.brain.discardWithoutPhrase,
      ),
      memory: bool(brain.memory, defaults.brain.memory),
    },
    device: {
      camera: device.camera === 'back' ? 'back' : defaults.device.camera,
      brightness:
        typeof brightness === 'number' && brightness >= 0 && brightness <= 1
          ? brightness
          : defaults.device.brightness,
      captions: bool(device.captions, defaults.device.captions),
      followUpSeconds:
        FOLLOW_UP_SECONDS.find((s) => s === device.followUpSeconds) ?? defaults.device.followUpSeconds,
      eyeColor:
        EYE_COLORS.find((color) => color.value === device.eyeColor)?.value ?? defaults.device.eyeColor,
      sleepAfterMinutes:
        SLEEP_AFTER_MINUTES.find((m) => m === device.sleepAfterMinutes) ??
        defaults.device.sleepAfterMinutes,
      sounds: SOUND_REACTIONS.find((s) => s === device.sounds) ?? defaults.device.sounds,
      setupDone: bool(device.setupDone, defaults.device.setupDone),
    },
  };
}

/** The config file content. Tool headers can hold credentials, so they are left out. */
export function serializeSettings({ brain, device }: AppSettings): string {
  const httpTools = brain.httpTools.map((tool) => ({ ...tool, headers: {} }));
  return JSON.stringify({ brain: { ...brain, httpTools }, device });
}

export function providerUses(brain: BrainConfig, providerId: string): string[] {
  return [
    brain.llm?.providerId === providerId && 'the language model',
    brain.stt?.providerId === providerId && 'speech to text',
    brain.tts.kind === 'server' && brain.tts.providerId === providerId && 'text to speech',
  ].filter((use): use is string => Boolean(use));
}

/** Clears the choices of a saved provider that changes from or to a text to speech only schema. */
export function fitToSchema(brain: BrainConfig, { id, schema }: Provider): BrainConfig {
  const before = brain.providers.find((p) => p.id === id)?.schema;
  if (!before || before === schema || (!textToSpeechOnly(before) && !textToSpeechOnly(schema))) return brain;
  return { ...removeProvider(brain, id), providers: brain.providers };
}

export function removeProvider(brain: BrainConfig, providerId: string): BrainConfig {
  return {
    ...brain,
    providers: brain.providers.filter((p) => p.id !== providerId),
    llm: brain.llm?.providerId === providerId ? null : brain.llm,
    stt: brain.stt?.providerId === providerId ? null : brain.stt,
    tts:
      brain.tts.kind === 'server' && brain.tts.providerId === providerId
        ? { kind: 'device' }
        : brain.tts,
  };
}

/** `Name: value` lines. Returns null if a line is not in that form. */
export function parseHeaders(lines: string): Record<string, string> | null {
  const headers: Record<string, string> = {};
  for (const line of lines.split('\n')) {
    if (!line.trim()) continue;
    const match = /^\s*([!#$%&'*+.^_`|~\w-]+)\s*:\s*(.*?)\s*$/.exec(line);
    if (!match) return null;
    headers[match[1]] = match[2];
  }
  return headers;
}

export function formatHeaders(headers: Record<string, string>): string {
  return Object.entries(headers)
    .map(([name, value]) => `${name}: ${value}`)
    .join('\n');
}

export function parseParameters(json: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(json);
    return isObject(value) ? value : null;
  } catch {
    return null;
  }
}

export function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}
