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
  const queue: { text: string; audio?: Promise<Audio | null> }[] = [];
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
      const { text, audio } = queue.shift()!;
      prepare();
      try {
        const ready = audio ? await abortable(audio, signal) : null;
        onStart();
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
    add(sentence: string) {
      const text = stripMarkdown(sentence);
      if (!text || signal.aborted) return;
      queue.push({ text });
      prepare();
      running ??= run();
    },
    async done() {
      await running;
    },
  };
}
