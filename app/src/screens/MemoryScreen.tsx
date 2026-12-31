import { useEffect, useSyncExternalStore } from 'react';
import { Text } from 'react-native';

import { memory } from '../assistant/memory';
import { updateBrain, useSettings } from '../settings/store';
import { Button, styles, Toggle } from '../ui/components';

export function MemoryScreen() {
  const { brain } = useSettings();
  const { facts } = useSyncExternalStore(memory.subscribe, memory.get);
  useEffect(() => void memory.load(), []);

  return (
    <>
      <Toggle label="Memory" value={brain.memory} onChange={(on) => updateBrain({ memory: on })} />
      <Text style={styles.detail}>
        The saved facts are sent to the language model provider with each conversation, and the last
        exchanges with each new one. When this is off, nothing is saved or sent.
      </Text>
      <Text style={styles.heading}>Saved facts</Text>
      {!facts.length && <Text style={styles.detail}>None yet.</Text>}
      {facts.map((fact) => (
        <Text key={fact} style={styles.text}>
          {fact}
          {'\n'}
          <Text accessibilityRole="button" style={styles.error} onPress={() => void memory.delete(fact)}>
            Delete
          </Text>
        </Text>
      ))}
      {facts.length > 1 && <Button label="Delete all facts" onPress={() => void memory.delete()} />}
    </>
  );
}
