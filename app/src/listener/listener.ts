import {
  AudioStream,
  AudioStreamBuffer,
  createAudioPlayer,
  getRecordingPermissionsAsync,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
} from 'expo-audio';
import { Directory, File, Paths } from 'expo-file-system';
import { AppState } from 'react-native';

import RecordingFeedback from '../../modules/recording-feedback';
import { Capture, CaptureMachine } from '../core/captureMachine';
import { Pipeline } from '../core/pipeline';
import { isRecording } from '../core/recordings';
import { Noise, Surroundings } from '../core/surroundings';
import { WakeEvents, WakeListener } from '../core/wakeEvents';
import { audioMissing, CHECK_MS } from '../core/watchdog';
import { CAPTURE_CONFIG, DEFAULT_SETTINGS, Settings } from '../defaults';
import { createStore } from '../ui/createStore';
import { prepareChime, wakeFeedback } from './feedback';
import { initSpotter, loadModels, recognizer } from './recognizer';
import { Counts, load, save } from './store';

/** `listening` is set only while audio is arriving. */
export type Status = 'loading' | 'off' | 'starting' | 'listening' | 'no-audio' | 'denied' | 'playing';

export type LastCapture = { uri: string; seconds: number; reason: Capture['reason'] };

export type Snapshot = {
  status: Status;
  capturing: boolean;
  /** Speech without the wake word starts a capture. */
  followUp: boolean;
  /** The last sudden noise that the robot reacts to. `id` is new for each one. */
  noise: { id: number; loud: boolean } | null;
  /** People have been talking nearby for a while. */
  voices: boolean;
  wanted: boolean;
  error: string | null;
  backlog: number;
  maxBacklog: number;
  sampleRate: number;
  lastDetection: { keyword: string; time: Date } | null;
  lastCapture: LastCapture | null;
  settings: Settings;
  counts: Counts;
};

/** For the Lab screen. Not part of the snapshot, because it changes with every chunk. */
export type Levels = {
  level: number | null;
  usual: number | null;
  noise: (Noise & { time: Date }) | null;
};

const RESTART_MS = 3000;
// expo-audio on iOS deactivates the session 100 ms after a stream or player stops, which would end a
// stream started before then.
const SETTLE_MS = 300;

class Listener {
  private snapshot: Snapshot = {
    status: 'loading',
    capturing: false,
    followUp: false,
    noise: null,
    voices: false,
    wanted: true,
    error: null,
    backlog: 0,
    maxBacklog: 0,
    sampleRate: 0,
    lastDetection: null,
    lastCapture: null,
    settings: DEFAULT_SETTINGS,
    counts: { wakes: 0, missed: 0, falseWakes: 0 },
  };
  private subscribers = new Set<() => void>();
  private stream: AudioStream | null = null;
  private ready = false;
  private loading: Promise<void> | null = null;
  private running = false;
  private playing = false;
  private askedPermission = false;
  private lastAudioAt = 0;
  private startedAt = 0;
  private stoppedAt = 0;
  private checkedAt = 0;
  private saves = Promise.resolve();
  private captureCount = 0;
  /** Changes on each close and wake, so that a window asked for before it does not open. */
  private closes = 0;
  private queue = Promise.resolve();
  private wakeEvents = new WakeEvents((error) => this.fail(error));
  private surroundings = new Surroundings();
  private reactsToSounds = false;
  private busy = false;
  private noises = 0;
  private remarkSubscribers = new Set<(signal: AbortSignal) => void>();
  readonly levels = createStore<Levels>({ level: null, usual: null, noise: null });

  private machine = new CaptureMachine(CAPTURE_CONFIG, {
    onWake: (keyword) => {
      this.closes++;
      wakeFeedback(this.snapshot.settings.chime);
      this.update({
        capturing: true,
        lastDetection: { keyword, time: new Date() },
        counts: { ...this.snapshot.counts, wakes: this.snapshot.counts.wakes + 1 },
      });
      this.persist();
      this.wakeEvents.wake();
    },
    onFollowUp: () => {
      this.update({ capturing: true });
      this.wakeEvents.wake(true);
    },
    onWindow: (followUp) => this.update({ followUp }),
    // In order, so that a `pause` capture cannot replace the longer one that follows it.
    onCapture: (capture) => {
      const wav = this.wakeEvents.capture(capture.samples, capture.sampleRate);
      this.saves = this.saves.then(() => this.saveCapture(capture, wav));
    },
    onEnd: () => {
      // The chime and the vibration of the wake can outlast a short capture.
      this.surroundings.hold();
      this.update({ capturing: false });
    },
  });

  private pipeline = new Pipeline(
    this.machine,
    recognizer,
    (error) => this.fail(error),
    (seconds) => {
      const backlog = Math.round(seconds * 10) / 10;
      this.update({ backlog, maxBacklog: Math.max(backlog, this.snapshot.maxBacklog) });
    },
    (samples, sampleRate, speech) => this.sense(samples, sampleRate, speech),
  );

  subscribe = (subscriber: () => void) => {
    this.subscribers.add(subscriber);
    return () => {
      this.subscribers.delete(subscriber);
    };
  };

  getSnapshot = () => this.snapshot;

  /** Wake and capture events. Returns the function that unsubscribes. */
  listen(subscriber: WakeListener): () => void {
    return this.wakeEvents.subscribe(subscriber);
  }

  /** Off: `noise` and `voices` of the snapshot stay as they are, and there are no remarks. */
  reactToSounds(react: boolean): void {
    this.reactsToSounds = react;
    if (!react) this.update({ voices: false });
  }

  /** The brain or the body is active, so that what is heard can be the robot itself. */
  setBusy(busy: boolean): void {
    if (busy === this.busy) return;
    this.busy = busy;
    this.surroundings.hold();
  }

  /** A touch on the screen is heard as a knock. */
  touched = () => this.surroundings.hold();

  /** A moment at which the robot may say something about a noise. Returns the unsubscribe function. */
  onRemark(subscriber: (signal: AbortSignal) => void): () => void {
    this.remarkSubscribers.add(subscriber);
    return () => {
      this.remarkSubscribers.delete(subscriber);
    };
  }

  private sense(samples: Float32Array, sampleRate: number, speech: boolean): void {
    const busy = this.busy || this.machine.capturing;
    const { noise, remark } = this.surroundings.add(samples, sampleRate, speech, busy);
    const { level, usual, voices } = this.surroundings;
    this.levels.set({
      level,
      usual,
      noise: noise ? { ...noise, time: new Date() } : this.levels.get().noise,
    });
    if (!this.reactsToSounds) return;
    this.update({ voices });
    if (noise) this.update({ noise: { id: ++this.noises, loud: noise.loud } });
    if (remark) this.remarkSubscribers.forEach((subscriber) => subscriber(remark));
  }

  /** Returns the cleanup function. */
  attach(stream: AudioStream): () => void {
    this.stream = stream;
    const appState = AppState.addEventListener('change', () => this.reconcile());
    const watchdog = setInterval(() => this.checkAudio(), CHECK_MS);
    this.loading ??= this.loadAll();
    void this.loading.then(() => this.reconcile());
    return () => {
      appState.remove();
      clearInterval(watchdog);
      this.stopStream();
      this.stream = null;
    };
  }

  /** Resolves when a sound can be played without being recorded into a capture, or on abort. */
  readyForPlayback(signal: AbortSignal): Promise<void> {
    return this.pipeline.readyForPlayback(signal);
  }

  /** Closes an open capture without handing it over, and the follow-up window. */
  discardCapture(): void {
    this.closes++;
    this.machine.discard();
  }

  /** Takes effect after the audio that is already queued. */
  openFollowUp(seconds: number): void {
    this.whileOpen(() => this.machine.openFollowUp(seconds));
  }

  resumeFollowUp(): void {
    this.whileOpen(() => this.machine.resumeFollowUp());
  }

  closeFollowUp(): void {
    this.closes++;
    this.machine.closeFollowUp();
  }

  private whileOpen(change: () => void): void {
    const closes = this.closes;
    this.pipeline.run(async () => {
      if (this.running && closes === this.closes) change();
    });
  }

  onBuffer = (buffer: AudioStreamBuffer) => {
    if (!this.running) return;
    const interleaved = new Float32Array(buffer.data);
    const samples =
      buffer.channels === 1
        ? interleaved.slice()
        : interleaved.filter((_, i) => i % buffer.channels === 0);
    // Android delivers zeros while another app, such as a phone call, has the microphone.
    if (samples.some((sample) => sample !== 0)) {
      this.lastAudioAt = Date.now();
      this.update({ status: 'listening', sampleRate: buffer.sampleRate });
    }
    this.pipeline.push(samples, buffer.sampleRate);
  };

  setWanted(wanted: boolean): void {
    // A start requested by the user may show the permission dialog again.
    if (wanted) this.askedPermission = false;
    this.update({ wanted, error: null });
    this.reconcile();
  }

  applySettings(changes: Partial<Settings>): void {
    const settings = { ...this.snapshot.settings, ...changes };
    this.update({ settings, error: null });
    this.persist();
    const spotterChanged = Object.keys(changes).some((key) => key !== 'chime');
    if (spotterChanged && this.ready) this.pipeline.run(() => initSpotter(settings));
  }

  count(key: 'missed' | 'falseWakes'): void {
    this.update({ counts: { ...this.snapshot.counts, [key]: this.snapshot.counts[key] + 1 } });
    this.persist();
  }

  resetCounts(): void {
    this.update({ counts: { wakes: 0, missed: 0, falseWakes: 0 }, maxBacklog: 0 });
    this.persist();
  }

  /** Listening pauses during playback: the capture contains the wake phrase. */
  async play(): Promise<void> {
    const capture = this.snapshot.lastCapture;
    if (!capture || this.playing) return;
    this.playing = true;
    this.reconcile();
    await this.queue;
    try {
      await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
      await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false });
      const player = createAudioPlayer(capture.uri);
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timeout);
          subscription.remove();
          resolve();
        };
        const timeout = setTimeout(done, capture.seconds * 1000 + 3000);
        const subscription = player.addListener('playbackStatusUpdate', (status) => {
          if (status.didJustFinish) done();
        });
        player.play();
      });
      player.remove();
    } catch (error) {
      this.fail(error);
    } finally {
      this.stoppedAt = Date.now();
      this.playing = false;
      this.reconcile();
    }
  }

  // Recordings of an earlier run: its last capture, and speech files left by a crash.
  private deleteRecordings(): void {
    try {
      for (const entry of new Directory(Paths.cache).list()) {
        if (entry instanceof File && isRecording(entry.name)) entry.delete();
      }
    } catch (error) {
      console.warn('Could not delete old recordings', error);
    }
  }

  private async loadAll(): Promise<void> {
    this.deleteRecordings();
    try {
      const stored = await load();
      this.update({ settings: stored.settings, counts: stored.counts });
      await loadModels();
      await initSpotter(this.snapshot.settings);
      await prepareChime();
      this.ready = true;
    } catch (error) {
      this.fail(error);
      this.update({ status: 'off' });
    }
  }

  /** Starts or stops the stream to match what is wanted. Calls are serialized. */
  private reconcile(): void {
    this.queue = this.queue.then(() => this.apply()).catch((error) => this.fail(error));
  }

  private shouldRun(): boolean {
    return (
      this.ready && this.snapshot.wanted && !this.playing && AppState.currentState !== 'background'
    );
  }

  private async apply(): Promise<void> {
    if (!this.shouldRun()) {
      this.stopStream();
      if (this.ready) this.update({ status: this.playing ? 'playing' : 'off' });
      return;
    }
    if (this.running || !this.stream) return;

    let permission = await getRecordingPermissionsAsync();
    if (!permission.granted && permission.canAskAgain && !this.askedPermission) {
      this.askedPermission = true;
      permission = await requestRecordingPermissionsAsync();
    }
    if (!permission.granted) {
      this.update({ status: 'denied' });
      return;
    }

    const settle = this.stoppedAt + SETTLE_MS - Date.now();
    if (settle > 0) await new Promise((resolve) => setTimeout(resolve, settle));
    if (!this.shouldRun() || !this.stream) return;

    if (this.snapshot.status !== 'no-audio') this.update({ status: 'starting' });
    this.startedAt = Date.now();
    // Set before `start` resolves, so that the first buffers are not dropped.
    this.running = true;
    this.lastAudioAt = 0;
    try {
      await this.stream.start();
    } catch (error) {
      // The watchdog tries again. This is the normal case during a phone call.
      this.running = false;
      this.update({ status: 'no-audio', error: String(error) });
      return;
    }
    this.startedAt = Date.now();
    this.update({ error: null });
    await RecordingFeedback?.allow();
  }

  private stopStream(): void {
    if (!this.running) return;
    this.running = false;
    this.stream?.stop();
    this.stoppedAt = Date.now();
    this.pipeline.restart();
    this.pipeline.run(async () => this.surroundings.reset());
    this.update({ backlog: 0, voices: false });
  }

  private checkAudio(): void {
    const now = Date.now();
    const previousCheck = this.checkedAt;
    this.checkedAt = now;
    if (!this.shouldRun() || this.snapshot.status === 'denied') return;
    const lastAudio = Math.max(this.lastAudioAt, this.startedAt);
    if (this.running && !audioMissing(now, previousCheck, lastAudio)) return;
    this.update({ status: 'no-audio' });
    if (now - this.startedAt < RESTART_MS) return;
    this.startedAt = now;
    this.stopStream();
    this.reconcile();
  }

  private async saveCapture(capture: Capture, wav: Uint8Array): Promise<void> {
    try {
      // A new name for each capture, so the player never reads an older file.
      const file = new File(Paths.cache, `capture-${Date.now()}-${this.captureCount++}.wav`);
      await file.write(wav);
      const previous = this.snapshot.lastCapture;
      this.update({
        lastCapture: {
          uri: file.uri,
          seconds: capture.samples.length / capture.sampleRate,
          reason: capture.reason,
        },
      });
      if (previous && !this.playing) new File(previous.uri).delete();
    } catch (error) {
      this.fail(error);
    }
  }

  private persist(): void {
    save({ settings: this.snapshot.settings, counts: this.snapshot.counts });
  }

  private fail(error: unknown): void {
    console.error(error);
    this.update({ error: error instanceof Error ? error.message : String(error) });
  }

  private update(changes: Partial<Snapshot>): void {
    const keys = Object.keys(changes) as (keyof Snapshot)[];
    if (keys.every((key) => this.snapshot[key] === changes[key])) return;
    this.snapshot = { ...this.snapshot, ...changes };
    this.subscribers.forEach((subscriber) => subscriber());
  }
}

export const listener = new Listener();
