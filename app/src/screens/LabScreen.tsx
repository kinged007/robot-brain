import { useSyncExternalStore } from 'react';
import { Linking, ScrollView, StyleSheet, Text } from 'react-native';

import { listener, Snapshot } from '../listener/listener';
import { Button, Row, Screen, styles } from '../ui/components';
import { WakeSettings } from './WakeSettings';

export function LabScreen({
  snapshot,
  onOpen,
}: {
  snapshot: Snapshot;
  onOpen: (screen: 'bot' | 'chat' | 'settings') => void;
}) {
  const { settings, counts, lastCapture, lastDetection } = snapshot;
  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.content}>
        <Row>
          <Button label="Bot mode" onPress={() => onOpen('bot')} />
          <Button label="Chat" onPress={() => onOpen('chat')} />
          <Button label="Settings" onPress={() => onOpen('settings')} />
        </Row>

        <Text style={local.status}>
          {snapshot.capturing && snapshot.status === 'listening' ? 'capturing' : snapshot.status}
        </Text>
        {snapshot.error && <Text style={styles.error}>{snapshot.error}</Text>}
        {snapshot.status === 'denied' && (
          <Button label="Open system settings" onPress={() => void Linking.openSettings()} />
        )}
        <Button
          label={snapshot.wanted ? 'Stop' : 'Start'}
          onPress={() => listener.setWanted(!snapshot.wanted)}
        />
        <Text style={styles.detail}>
          {snapshot.sampleRate ? `${snapshot.sampleRate} Hz` : 'no audio yet'}, backlog{' '}
          {snapshot.backlog.toFixed(1)} s (max {snapshot.maxBacklog.toFixed(1)} s)
        </Text>
        <Text style={styles.detail}>
          Last detection:{' '}
          {lastDetection
            ? `${lastDetection.keyword} at ${lastDetection.time.toLocaleTimeString()}`
            : 'none'}
        </Text>

        {lastCapture && (
          <Button
            label={`Play last capture (${lastCapture.seconds.toFixed(1)} s, ${
              lastCapture.reason === 'pause' ? 'at a pause' : `ended: ${lastCapture.reason}`
            })`}
            onPress={() => void listener.play()}
          />
        )}

        <SoundLevels />

        <Row>
          <Button label="I said it and it missed" onPress={() => listener.count('missed')} />
          <Button label="False wake" onPress={() => listener.count('falseWakes')} />
        </Row>
        <Text style={styles.text}>
          Wakes {counts.wakes}, missed {counts.missed}, false {counts.falseWakes}
        </Text>
        <Button label="Reset counts" onPress={() => listener.resetCounts()} />

        <WakeSettings settings={settings} />
      </ScrollView>
    </Screen>
  );
}

const dB = (value: number | null) => (value === null ? '-' : `${Math.round(value)} dB`);

function SoundLevels() {
  const { level, usual, noise } = useSyncExternalStore(
    listener.levels.subscribe,
    listener.levels.get,
  );
  return (
    <>
      <Text style={styles.detail}>
        Sound level {dB(level)}, usual {dB(usual)}
      </Text>
      <Text style={styles.detail}>
        Last noise:{' '}
        {noise
          ? `${noise.loud ? 'loud' : 'noticeable'}, ${dB(noise.level)}, ${dB(noise.rise)} above usual, at ${noise.time.toLocaleTimeString()}`
          : 'none'}
      </Text>
    </>
  );
}

const local = StyleSheet.create({
  status: { color: '#f2f2f5', fontSize: 32, textAlign: 'center' },
});
