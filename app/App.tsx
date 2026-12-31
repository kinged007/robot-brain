import { useAudioStream } from 'expo-audio';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { assistant } from './src/assistant/assistant';
import { REQUESTED_SAMPLE_RATE } from './src/defaults';
import { isAskingForCamera } from './src/device/camera';
import { listener } from './src/listener/listener';
import { BotScreen } from './src/screens/BotScreen';
import { ChatScreen } from './src/screens/ChatScreen';
import { LabScreen } from './src/screens/LabScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { SetupScreen } from './src/screens/SetupScreen';
import { loadSettings, useSettings } from './src/settings/store';

type Screen = 'lab' | 'bot' | 'chat' | 'settings' | 'setup';

export default function App() {
  const [chosen, setScreen] = useState<Screen | null>(null);
  const { brain, device, loaded } = useSettings();
  const snapshot = useSyncExternalStore(listener.subscribe, listener.getSnapshot);
  const screen = chosen ?? (loaded && !device.setupDone ? 'setup' : 'lab');
  const toLab = useCallback(() => setScreen('lab'), []);
  const { stream } = useAudioStream({
    sampleRate: REQUESTED_SAMPLE_RATE,
    channels: 1,
    encoding: 'float32',
    onBuffer: listener.onBuffer,
  });
  useEffect(() => listener.attach(stream), [stream]);

  useEffect(() => {
    loadSettings().catch(() => console.warn('Could not load the settings'));
  }, []);

  const { phrase } = snapshot.settings;
  useEffect(() => {
    if (loaded) assistant.configure(brain, phrase, device.followUpSeconds);
  }, [brain, phrase, device.followUpSeconds, loaded]);

  const reactsToSounds = loaded && device.sounds !== 'off';
  useEffect(() => listener.reactToSounds(reactsToSounds), [reactsToSounds]);
  const remarks = screen === 'bot' && loaded && device.sounds === 'voice';
  useEffect(() => {
    if (remarks) return listener.onRemark(assistant.remark);
  }, [remarks]);

  // Lab tests the wake word only, so it does not send anything to the brain.
  const talking = screen === 'bot' || screen === 'chat';
  useEffect(() => {
    if (!talking) return;
    const unsubscribe = listener.listen({ onWake: assistant.wake, onCapture: assistant.capture });
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'background' && !isAskingForCamera()) assistant.cancel();
    });
    return () => {
      unsubscribe();
      appState.remove();
      assistant.cancel();
    };
  }, [talking]);

  return (
    <SafeAreaProvider onTouchStart={listener.touched}>
      <StatusBar style="light" hidden={screen === 'bot'} />
      {screen === 'bot' && <BotScreen snapshot={snapshot} onExit={toLab} />}
      {screen === 'chat' && <ChatScreen followUp={snapshot.followUp} onExit={toLab} />}
      {screen === 'settings' && <SettingsScreen wake={snapshot.settings} onExit={toLab} />}
      {screen === 'setup' && <SetupScreen onDone={setScreen} />}
      {screen === 'lab' && <LabScreen snapshot={snapshot} onOpen={setScreen} />}
    </SafeAreaProvider>
  );
}
