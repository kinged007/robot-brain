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

export type EndReason = 'silence' | 'no-command' | 'max' | 'new-wake' | 'interrupted';

export type Capture = {
  keyword: string;
  samples: Float32Array;
  sampleRate: number;
  /** `pause`: handed over at a silence while the capture stays open. */
  reason: EndReason | 'pause';
};

export type CaptureEvents = {
  onWake: (keyword: string) => void;
  onCapture: (capture: Capture) => void;
  /** The capture is closed. No `onCapture` precedes it if nothing was said after a `pause`. */
  onEnd: () => void;
};

type Active = {
  keyword: string;
  parts: Float32Array[];
  length: number;
  sinceWake: number;
  heardCommand: boolean;
  handedOver: boolean;
};

/**
 * Idle/capture state machine. All durations are counted in audio samples.
 * For each chunk: `audio`, then `wake` if the chunk completed a keyword, then `voice`.
 */
export class CaptureMachine {
  private ring: RingBuffer | null = null;
  private sampleRate = 0;
  private lastChunkLength = 0;
  // Counted while idle too: a command can be over before a late detection.
  private silence = 0;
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
    if (!this.ring) return;
    this.finish('new-wake');
    const preRoll = this.ring.last(Math.round(this.config.preRollSeconds * this.sampleRate));
    this.active = {
      keyword,
      parts: [preRoll],
      length: preRoll.length,
      sinceWake: 0,
      heardCommand: false,
      handedOver: false,
    };
    this.events.onWake(keyword);
  }

  voice(speech: boolean): void {
    this.silence = speech ? 0 : this.silence + this.lastChunkLength;
    const active = this.active;
    if (!active) return;
    const { graceSeconds, endSilenceSeconds, noCommandSeconds, maxSeconds } = this.config;
    const rate = this.sampleRate;
    active.sinceWake += this.lastChunkLength;
    // Speech after a handed over pause cannot be the end of the wake phrase.
    if (speech && (active.handedOver || active.sinceWake > graceSeconds * rate)) {
      active.heardCommand = true;
    }
    const paused = this.silence >= endSilenceSeconds * rate;

    if (active.length >= maxSeconds * rate) this.finish('max');
    else if (active.heardCommand) {
      if (paused) this.finish('silence');
    } else if (!speech && active.sinceWake >= noCommandSeconds * rate) this.finish('no-command');
    else if (paused && !active.handedOver) {
      active.handedOver = true;
      this.handOver(active, 'pause');
    }
  }

  /** The audio stream was broken: end any capture and discard the buffered audio. */
  interrupt(): void {
    this.finish('interrupted');
    this.ring = null;
    this.silence = 0;
  }

  private finish(reason: EndReason): void {
    const active = this.active;
    if (!active) return;
    this.active = null;
    // Without speech since the pause, the audio holds nothing that was not handed over.
    if (!active.handedOver || active.heardCommand) this.handOver(active, reason);
    this.events.onEnd();
  }

  private handOver({ keyword, parts }: Active, reason: Capture['reason']): void {
    this.events.onCapture({ keyword, samples: concat(parts), sampleRate: this.sampleRate, reason });
  }
}
