/** A little awareness of the room: sudden noises and people talking. Only sound levels are kept. */

const NOTICEABLE_DB = 12;
const LOUD_DB = 22;
/** In dB below full scale. A rise in a silent room can be large and still faint. */
const LOUD_MIN_DB = -30;
/** A noise counts again only after the level has been this close to the usual one. */
const REARM_DB = 6;
const ADAPT_SECONDS = 5;
const START_ADAPT_SECONDS = 0.5;
/** After the microphone starts, the usual level is not known yet. */
const START_SECONDS = 3;
/** The robot's own sounds and a touch are still heard for a while: there is no echo cancellation. */
const HOLD_SECONDS = 1;
/** Speech starts as suddenly as a bang, and the voice detector needs a moment to tell them apart. */
const DECIDE_SECONDS = 0.6;
const BETWEEN_SECONDS = 20;
const VOICE_WINDOW_SECONDS = 30;
/** Speech within the window: 40 % and 10 %. */
const VOICES_SECONDS = 12;
const RARE_SECONDS = 3;
const REMARK_AFTER_SECONDS = 1.5;
const REMARK_QUIET_SECONDS = 10 * 60;

/** `rise` is in dB above the usual level, and `level` in dB below full scale. */
export type Noise = { loud: boolean; rise: number; level: number };

export type Heard = {
  noise?: Noise;
  /** The robot may say something about a noise. Aborted when speech is heard first. */
  remark?: AbortSignal;
};

function decibels(samples: Float32Array): number {
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return 10 * Math.log10(sum / samples.length);
}

/** All durations are counted in audio samples. */
export class Surroundings {
  level: number | null = null;
  usual: number | null = null;
  voices = false;

  private time = 0;
  private startedUntil: number | null = null;
  private deafUntil = 0;
  private armed = false;
  private pending: { at: number; usual: number; peak: number; quiet: number } | null = null;
  private lastNoise = -Infinity;
  /** The last noise, talking or conversation. */
  private lastActivity = 0;
  private remarkAt: number | null = null;
  private remark: AbortController | null = null;
  /** Time that was listened to, without the robot's own sounds. */
  private listened = 0;
  private chunks: { end: number; speech: number }[] = [];
  private speech = 0;

  /** The microphone has stopped. */
  reset(): void {
    this.level = this.usual = this.startedUntil = null;
    this.voices = false;
    this.pending = this.remarkAt = null;
    this.remark?.abort();
    this.chunks = [];
    this.speech = 0;
  }

  /** The sounds from now on are the robot's own, or a touch. */
  hold(): void {
    this.deafUntil = this.time + HOLD_SECONDS;
  }

  /** `speech`: from the voice detector. `busy`: a capture or the robot itself is active. */
  add(samples: Float32Array, sampleRate: number, speech: boolean, busy: boolean): Heard {
    if (!samples.length) return {};
    // Android delivers zeros while another app has the microphone.
    if (!samples.some((sample) => sample !== 0)) {
      this.reset();
      return {};
    }
    const seconds = samples.length / sampleRate;
    this.time += seconds;
    if (this.startedUntil === null) {
      this.startedUntil = this.time + START_SECONDS;
      this.lastActivity = this.time;
    }
    const level = (this.level = decibels(samples));
    this.usual ??= level;
    if (busy) {
      this.hold();
      this.lastActivity = this.time;
      this.remark = null;
    } else if (speech) this.remark?.abort();

    const starting = this.time <= this.startedUntil;
    const deaf = starting || this.time <= this.deafUntil;
    const usual = this.usual;
    if (starting || !deaf) {
      const share = 1 - Math.exp(-seconds / (starting ? START_ADAPT_SECONDS : ADAPT_SECONDS));
      this.usual += share * (level - usual);
    }
    if (deaf) {
      this.armed = false;
      this.pending = this.remarkAt = null;
      return {};
    }

    this.addVoice(seconds, speech);
    if (speech) this.pending = this.remarkAt = null;
    const noise = this.noise(level, usual, seconds, speech);
    if (this.remarkAt !== null && this.time >= this.remarkAt) {
      this.remarkAt = null;
      this.remark = new AbortController();
      return { noise, remark: this.remark.signal };
    }
    return { noise };
  }

  private addVoice(seconds: number, speech: boolean): void {
    this.listened += seconds;
    this.chunks.push({ end: this.listened, speech: speech ? seconds : 0 });
    this.speech += speech ? seconds : 0;
    while (this.chunks[0].end <= this.listened - VOICE_WINDOW_SECONDS) {
      this.speech -= this.chunks.shift()!.speech;
    }
    if (this.speech >= VOICES_SECONDS) this.voices = true;
    else if (this.speech < RARE_SECONDS) this.voices = false;
    if (this.speech >= RARE_SECONDS) this.lastActivity = this.time;
  }

  private noise(level: number, usual: number, seconds: number, speech: boolean): Noise | undefined {
    const rise = level - usual;
    const pending = this.pending;
    if (pending) {
      pending.peak = Math.max(pending.peak, level);
      if (this.time - pending.at < DECIDE_SECONDS) return;
      this.pending = null;
      const above = pending.peak - pending.usual;
      const loud = above >= LOUD_DB && pending.peak >= LOUD_MIN_DB;
      this.lastNoise = this.lastActivity = this.time;
      if (loud && pending.quiet >= REMARK_QUIET_SECONDS) {
        this.remarkAt = pending.at + REMARK_AFTER_SECONDS;
      }
      return { loud, rise: above, level: pending.peak };
    }
    if (rise < REARM_DB) this.armed = true;
    else if (this.armed && rise >= NOTICEABLE_DB) {
      this.armed = false;
      const at = this.time - seconds;
      if (!speech && at - this.lastNoise >= BETWEEN_SECONDS) {
        this.pending = { at, usual, peak: level, quiet: at - this.lastActivity };
      }
    }
  }
}

export const REMARKS = ['What was that?', 'Did you hear that?'];
const REMARK_CHANCE = 1 / 3;
const REMARK_EVERY_MS = 30 * 60_000;
const NIGHT_FROM_HOUR = 22;
const NIGHT_TO_HOUR = 8;

/** Picks what to say about a noise, mostly nothing. */
export function createRemarks(random: () => number = Math.random) {
  let last = -Infinity;
  return (now: Date): string | null => {
    const hour = now.getHours();
    if (hour >= NIGHT_FROM_HOUR || hour < NIGHT_TO_HOUR) return null;
    if (now.getTime() - last < REMARK_EVERY_MS || random() >= REMARK_CHANCE) return null;
    last = now.getTime();
    return REMARKS[Math.floor(random() * REMARKS.length)];
  };
}
