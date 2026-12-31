import { concat, resample } from './audio';
import type { CaptureMachine } from './captureMachine';
import { KeywordGate } from './keywordGate';

export const VAD_SAMPLE_RATE = 16000;

export type Recognizer = {
  /**
   * Feeds audio to the keyword spotter and returns the keyword, if any. Decoding stops at the first
   * keyword; an empty array continues decoding the audio that is left.
   */
  spot: (samples: Float32Array, sampleRate: number) => Promise<string | null>;
  isSpeech: (samples: Float32Array) => Promise<boolean>;
  /** Starts a new keyword stream. The voice detector keeps its state. */
  restartSpotter: () => Promise<void>;
  reset: () => Promise<void>;
};

type Item = { samples: Float32Array; sampleRate: number } | (() => Promise<void>);

/** Processes audio chunks in order, one native call at a time, without dropping any. */
export class Pipeline {
  private queue: Item[] = [];
  private draining: Promise<void> | null = null;
  private sampleRate = 0;
  private queuedSeconds = 0;
  private gate = new KeywordGate();

  constructor(
    private machine: CaptureMachine,
    private recognizer: Recognizer,
    private onError: (error: unknown) => void,
    private onBacklog: (seconds: number) => void = () => {},
    private onAudio: (samples: Float32Array, sampleRate: number, speech: boolean) => void = () => {},
  ) {}

  push(samples: Float32Array, sampleRate: number): void {
    this.queuedSeconds += samples.length / sampleRate;
    this.enqueue({ samples, sampleRate });
  }

  /** The audio stream was restarted. Takes effect after the chunks already queued. */
  restart(): void {
    this.enqueue(() => this.reset());
  }

  /** Runs `task` between chunks, so that it does not overlap another native call. */
  run(task: () => Promise<void>): void {
    this.enqueue(task);
  }

  /**
   * Resolves when a sound can be played without being recorded into a capture, or when `signal`
   * aborts. Audio queued before the call is processed first.
   */
  readyForPlayback(signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      if (signal.aborted) return resolve();
      let cancel = () => {};
      const done = () => {
        signal.removeEventListener('abort', done);
        cancel();
        resolve();
      };
      signal.addEventListener('abort', done);
      this.run(async () => {
        if (signal.aborted) return;
        this.machine.closeFollowUp();
        cancel = this.machine.whenQuiet(done);
      });
    });
  }

  async idle(): Promise<void> {
    await this.draining;
  }

  private report<T>(fallback: T) {
    return (error: unknown): T => {
      this.onError(error);
      return fallback;
    };
  }

  private enqueue(item: Item): void {
    this.queue.push(item);
    this.draining ??= this.drain();
  }

  private async drain(): Promise<void> {
    // Lets `draining` be assigned before the loop can finish.
    await Promise.resolve();
    for (let item = this.queue.shift(); item; item = this.queue.shift()) {
      try {
        if (typeof item === 'function') await item();
        else await this.process(item.samples, item.sampleRate);
      } catch (error) {
        this.onError(error);
      }
    }
    this.draining = null;
  }

  private async reset(): Promise<void> {
    this.machine.interrupt();
    this.gate = new KeywordGate();
    await this.recognizer.reset();
  }

  private async process(samples: Float32Array, sampleRate: number): Promise<void> {
    this.queuedSeconds = Math.max(0, this.queuedSeconds - samples.length / sampleRate);
    this.onBacklog(this.queuedSeconds);
    // The native spotter cannot change sample rate within one stream.
    if (this.sampleRate && sampleRate !== this.sampleRate) await this.reset();
    this.sampleRate = sampleRate;

    this.machine.audio(samples, sampleRate);
    const before = this.gate.add(samples, sampleRate);
    const heard = before ? await this.restartSpotter(before, samples) : samples;
    // A failed native call must not stop the capture from reaching its end.
    let keyword = await this.spot(heard, sampleRate);
    if (keyword) this.machine.wake(keyword);
    const speech = await this.recognizer
      .isSpeech(resample(samples, sampleRate, VAD_SAMPLE_RATE))
      .catch(this.report(false));
    this.machine.voice(speech);
    // Decode what is left after a keyword now, so it does not wait for the next chunk.
    while (keyword) {
      keyword = await this.spot(new Float32Array(0), sampleRate);
      if (keyword) this.machine.wake(keyword);
    }
    this.onAudio(samples, sampleRate, speech);
  }

  /** Returns the audio for the spotter: a new stream also hears what came before the chunk. */
  private async restartSpotter(before: Float32Array, samples: Float32Array): Promise<Float32Array> {
    try {
      await this.recognizer.restartSpotter();
      return concat([before, samples]);
    } catch (error) {
      this.onError(error);
      return samples;
    }
  }

  private spot(samples: Float32Array, sampleRate: number): Promise<string | null> {
    return this.recognizer.spot(samples, sampleRate).catch(this.report(null));
  }
}
