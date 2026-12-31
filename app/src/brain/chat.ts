/** What the two API schemas have in common, as used by the model loop. */

import type { Server } from './http';
import type { JsonSchema, LlmConfig, Photo } from './types';

export type Message = Record<string, unknown>;

export type ToolSpec = { name: string; description: string; parameters: JsonSchema };

/** `input` is undefined when the arguments were not a JSON object. */
export type ToolCall = { id: string; name: string; input: Record<string, unknown> | undefined };

export type ToolResult = { id: string; content: string; isError?: boolean; photo?: Photo };

export type Reply = {
  /** The history entry, to be sent back unchanged. */
  message: Message | null;
  calls: ToolCall[];
  stop: 'done' | 'tools' | 'length' | 'refusal';
};

export type ChatRequest = {
  fetch: typeof fetch;
  server: Server;
  llm: LlmConfig;
  system: string;
  tools: ToolSpec[];
  history: Message[];
  signal: AbortSignal;
  onText(delta: string): void;
};

export interface ChatSchema {
  user(text: string, photo?: Photo): Message;
  /** An assistant message written by the app, to close a turn that did not finish. */
  assistant(text: string): Message;
  results(results: ToolResult[]): Message[];
  /** The history as it goes to the server. */
  sent(history: Message[]): Message[];
  send(request: ChatRequest): Promise<Reply>;
}

export const LLM_TIMEOUT_MS = 120_000;

export function parseArguments(json: string): Record<string, unknown> | undefined {
  try {
    const value = JSON.parse(json || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : undefined;
  } catch {
    return undefined;
  }
}
