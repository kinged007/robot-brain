import * as Brightness from 'expo-brightness';
import { useKeepAwake } from 'expo-keep-awake';
import { NavigationBar } from 'expo-navigation-bar';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  Animated,
  AppState,
  Easing,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { assistant, useAssistantView } from '../assistant/assistant';
import { CameraHost, useTakingPhoto } from '../device/camera';
import type { Snapshot } from '../listener/listener';
import { useSettings } from '../settings/store';
import { useBack } from '../ui/components';
import { BACKGROUND, Border, Eyes } from '../ui/Eyes';
import { DRIFT, driftTarget } from '../ui/eyes/pose';
import { listeningColor, softColor } from '../ui/eyes/shapes';
import { createStage } from '../ui/eyes/stage';

// Just above off, so that a sleeping screen can still be seen in a dark room.
const ASLEEP_BRIGHTNESS = 0.01;

function createDimmer() {
  let previous: number | null = null;
  let queue = Promise.resolve();
  const run = (task: () => Promise<void>) => {
    queue = queue.then(task).catch((error) => console.warn('Brightness', error));
  };
  return {
    dim: (brightness: number) =>
      run(async () => {
        previous ??= await Brightness.getBrightnessAsync();
        await Brightness.setBrightnessAsync(brightness);
      }),
    restore: () =>
      run(async () => {
        if (previous === null) return;
        // Android: drop the app's override. iOS has no override, so write the old value back.
        if (Platform.OS === 'android') await Brightness.restoreSystemBrightnessAsync();
        else await Brightness.setBrightnessAsync(previous);
        previous = null;
      }),
  };
}

function useDimmedScreen(brightness: number) {
  const [dimmer] = useState(createDimmer);

  useEffect(() => {
    dimmer.dim(brightness);
    const subscription = AppState.addEventListener('change', (state) =>
      state === 'active' ? dimmer.dim(brightness) : dimmer.restore(),
    );
    return () => subscription.remove();
  }, [brightness, dimmer]);

  useEffect(() => () => dimmer.restore(), [dimmer]);
}

function useHiddenSystemBars() {
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    NavigationBar.setHidden(true);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      // The library skips a value it has already set, so it is changed first.
      NavigationBar.setHidden(false);
      NavigationBar.setHidden(true);
      StatusBar.setHidden(true);
    });
    return () => {
      subscription.remove();
      NavigationBar.setHidden(false);
    };
  }, []);
}

const HINT_MS = 6000;

/** Visible for a while, and again for the same time after each change of `taps`. */
function useFadingHint(taps: number) {
  const [opacity] = useState(() => new Animated.Value(1));
  useEffect(() => {
    opacity.setValue(1);
    const fade = Animated.timing(opacity, {
      toValue: 0,
      delay: HINT_MS,
      duration: 800,
      useNativeDriver: true,
    });
    fade.start();
    return () => fade.stop();
  }, [taps, opacity]);
  return opacity;
}

/** The transform that the face and its texts wander with. */
function useDrift() {
  const [position] = useState(() => new Animated.ValueXY());
  const { width, height } = useWindowDimensions();
  useEffect(() => {
    const move = () =>
      Animated.timing(position, {
        toValue: driftTarget(Math.random),
        duration: DRIFT.ms,
        easing: Easing.linear,
        useNativeDriver: true,
      }).start();
    move();
    const timer = setInterval(move, DRIFT.ms);
    return () => clearInterval(timer);
  }, [position]);
  const range = DRIFT.limit * Math.min(width, height);
  const along = (value: Animated.Value) =>
    value.interpolate({
      inputRange: [-DRIFT.limit, DRIFT.limit],
      outputRange: [-range, range],
    });
  return [{ translateX: along(position.x) }, { translateY: along(position.y) }];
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
  useBack(onExit);
  useHiddenSystemBars();
  const [taps, setTaps] = useState(0);
  const hintOpacity = useFadingHint(taps);
  const insets = useSafeAreaInsets();
  const drift = useDrift();
  const { width, height } = useWindowDimensions();
  const compact = height < 500;
  const aspect = width / height;

  const healthy = snapshot.status === 'listening' && !snapshot.error;
  const problem = view.error ?? (healthy ? null : (snapshot.error ?? MESSAGES[snapshot.status]));

  const [stage] = useState(() => createStage(Date.now, Math.random));
  // Only what changes the screen around the eyes, so that they can move without a render.
  const border = useSyncExternalStore(stage.subscribe, () => stage.get().border);
  const dim = useSyncExternalStore(stage.subscribe, () => Boolean(stage.get().dim));
  const settled = useSyncExternalStore(stage.subscribe, () => stage.get().settled);
  const { capturing, followUp, noise, voices } = snapshot;
  const { state, expression, rings } = view;
  const messageId = view.messages.at(-1)?.id ?? 0;
  const sleepAfterMs = device.sleepAfterMinutes * 60000;
  useLayoutEffect(() => () => stage.stop(), [stage]);
  // Time in the background does not count towards sleep.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') stage.touch();
    });
    return () => subscription.remove();
  }, [stage]);
  // Before the screen is drawn, so that listening shows in the same frame as the wake.
  useLayoutEffect(() => {
    stage.update({
      healthy,
      capturing,
      followUp,
      takingPhoto,
      state,
      expression,
      messageId,
      rings,
      noise,
      voices,
      sleepAfterMs,
      aspect,
    });
  }, [
    stage,
    healthy,
    capturing,
    followUp,
    takingPhoto,
    state,
    expression,
    messageId,
    rings,
    noise,
    voices,
    sleepAfterMs,
    aspect,
  ]);
  useDimmedScreen(dim ? ASLEEP_BRIGHTNESS : device.brightness);
  const wokeByTouch = useRef(false);

  const listening = listeningColor(device.eyeColor);
  const captions = device.captions && !settled && Boolean(view.transcript || view.reply);

  return (
    <Pressable
      style={[
        styles.screen,
        {
          paddingTop: insets.top,
          paddingBottom: insets.bottom,
          paddingLeft: insets.left,
          paddingRight: insets.right,
        },
      ]}
      onPressIn={() => {
        wokeByTouch.current = stage.touch();
        setTaps((count) => count + 1);
      }}
      onPress={() => {
        if (!wokeByTouch.current) assistant.cancel();
      }}
      onLongPress={onExit}>
      <Animated.View style={[styles.eyes, { transform: drift }]}>
        <Eyes stage={stage} color={border === 'strong' ? listening : softColor(device.eyeColor)} />
      </Animated.View>
      {(view.action || problem || captions) && (
        <Animated.View style={[styles.footer, { transform: drift }]}>
          <Text style={styles.action} numberOfLines={1}>
            {view.action}
          </Text>
          <Text style={styles.message} numberOfLines={2}>
            {problem}
          </Text>
          {captions && (
            <>
              <Text
                style={[styles.transcript, compact && styles.oneLine]}
                numberOfLines={compact ? 1 : 2}>
                {view.transcript}
              </Text>
              {/* The end of a long reply is the part being spoken. */}
              <Text
                style={[styles.reply, compact && styles.twoLines]}
                numberOfLines={compact ? 2 : 4}
                ellipsizeMode="head">
                {view.reply}
              </Text>
            </>
          )}
        </Animated.View>
      )}
      <Animated.Text
        style={[styles.hint, { bottom: insets.bottom + 24, opacity: hintOpacity, transform: drift }]}>
        tap to stop, hold to leave
      </Animated.Text>
      <Border kind={border} color={listening} />
      <CameraHost facing={device.camera} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: BACKGROUND },
  eyes: { flex: 1 },
  footer: { paddingHorizontal: 24, paddingBottom: 48, alignItems: 'center' },
  action: { color: '#3ad5d5', minHeight: 20, textAlign: 'center' },
  message: { color: '#d5533a', marginTop: 8, minHeight: 20, textAlign: 'center' },
  transcript: { color: '#70707c', marginTop: 8, minHeight: 36, textAlign: 'center' },
  reply: { color: '#c8c8d0', marginTop: 8, minHeight: 76, textAlign: 'center' },
  oneLine: { minHeight: 18 },
  twoLines: { minHeight: 36 },
  hint: { position: 'absolute', alignSelf: 'center', color: '#4a4a55' },
});
