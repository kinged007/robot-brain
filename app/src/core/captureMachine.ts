import { concat } from './audio';
import { RingBuffer } from './ringBuffer';

/** Speech this soon after a sound does not start a follow-up capture: it can be the sound itself. */
const FOLLOW_UP_GUARD_SECONDS = 0.4;

export type CaptureConfig = {
  bufferSeconds: number;
  preRollSeconds: number;
  graceSeconds: number;
  endSilenceSeconds: number;
  /** After this much speech, `longEndSilenceSeconds` ends the capture: people pause while they explain. */
  longSpeechSeconds: number;
  longEndSilenceSeconds: number;
  noCommandSeconds: number;
  maxSeconds: number;
};

export type EndReason = 'silence' | 'no-command' | 'max' | 'new-wake' | 'interrupted';

export type Capture = {
  /** Empty for a follow-up capture. */
  keyword: string;
  samples: Float32Array;
  sampleRate: number;
  /** `pause`: handed over at a silence while the capture stays open. */
  reason: EndReason | 'pause';
};

export type CaptureEvents = {
  onWake: (keyword: string) => void;
  /** Speech in the follow-up window has started a capture. */
  onFollowUp: () => void;
  /** The follow-up window has opened or closed. */
  onWindow: (open: boolean) => void;
  onCapture: (capture: Capture) => void;
  /** The capture is closed. No `onCapture` precedes it if nothing was said after a `pause`. */
  onEnd: () => void;
};

/** Positions in samples. The pre-roll of a follow-up capture does not go back before `opened`. */
type Window = { opened: number; until: number };

type Active = {
  keyword: string;
  parts: Float32Array[];
  length: number;
  sinceWake: number;
  heardCommand: boolean;
  /** How much of the command was speech. */
  spoken: number;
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
  private waiting = new Set<() => void>();
  private position = 0;
  private window: Window | null = null;
  /** The window that a follow-up capture was started from. */
  private interrupted: Window | null = null;
  private cancelOpening = () => {};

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
    this.position += samples.length;
    if (this.active) {
      this.active.parts.push(samples);
      this.active.length += samples.length;
    }
  }

  wake(keyword: string): void {
    if (!this.ring) return;
    this.closeFollowUp();
    // The pre-roll of the wake holds the start of a follow-up, which is not sent on its own.
    if (this.active && !this.active.keyword) this.close();
    else this.finish('new-wake');
    this.start(keyword, Math.round(this.config.preRollSeconds * this.sampleRate), false);
    this.events.onWake(keyword);
  }

  voice(speech: boolean): void {
    this.advance(speech);
    this.release();
    this.followUp(speech);
  }

  /**
   * Opens the window in which speech starts a capture without a wake word. While a capture holds
   * speech that was not handed over, the window opens when it ends.
   */
  openFollowUp(seconds: number): void {
    this.closeFollowUp();
    this.cancelOpening = this.whenQuiet(() => {
      if (!this.ring) return;
      const until = this.position + Math.round(seconds * this.sampleRate);
      this.setWindow({ opened: this.position, until });
    });
  }

  /** The follow-up capture had no words, so its window goes on for the time that is left. */
  resumeFollowUp(): void {
    const window = this.interrupted;
    this.interrupted = null;
    if (window && !this.active && this.position < window.until) this.setWindow(window);
  }

  closeFollowUp(): void {
    this.cancelOpening();
    this.interrupted = null;
    this.setWindow(null);
  }

  private setWindow(window: Window | null): void {
    const changed = !window !== !this.window;
    this.window = window;
    if (changed) this.events.onWindow(window !== null);
  }

  private followUp(speech: boolean): void {
    const window = this.window;
    if (!window) return;
    if (this.position >= window.until) return this.setWindow(null);
    const since = this.position - window.opened;
    if (!speech || since <= FOLLOW_UP_GUARD_SECONDS * this.sampleRate) return;
    this.setWindow(null);
    this.interrupted = window;
    this.start('', Math.min(since, Math.round(this.config.preRollSeconds * this.sampleRate)), true);
    this.events.onFollowUp();
  }

  private start(keyword: string, preRollSamples: number, heardCommand: boolean): void {
    const preRoll = this.ring!.last(preRollSamples);
    this.active = {
      keyword,
      parts: [preRoll],
      length: preRoll.length,
      sinceWake: 0,
      heardCommand,
      spoken: 0,
      handedOver: false,
    };
  }

  private advance(speech: boolean): void {
    this.silence = speech ? 0 : this.silence + this.lastChunkLength;
    const active = this.active;
    if (!active) return;
    const { graceSeconds, noCommandSeconds, maxSeconds, longSpeechSeconds } = this.config;
    const rate = this.sampleRate;
    active.sinceWake += this.lastChunkLength;
    // Speech after a handed over pause cannot be the end of the wake phrase.
    if (speech && (active.handedOver || active.sinceWake > graceSeconds * rate)) {
      active.heardCommand = true;
    }
    if (speech && active.heardCommand) active.spoken += this.lastChunkLength;
    const long = active.spoken > longSpeechSeconds * rate;
    const endSilence = long ? this.config.longEndSilenceSeconds : this.config.endSilenceSeconds;
    const paused = this.silence >= endSilence * rate;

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
    this.release();
    this.closeFollowUp();
  }

  /** Closes the capture without handing it over, and the follow-up window. */
  discard(): void {
    this.closeFollowUp();
    if (this.active) this.close();
    this.release();
  }

  /**
   * Calls `ready` once, when a sound can be played without being recorded into a capture: at once
   * without a capture, or as soon as the capture holds nothing that was not handed over, which closes
   * it. While the user speaks, that is when the capture ends. Returns the function that cancels.
   */
  whenQuiet(ready: () => void): () => void {
    this.waiting.add(ready);
    this.release();
    return () => {
      this.waiting.delete(ready);
    };
  }

  private release(): void {
    if (!this.waiting.size) return;
    if (this.active) {
      if (!this.active.handedOver || this.active.heardCommand) return;
      this.close();
    }
    const waiting = [...this.waiting];
    this.waiting.clear();
    waiting.forEach((ready) => ready());
  }

  private close(): void {
    this.active = null;
    this.events.onEnd();
  }

  private finish(reason: EndReason): void {
    const active = this.active;
    if (!active) return;
    this.active = null;
    if (this.interrupted) this.interrupted.opened = this.position;
    // Without speech since the pause, the audio holds nothing that was not handed over.
    if (!active.handedOver || active.heardCommand) this.handOver(active, reason);
    this.events.onEnd();
  }

  private handOver({ keyword, parts }: Active, reason: Capture['reason']): void {
    this.events.onCapture({ keyword, samples: concat(parts), sampleRate: this.sampleRate, reason });
  }
}
