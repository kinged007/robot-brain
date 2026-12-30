import { useCallback, useState } from 'react';
import { Text } from 'react-native';

import { updateDevice, useSettings } from '../settings/store';
import { Button, Page, styles, useBack } from '../ui/components';
import { ModelChoices } from './ModelChoices';
import { ProviderForm } from './ProviderForm';

export function SetupScreen({ onDone }: { onDone: (next: 'bot' | 'lab') => void }) {
  const { providers, llm } = useSettings().brain;
  const [adding, setAdding] = useState(providers.length === 0);

  const finish = useCallback(
    (next: 'bot' | 'lab') => {
      updateDevice({ setupDone: true });
      onDone(next);
    },
    [onDone],
  );
  useBack(useCallback(() => finish('lab'), [finish]));

  if (adding) {
    return (
      <Page key="provider" title="Setup: add a provider">
        <Text style={styles.detail}>
          Pick a preset, enter the key, test the connection and save.
        </Text>
        <ProviderForm onDone={() => setAdding(false)} />
        {providers.length > 0 && <Button label="Cancel" onPress={() => setAdding(false)} />}
        <Button label="Skip setup" onPress={() => finish('lab')} />
      </Page>
    );
  }

  return (
    <Page key="models" title="Setup: choose models">
      <Text style={styles.detail}>
        The language model is required. Voice commands also need speech to text.
      </Text>
      <Button label="Add another provider" onPress={() => setAdding(true)} />
      <ModelChoices />
      {!llm && <Text style={styles.error}>No language model is chosen yet.</Text>}
      <Button label="Go to Bot mode" onPress={() => finish('bot')} />
      <Button label="Skip setup" onPress={() => finish('lab')} />
    </Page>
  );
}
