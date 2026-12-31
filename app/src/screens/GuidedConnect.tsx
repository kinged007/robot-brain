import { useEffect, useRef, useState } from 'react';
import { Text } from 'react-native';

import { connectFromKeyPage, connectPasted, signInToOpenRouter } from '../settings/connect';
import type { Preset } from '../settings/presets';
import { Button, styles } from '../ui/components';

export function GuidedConnect({
  preset,
  onDone,
  onManual,
}: {
  preset: Preset;
  onDone: () => void;
  onManual: () => void;
}) {
  const { guide } = preset;
  const [status, setStatus] = useState('');
  const [canPaste, setCanPaste] = useState(false);
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);

  const run = async (waiting: string, failed: string, task: (signal: AbortSignal) => Promise<boolean>) => {
    current.current?.abort();
    const { signal } = (current.current = new AbortController());
    setStatus(waiting);
    try {
      const connected = await task(signal);
      if (signal.aborted) return;
      if (connected) return onDone();
      setStatus(failed);
    } catch (error) {
      if (!signal.aborted) setStatus(error instanceof Error ? error.message : String(error));
    }
    if (guide?.kind === 'key') setCanPaste(true);
  };

  return (
    <>
      <Text style={styles.heading}>Connect {preset.name}</Text>
      {preset.info && <Text style={styles.detail}>{preset.info}</Text>}
      {guide?.kind === 'key' && (
        <>
          {guide.steps.map((step, i) => (
            <Text key={step} style={styles.text}>
              {i + 1}. {step}
            </Text>
          ))}
          <Button
            label="Open the key page"
            onPress={() =>
              void run('Waiting for the copied key', 'No key was found. Copy the key, then press Paste key.', (signal) =>
                connectFromKeyPage(preset, guide, signal),
              )
            }
          />
          {canPaste && (
            <Button
              label="Paste key"
              onPress={() =>
                void run('Testing', 'The clipboard is empty.', (signal) => connectPasted(preset, signal))
              }
            />
          )}
        </>
      )}
      {guide?.kind === 'openrouter' && (
        <Button
          label="Sign in with OpenRouter"
          onPress={() =>
            void run('Waiting for OpenRouter', 'Sign-in was not completed. Try again.', (signal) =>
              signInToOpenRouter(preset, signal),
            )
          }
        />
      )}
      {status !== '' && <Text style={styles.text}>{status}</Text>}
      <Button label="Enter manually" onPress={onManual} />
    </>
  );
}
