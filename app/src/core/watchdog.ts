export const CHECK_MS = 500;
export const NO_AUDIO_MS = 1000;
const LATE_MS = 250;

/**
 * A late check means that the JS thread was busy, and buffers that arrived meanwhile can still be
 * waiting for delivery. Only an on-time check can report missing audio.
 */
export function audioMissing(now: number, previousCheck: number, lastAudio: number): boolean {
  return now - previousCheck <= CHECK_MS + LATE_MS && now - lastAudio >= NO_AUDIO_MS;
}
