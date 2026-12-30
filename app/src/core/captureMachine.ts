import { concat } from './audio';
import { RingBuffer } from './ringBuffer';

export type CaptureConfig = {
  bufferSeconds: number;
  preRollSeconds: number;
  graceSeconds: number;
  endSilenceSeconds: number;
  noCommandSeconds: number;
  maxSeconds: number;
};

export type EndReason = 'silence' | 'no-command' | 'max' | 'interrupted';

export type Capture = {
  keyword: string;
  samples: Float32Array;
  sampleRate: number;
  reason: EndReason;
};

export type CaptureEvents = {
  onWake: (keyword: string) => void;
  onCapture: (capture: Capture) => void;
};

type Active = {
  keyword: string;
  parts: Float32Array[];
  length: number;
  sinceWake: number;
  silence: number;
  heardCommand: boolean;
};

/**
 * Idle/capture state machine. All durations are counted in audio samples.
 * For each chunk: `audio`, then `wake` if the chunk completed a keyword, then `voice`.
 */
export class CaptureMachine {
  private ring: RingBuffer | null = null;
  private sampleRate = 0;
  private lastChunkLength = 0;
  private active: Active | null = null;

  constructor(
    private config: CaptureConfig,
    private events: CaptureEvents,
  ) {}

  get capturing(): boolean {
    return this.active !== null;
  }

  audio(samples: Float32Array, sampleRate: number): void {
    if (sampleRate !== this.sampleRate) {
      this.interrupt();
      this.sampleRate = sampleRate;
    }
    this.ring ??= new RingBuffer(Math.round(this.config.bufferSeconds * sampleRate));
    this.ring.push(samples);
    this.lastChunkLength = samples.length;
    if (this.active) {
      this.active.parts.push(samples);
      this.active.length += samples.length;
    }
  }

  wake(keyword: string): void {
    if (this.active || !this.ring) return;
    const preRoll = this.ring.last(Math.round(this.config.preRollSeconds * this.sampleRate));
    this.active = {
      keyword,
      parts: [preRoll],
      length: preRoll.length,
      sinceWake: 0,
      silence: 0,
      heardCommand: false,
    };
    this.events.onWake(keyword);
  }

  voice(speech: boolean): void {
    const active = this.active;
    if (!active) return;
    const { graceSeconds, endSilenceSeconds, noCommandSeconds, maxSeconds } = this.config;
    const rate = this.sampleRate;
    active.sinceWake += this.lastChunkLength;
    active.silence = speech ? 0 : active.silence + this.lastChunkLength;
    if (speech && active.sinceWake > graceSeconds * rate) active.heardCommand = true;

    if (active.length >= maxSeconds * rate) this.finish('max');
    else if (active.heardCommand && active.silence >= endSilenceSeconds * rate) this.finish('silence');
    else if (!active.heardCommand && !speech && active.sinceWake >= noCommandSeconds * rate) {
      this.finish('no-command');
    }
  }

  /** The audio stream was broken: end any capture and discard the buffered audio. */
  interrupt(): void {
    if (this.active) this.finish('interrupted');
    this.ring = null;
  }

  private finish(reason: EndReason): void {
    if (!this.active) return;
    const { keyword, parts } = this.active;
    this.active = null;
    this.events.onCapture({ keyword, samples: concat(parts), sampleRate: this.sampleRate, reason });
  }
}
