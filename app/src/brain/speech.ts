import type { Expression } from './types';
import type { Audio } from './audioApi';
import { abortable } from './http';

/** Groq's speech models accept at most this many characters. */
const MAX_CHUNK = 200;
const BOUNDARY = /([.!?…]+["'”’)\]*_]*(?=\s)|[。！？]+|\n)/;

/** Cuts a streamed reply into sentences. */
export function sentenceSplitter(onSentence: (sentence: string) => void) {
  let buffer = '';
  const emit = (text: string) => {
    let rest = text.trim();
    while (rest.length > MAX_CHUNK) {
      const head = rest.slice(0, MAX_CHUNK);
      const comma = Math.max(head.lastIndexOf(', '), head.lastIndexOf('; '));
      const space = head.lastIndexOf(' ');
      const cut = comma > 0 ? comma + 1 : space > 0 ? space : MAX_CHUNK;
      onSentence(rest.slice(0, cut));
      rest = rest.slice(cut).trim();
    }
    if (rest) onSentence(rest);
  };
  return {
    push(delta: string) {
      buffer += delta;
      let from = 0;
      for (;;) {
        const match = BOUNDARY.exec(buffer.slice(from));
        if (!match) break;
        const end = from + match.index + match[0].length;
        // "1." is a list number, not a sentence.
        if (/^\s*\d+\.$/.test(buffer.slice(0, end))) {
          from = end;
          continue;
        }
        emit(buffer.slice(0, end));
        buffer = buffer.slice(end);
        from = 0;
      }
      if (buffer.length > MAX_CHUNK) {
        const space = buffer.lastIndexOf(' ');
        if (space > 0) {
          emit(buffer.slice(0, space));
          buffer = buffer.slice(space);
        }
      }
    },
    flush() {
      emit(buffer);
      buffer = '';
    },
  };
}

export function stripMarkdown(text: string): string {
  const plain = text
    .replace(/```\w*/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(#{1,6}|>|[-*+])\s+/gm, '')
    .replace(/[*`~|]+/g, '')
    .replace(/(^|\W)_+|_+(?=\W|$)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  return /[\p{L}\p{N}]/u.test(plain) ? plain : '';
}

export const EXPRESSIONS: Expression[] = [
  'neutral', 'happy', 'laughing', 'excited', 'love', 'proud', 'playful', 'shy', 'curious', 'amazed', 'surprised',
  'confused', 'skeptical', 'suspicious', 'worried', 'scared', 'sad', 'angry', 'annoyed', 'bored', 'sleepy',
];

const LONGEST_TAG = Math.max(...EXPRESSIONS.map((name) => name.length)) + '[  ]'.length;

/** Takes tags such as `[happy]` out of streamed text. */
export function expressionTags(onText: (text: string) => void, onTag: (expression: Expression) => void) {
  let buffer = '';
  const push = (delta: string, end = false) => {
    buffer += delta;
    for (let at = buffer.indexOf('['); at >= 0; at = buffer.indexOf('[')) {
      if (at) onText(buffer.slice(0, at));
      buffer = buffer.slice(at);
      const close = buffer.indexOf(']');
      // A tag can be split between two chunks, so its possible start is held back.
      if (close < 0 && !end && buffer.length < LONGEST_TAG) return;
      const name = buffer.slice(1, close).trim().toLowerCase();
      const expression = close > 0 ? EXPRESSIONS.find((e) => e === name) : undefined;
      if (expression) onTag(expression);
      else onText('[');
      buffer = buffer.slice(expression ? close + 1 : 1);
    }
    if (buffer) onText(buffer);
    buffer = '';
  };
  return { push, end: () => push('', true) };
}

export type Voice = {
  /** Absent for the device voice. */
  synthesize?(text: string): Promise<Audio>;
  play(audio: Audio): Promise<void>;
  speak(text: string): Promise<void>;
};

/** Speaks sentences in order, preparing the next one while one plays. */
export function speaker(
  voice: Voice,
  signal: AbortSignal,
  onStart: () => void,
  /** `fallback`: the device voice takes over. */
  onError: (error: unknown, fallback: boolean) => void,
) {
  const queue: { text: string; audio?: Promise<Audio | null>; onPlay?: () => void }[] = [];
  let running: Promise<void> | null = null;
  let useDevice = !voice.synthesize;

  const fail = (error: unknown) => {
    if (signal.aborted || useDevice) return;
    useDevice = true;
    onError(error, true);
  };
  const prepare = () => {
    const next = queue[0];
    if (!next || next.audio || useDevice) return;
    next.audio = voice.synthesize!(next.text).catch((error) => (fail(error), null));
  };

  async function run() {
    while (queue.length && !signal.aborted) {
      prepare();
      const { text, audio, onPlay } = queue.shift()!;
      prepare();
      try {
        const ready = audio ? await abortable(audio, signal) : null;
        onStart();
        onPlay?.();
        let played = false;
        if (ready) {
          try {
            await abortable(voice.play(ready), signal);
            played = true;
          } catch (error) {
            fail(error);
          }
        }
        if (!played && !signal.aborted) await abortable(voice.speak(text), signal);
      } catch (error) {
        if (!signal.aborted) onError(error, false);
      }
    }
    running = null;
  }

  return {
    /** `onPlay` runs when the sentence starts to be heard, or at once without a sentence. */
    add(sentence: string, onPlay?: () => void) {
      const text = stripMarkdown(sentence);
      if (signal.aborted) return;
      if (!text) return onPlay?.();
      queue.push({ text, onPlay });
      prepare();
      running ??= run();
    },
    async done() {
      await running;
    },
  };
}
