import { createAudioPlayer } from 'expo-audio';
import { File, Paths } from 'expo-file-system';
import * as Speech from 'expo-speech';

import type { AudioOut } from '../brain/types';

const EXTENSIONS: Record<string, string> = {
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/wave': 'wav',
  'audio/ogg': 'ogg',
  'audio/opus': 'opus',
  'audio/aac': 'aac',
  'audio/mp4': 'm4a',
  'audio/flac': 'flac',
};
// Playback that does not advance for this long has failed, for example without audio focus.
const STALL_MS = 8000;

let files = 0;

/** Runs `start` until it calls `done`, or until `signal` aborts. */
function until(
  signal: AbortSignal,
  start: (done: (error?: Error) => void) => () => void,
): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve, reject) => {
    let settled = false;
    let cleanup: (() => void) | null = null;
    const done = (error?: Error) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', abort);
      cleanup?.();
      if (error) reject(error);
      else resolve();
    };
    const abort = () => done();
    signal.addEventListener('abort', abort);
    try {
      cleanup = start(done);
      if (settled) cleanup();
    } catch (error) {
      done(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

export function createAudioOut(): AudioOut {
  // Android starts the speech engine on the first call, and `stop` cannot cancel speech queued
  // before it has started.
  Speech.getAvailableVoicesAsync().catch(() => {});

  return {
    async play(audio, mediaType, signal) {
      if (signal.aborted) return;
      const type = mediaType.split(';')[0].trim().toLowerCase();
      const file = new File(
        Paths.cache,
        `speech-${Date.now()}-${files++}.${EXTENSIONS[type] ?? 'mp3'}`,
      );
      try {
        await file.write(audio);
        await until(signal, (done) => {
          // Kept active, because iOS would otherwise deactivate the session under the microphone.
          const player = createAudioPlayer(file.uri, { keepAudioSessionActive: true });
          const stalled = () => done(new Error('The speech audio could not be played'));
          let timer = setTimeout(stalled, STALL_MS);
          let position = 0;
          const subscription = player.addListener('playbackStatusUpdate', (status) => {
            if (status.didJustFinish) done();
            else if (status.error) stalled();
            else if (status.currentTime > position) {
              position = status.currentTime;
              clearTimeout(timer);
              timer = setTimeout(stalled, STALL_MS);
            }
          });
          player.play();
          return () => {
            clearTimeout(timer);
            subscription.remove();
            player.pause();
            player.remove();
          };
        });
      } finally {
        if (file.exists) file.delete();
      }
    },

    async speak(text, voice, signal) {
      const limit = Math.min(Speech.maxSpeechInputLength, 4000);
      for (let start = 0; start < text.length && !signal.aborted; start += limit) {
        const part = text.slice(start, start + limit);
        await until(signal, (done) => {
          const timer = setTimeout(
            () => done(new Error('The device voice did not finish')),
            15000 + part.length * 200,
          );
          let ended = false;
          const end = (error?: Error) => {
            ended = true;
            done(error);
          };
          Speech.speak(part, {
            voice,
            onDone: () => end(),
            onStopped: () => end(),
            onError: () => end(new Error('The device voice failed')),
          });
          return () => {
            clearTimeout(timer);
            if (!ended) void Speech.stop();
          };
        });
      }
    },
  };
}
