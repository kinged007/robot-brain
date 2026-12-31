/** Contract between the brain (plain TypeScript), the device layer and the settings screens. */

import type { HomeAssistant } from './homeAssistant';
import type { HomeConfig } from './homeConfig';
import type { Memory } from './memory';
import type { Timers } from './timers';

export type Schema = 'openai' | 'anthropic' | 'elevenlabs' | 'deepgram';

/** A server the app talks to. Its API key is stored in the device's secure storage under `id`. */
export type Provider = {
  id: string;
  name: string;
  schema: Schema;
  /** `openai`: includes the version path (https://api.groq.com/openai/v1). `anthropic`, `elevenlabs` and `deepgram`: the host root. */
  baseUrl: string;
};

export type LlmConfig = {
  providerId: string;
  model: string;
  maxTokens: number;
  /** Sent only when set, because many servers reject it. */
  effort?: 'low' | 'medium' | 'high';
};

export type SttConfig = { providerId: string; model: string; language?: string };

export type TtsConfig =
  | { kind: 'device'; voice?: string }
  | {
      kind: 'server';
      providerId: string;
      model: string;
      voice: string;
      /** Deepgram only: it may use the texts to improve its models. */
      modelImprovement?: boolean;
    };

export type JsonSchema = Record<string, unknown>;

/** A tool added by the user. The arguments are sent as JSON, or as query parameters for GET. */
export type HttpTool = {
  id: string;
  name: string;
  description: string;
  parameters: JsonSchema;
  method: 'GET' | 'POST';
  url: string;
  /** Stored in secure storage, because headers can hold credentials. */
  headers: Record<string, string>;
};

export type BuiltInTool = 'move' | 'turn' | 'stop' | 'look';

export type BrainConfig = {
  providers: Provider[];
  llm: LlmConfig | null;
  stt: SttConfig | null;
  tts: TtsConfig;
  personality: string;
  enabledTools: BuiltInTool[];
  httpTools: HttpTool[];
  /** Drop a capture whose transcript does not contain the wake phrase. */
  discardWithoutPhrase: boolean;
  home: HomeConfig;
  /** Save facts and exchanges, and send them. */
  memory: boolean;
};

export type Expression =
  | 'neutral'
  | 'happy'
  | 'laughing'
  | 'excited'
  | 'love'
  | 'proud'
  | 'playful'
  | 'shy'
  | 'curious'
  | 'amazed'
  | 'surprised'
  | 'confused'
  | 'skeptical'
  | 'suspicious'
  | 'worried'
  | 'scared'
  | 'sad'
  | 'angry'
  | 'annoyed'
  | 'bored'
  | 'sleepy';

export type Photo = { base64: string; mediaType: 'image/jpeg' };

export interface Camera {
  takePhoto(signal: AbortSignal): Promise<Photo>;
}

/** Results are short sentences for the model, such as "Moved 30 cm" or "Stopped: obstacle ahead". */
export interface Body {
  move(centimeters: number, signal: AbortSignal): Promise<string>;
  /** Positive is clockwise, seen from above. */
  turn(degrees: number, signal: AbortSignal): Promise<string>;
  stop(): Promise<void>;
}

/** Both calls resolve when playback has finished and stop at once when `signal` aborts. */
export interface AudioOut {
  play(audio: Uint8Array, mediaType: string, signal: AbortSignal): Promise<void>;
  speak(text: string, voice: string | undefined, signal: AbortSignal): Promise<void>;
}

export type BrainState = 'idle' | 'transcribing' | 'thinking' | 'looking' | 'moving' | 'speaking';

/** Why the robot says a line of its own. */
export type Remark = 'noise' | 'timer';

export type BrainEvents = {
  onState(state: BrainState): void;
  onExpression(expression: Expression): void;
  onTranscript(text: string): void;
  /** A line of the app's own is about to be heard. It is not part of the conversation. */
  onRemark(line: string, about: Remark): void;
  /** The reply so far. */
  onReply(text: string): void;
  /** The transcript did not contain the wake phrase, so the capture was dropped. */
  onDiscard(transcript: string): void;
  onError(message: string): void;
  /** A spoken turn has finished, including its speech. `ended`: the person wanted the robot to stop. */
  onTurnEnd(ended: boolean): void;
};

export type BrainDeps = {
  /** Must support streaming response bodies. */
  fetch: typeof fetch;
  getApiKey(providerId: string): Promise<string | null>;
  camera: Camera;
  body: Body;
  audioOut: AudioOut;
  events: BrainEvents;
  timers?: Timers;
  homeAssistant?: HomeAssistant;
  /** Absent: nothing is remembered. */
  memory?: Memory;
};

export interface Brain {
  configure(config: BrainConfig, wakePhrase: string): void;
  /**
   * Stops speech and movement at once. `captureId` is new for each wake.
   * `followUp`: spoken without the wake phrase, in a conversation that is still open.
   */
  wake(captureId: number, followUp?: boolean): void;
  /** A later capture with the same id starts with the same audio and replaces the earlier one. */
  capture(captureId: number, wav: Uint8Array): void;
  sendText(text: string): void;
  /**
   * Says a line of the app's own, unless the robot is busy or `signal` aborts first, which the
   * result `false` reports. It starts no
   * conversation, and the next one is told about it.
   */
  say(line: string, signal: AbortSignal, about?: Remark): boolean;
  /** Stops speech, movement and any request. */
  cancel(): void;
  /** Clears the conversation. */
  forget(): void;
}
