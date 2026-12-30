import { Text, View } from 'react-native';

import { PHRASES, Settings } from '../defaults';
import { listener } from '../listener/listener';
import { Button, Chips, styles, Toggle } from '../ui/components';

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

export function WakeSettings({ settings }: { settings: Settings }) {
  return (
    <>
      <Chips
        options={PHRASES.map(({ label }) => ({ value: label, label }))}
        value={settings.phrase}
        onSelect={(phrase) => listener.applySettings({ phrase })}
      />
      <Stepper name="Threshold" setting="threshold" value={settings.threshold} step={0.05} min={0.05} max={0.9} />
      <Stepper name="Score" setting="score" value={settings.score} step={0.25} min={0.25} max={5} />
      <Stepper name="Trailing blanks" setting="trailingBlanks" value={settings.trailingBlanks} step={1} min={0} max={8} />
      <Toggle
        label="Chime (the microphone records it)"
        value={settings.chime}
        onChange={(chime) => listener.applySettings({ chime })}
      />
    </>
  );
}
