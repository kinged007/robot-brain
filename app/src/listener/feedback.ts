import { createAudioPlayer } from 'expo-audio';
import { File, Paths } from 'expo-file-system';
import * as Haptics from 'expo-haptics';

import RecordingFeedback from '../../modules/recording-feedback';
import { encodeWav } from '../core/audio';

let chimePlayer: ReturnType<typeof createAudioPlayer> | null = null;

export async function prepareChime(): Promise<void> {
  if (RecordingFeedback) return;
  const tone = Float32Array.from(
    { length: 2400 },
    (_, i) => 0.4 * Math.sin((2 * Math.PI * 880 * i) / 16000) * (1 - i / 2400),
  );
  const file = new File(Paths.cache, 'chime.wav');
  await file.write(encodeWav(tone, 16000));
  chimePlayer = createAudioPlayer(file.uri);
}

export function wakeFeedback(chime: boolean): void {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
  if (!chime) return;
  if (RecordingFeedback) RecordingFeedback.chime();
  else if (chimePlayer) {
    const player = chimePlayer;
    void player.seekTo(0).then(() => player.play());
  }
}
