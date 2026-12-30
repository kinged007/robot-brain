import { Linking, Platform, Pressable, ScrollView, StatusBar, StyleSheet, Switch, Text, View } from 'react-native';

import { PHRASES, Settings } from '../defaults';
import { listener, Snapshot } from '../listener/listener';

function Button({ label, onPress, active }: { label: string; onPress: () => void; active?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.button, active && styles.active, pressed && styles.pressed]}>
      <Text style={styles.text}>{label}</Text>
    </Pressable>
  );
}

function Stepper({
  name,
  setting,
  step,
  min,
  max,
  value,
}: {
  name: string;
  setting: 'threshold' | 'score' | 'trailingBlanks';
  step: number;
  min: number;
  max: number;
  value: number;
}) {
  const change = (delta: number) => {
    const next = Math.round(Math.min(max, Math.max(min, value + delta)) * 100) / 100;
    const changes: Partial<Settings> = { [setting]: next };
    if (next !== value) listener.applySettings(changes);
  };
  return (
    <View style={styles.row}>
      <Text style={[styles.text, styles.grow]}>
        {name}: {value}
      </Text>
      <Button label="-" onPress={() => change(-step)} />
      <Button label="+" onPress={() => change(step)} />
    </View>
  );
}

export function LabScreen({ snapshot, onBotMode }: { snapshot: Snapshot; onBotMode: () => void }) {
  const { settings, counts, lastCapture, lastDetection } = snapshot;
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Button label="Bot mode" onPress={onBotMode} />

      <Text style={styles.status}>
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

      <View style={styles.row}>
        <Button label="I said it and it missed" onPress={() => listener.count('missed')} />
        <Button label="False wake" onPress={() => listener.count('falseWakes')} />
      </View>
      <Text style={styles.text}>
        Wakes {counts.wakes}, missed {counts.missed}, false {counts.falseWakes}
      </Text>
      <Button label="Reset counts" onPress={() => listener.resetCounts()} />

      <View style={styles.row}>
        {PHRASES.map((phrase) => (
          <Button
            key={phrase.label}
            label={phrase.label}
            active={settings.phrase === phrase.label}
            onPress={() => listener.applySettings({ phrase: phrase.label })}
          />
        ))}
      </View>
      <Stepper name="Threshold" setting="threshold" value={settings.threshold} step={0.05} min={0.05} max={0.9} />
      <Stepper name="Score" setting="score" value={settings.score} step={0.25} min={0.25} max={5} />
      <Stepper name="Trailing blanks" setting="trailingBlanks" value={settings.trailingBlanks} step={1} min={0} max={8} />
      <View style={styles.row}>
        <Text style={[styles.text, styles.grow]}>Chime (the microphone records it)</Text>
        <Switch value={settings.chime} onValueChange={(chime) => listener.applySettings({ chime })} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#14141a' },
  content: {
    padding: 16,
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight ?? 0) + 16 : 64,
    paddingBottom: 48,
    gap: 12,
  },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  grow: { flex: 1 },
  button: { backgroundColor: '#2c2c38', borderRadius: 8, paddingVertical: 12, paddingHorizontal: 16 },
  active: { backgroundColor: '#3a7bd5' },
  pressed: { opacity: 0.6 },
  text: { color: '#f2f2f5', textAlign: 'center' },
  status: { color: '#f2f2f5', fontSize: 32, textAlign: 'center' },
  detail: { color: '#a0a0ac' },
  error: { color: '#ff7a5c' },
});
