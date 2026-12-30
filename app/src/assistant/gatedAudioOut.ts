import type { AudioOut } from '../brain/types';

/** Starts each sound only once `ready` resolves, so that a capture does not record it. */
export function gateAudioOut(
  out: AudioOut,
  ready: (signal: AbortSignal) => Promise<void>,
): AudioOut {
  return {
    async play(audio, mediaType, signal) {
      await ready(signal);
      if (!signal.aborted) await out.play(audio, mediaType, signal);
    },
    async speak(text, voice, signal) {
      await ready(signal);
      if (!signal.aborted) await out.speak(text, voice, signal);
    },
  };
}
