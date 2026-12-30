import { encodeWav } from './audio';

export type WakeListener = {
  /** `captureId` is new for each wake. */
  onWake: (captureId: number) => void;
  /** A later capture with the same id starts with the same audio and replaces the earlier one. */
  onCapture: (captureId: number, wav: Uint8Array) => void;
};

/** Numbers the wakes and hands wake and capture events to the subscribers. */
export class WakeEvents {
  private captureId = 0;
  private listeners = new Set<WakeListener>();

  constructor(private onError: (error: unknown) => void) {}

  subscribe(listener: WakeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  wake(): void {
    this.captureId++;
    this.emit((listener) => listener.onWake(this.captureId));
  }

  capture(samples: Float32Array, sampleRate: number): Uint8Array {
    const wav = encodeWav(samples, sampleRate);
    this.emit((listener) => listener.onCapture(this.captureId, wav));
    return wav;
  }

  // A failing subscriber must not stop the audio pipeline.
  private emit(call: (listener: WakeListener) => void): void {
    this.listeners.forEach((listener) => {
      try {
        call(listener);
      } catch (error) {
        this.onError(error);
      }
    });
  }
}
