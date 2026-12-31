import * as Brightness from 'expo-brightness';
import { useKeepAwake } from 'expo-keep-awake';
import { useEffect } from 'react';
import { AppState, Platform, Pressable, StyleSheet, Text } from 'react-native';

import { assistant, useAssistantView } from '../assistant/assistant';
import { CameraHost, useTakingPhoto } from '../device/camera';
import type { Snapshot } from '../listener/listener';
import { useSettings } from '../settings/store';
import { useBack } from '../ui/components';
import { Eyes } from '../ui/Eyes';
import { face } from '../ui/face';

function useDimmedScreen(brightness: number) {
  useEffect(() => {
    let previous: number | null = null;
    let queue = Promise.resolve();
    const run = (task: () => Promise<void>) => {
      queue = queue.then(task).catch((error) => console.warn('Brightness', error));
    };
    const dim = () =>
      run(async () => {
        previous ??= await Brightness.getBrightnessAsync();
        await Brightness.setBrightnessAsync(brightness);
      });
    const restore = () =>
      run(async () => {
        if (previous === null) return;
        // Android: drop the app's override. iOS has no override, so write the old value back.
        if (Platform.OS === 'android') await Brightness.restoreSystemBrightnessAsync();
        else await Brightness.setBrightnessAsync(previous);
        previous = null;
      });

    dim();
    const subscription = AppState.addEventListener('change', (state) =>
      state === 'active' ? dim() : restore(),
    );
    return () => {
      subscription.remove();
      restore();
    };
  }, [brightness]);
}

const MESSAGES: Partial<Record<Snapshot['status'], string>> = {
  loading: 'loading',
  off: 'not listening',
  starting: 'starting microphone',
  'no-audio': 'no audio from the microphone',
  denied: 'microphone permission denied',
  playing: 'playing',
};

export function BotScreen({ snapshot, onExit }: { snapshot: Snapshot; onExit: () => void }) {
  const view = useAssistantView();
  const { device } = useSettings();
  const takingPhoto = useTakingPhoto();
  useKeepAwake();
  useDimmedScreen(device.brightness);
  useBack(onExit);

  const healthy = snapshot.status === 'listening' && !snapshot.error;
  const problem = view.error ?? (healthy ? null : (snapshot.error ?? MESSAGES[snapshot.status]));

  return (
    <Pressable style={styles.screen} onPress={assistant.cancel} onLongPress={onExit}>
      <Eyes
        face={face({
          healthy,
          capturing: snapshot.capturing,
          followUp: snapshot.followUp,
          takingPhoto,
          state: view.state,
          expression: view.expression,
        })}
      />
      <Text style={styles.action}>{view.action}</Text>
      <Text style={styles.message}>{problem}</Text>
      {device.captions && (
        <>
          <Text style={styles.transcript} numberOfLines={2}>
            {view.transcript}
          </Text>
          {/* The end of a long reply is the part being spoken. */}
          <Text style={styles.reply} numberOfLines={4} ellipsizeMode="head">
            {view.reply}
          </Text>
        </>
      )}
      <Text style={styles.hint}>tap to stop, hold to leave</Text>
      <CameraHost facing={device.camera} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#050507',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  action: { color: '#3ad5d5', marginTop: 24, minHeight: 20, textAlign: 'center' },
  message: { color: '#d5533a', marginTop: 8, minHeight: 20, textAlign: 'center' },
  transcript: { color: '#70707c', marginTop: 8, minHeight: 36, textAlign: 'center' },
  reply: { color: '#c8c8d0', marginTop: 8, minHeight: 76, textAlign: 'center' },
  hint: { position: 'absolute', bottom: 24, color: '#2a2a30' },
});
