import * as Brightness from 'expo-brightness';
import { useKeepAwake } from 'expo-keep-awake';
import { useEffect, useState } from 'react';
import { Animated, AppState, BackHandler, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import type { Snapshot } from '../listener/listener';

const DIM = 0.2;

function useDimmedScreen() {
  useEffect(() => {
    let previous: number | null = null;
    let queue = Promise.resolve();
    const run = (task: () => Promise<void>) => {
      queue = queue.then(task).catch((error) => console.warn('Brightness', error));
    };
    const dim = () =>
      run(async () => {
        previous ??= await Brightness.getBrightnessAsync();
        await Brightness.setBrightnessAsync(DIM);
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
  }, []);
}

/** Slow random movement, so the eyes do not stay on the same pixels. */
function useDrift() {
  const [position] = useState(() => new Animated.ValueXY());
  useEffect(() => {
    const move = () =>
      Animated.timing(position, {
        toValue: { x: (Math.random() - 0.5) * 40, y: (Math.random() - 0.5) * 60 },
        duration: 6000,
        useNativeDriver: true,
      }).start();
    move();
    const timer = setInterval(move, 8000);
    return () => clearInterval(timer);
  }, [position]);
  return position;
}

function useBlink() {
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const schedule = (isClosed: boolean) => {
      timer = setTimeout(
        () => {
          setClosed(!isClosed);
          schedule(!isClosed);
        },
        isClosed ? 140 : 2500 + Math.random() * 4000,
      );
    };
    schedule(false);
    return () => clearTimeout(timer);
  }, []);
  return closed;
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
  useKeepAwake();
  useDimmedScreen();
  const drift = useDrift();
  const blinking = useBlink();

  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      onExit();
      return true;
    });
    return () => back.remove();
  }, [onExit]);

  const healthy = snapshot.status === 'listening' && !snapshot.error;
  // Applied without a transition, so the eyes change in the frame of the detection.
  const eye = !healthy ? styles.error : snapshot.capturing ? styles.listening : styles.idle;

  return (
    <Pressable style={styles.screen} onLongPress={onExit}>
      <Animated.View style={[styles.eyes, { transform: drift.getTranslateTransform() }]}>
        {[0, 1].map((i) => (
          <View key={i} style={[eye, healthy && !snapshot.capturing && blinking && styles.blink]} />
        ))}
      </Animated.View>
      <Text style={styles.message}>
        {healthy ? '' : (snapshot.error ?? MESSAGES[snapshot.status])}
      </Text>
      <Text style={styles.hint}>hold to leave</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#050507', alignItems: 'center', justifyContent: 'center' },
  eyes: { flexDirection: 'row', gap: 48, height: 180, alignItems: 'center' },
  idle: { width: 90, height: 110, borderRadius: 45, backgroundColor: '#3a7bd5' },
  listening: { width: 130, height: 170, borderRadius: 65, backgroundColor: '#4dffb0' },
  error: { width: 100, height: 18, borderRadius: 9, backgroundColor: '#d5533a' },
  blink: { height: 8 },
  message: { color: '#d5533a', marginTop: 32, minHeight: 20, textAlign: 'center' },
  hint: { position: 'absolute', bottom: 24, color: '#2a2a30' },
});
