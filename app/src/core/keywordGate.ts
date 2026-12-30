import { RingBuffer } from './ringBuffer';

const FLOOR_US = 3_000_000;
const PAUSE_US = 500_000;
const REPLAY_SECONDS = 0.3;
// In 16-bit units.
const MARGIN = 3;

/**
 * Finds the chunks before which the keyword stream has to restart: those where the sound level rises
 * after a pause. The engine resets its stream repeatedly during silence, and often misses a phrase
 * that meets such a reset.
 */
export class KeywordGate {
  private levels: { end: number; level: number }[] = [];
  private time = 0;
  private lastRise = -Infinity;
  private replay: RingBuffer | null = null;

  /**
   * Returns the audio before this chunk that a restarted stream has to hear again, or null if the
   * stream stays. All chunks must have the same sample rate.
   */
  add(samples: Float32Array, sampleRate: number): Float32Array | null {
    if (!samples.length) return null;
    const capacity = Math.round(REPLAY_SECONDS * sampleRate);
    this.replay ??= new RingBuffer(capacity);
    const start = this.time;
    this.time += Math.round((samples.length / sampleRate) * 1_000_000);

    let sum = 0;
    for (const sample of samples) sum += sample * sample;
    const level = Math.sqrt(sum / samples.length) * 32768;
    while (this.levels.length && this.levels[0].end <= start - FLOOR_US) this.levels.shift();
    this.levels.push({ end: this.time, level });
    const floor = this.levels.reduce((low, entry) => Math.min(low, entry.level), level);

    let before: Float32Array | null = null;
    if (level > 2 * floor + MARGIN) {
      if (this.time - this.lastRise > PAUSE_US) before = this.replay.last(capacity);
      this.lastRise = this.time;
    }
    this.replay.push(samples);
    return before;
  }
}
