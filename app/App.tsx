import { useAudioStream } from 'expo-audio';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { REQUESTED_SAMPLE_RATE } from './src/defaults';
import { listener } from './src/listener/listener';
import { BotScreen } from './src/screens/BotScreen';
import { LabScreen } from './src/screens/LabScreen';

export default function App() {
  const [bot, setBot] = useState(false);
  const snapshot = useSyncExternalStore(listener.subscribe, listener.getSnapshot);
  const { stream } = useAudioStream({
    sampleRate: REQUESTED_SAMPLE_RATE,
    channels: 1,
    encoding: 'float32',
    onBuffer: listener.onBuffer,
  });
  useEffect(() => listener.attach(stream), [stream]);

  return (
    <>
      <StatusBar style="light" hidden={bot} />
      {bot ? (
        <BotScreen snapshot={snapshot} onExit={() => setBot(false)} />
      ) : (
        <LabScreen snapshot={snapshot} onBotMode={() => setBot(true)} />
      )}
    </>
  );
}
