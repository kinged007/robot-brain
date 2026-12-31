import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';

import type { HttpTool, Provider } from '../brain/types';
import type { Settings } from '../defaults';
import {
  BUILT_IN_TOOLS,
  EYE_COLORS,
  FOLLOW_UP_SECONDS,
  SLEEP_AFTER_MINUTES,
} from '../settings/model';
import { updateBrain, updateDevice, useSettings } from '../settings/store';
import { Button, Chips, Field, Page, Row, styles, Toggle, useBack } from '../ui/components';
import { MemoryScreen } from './MemoryScreen';
import { ModelChoices } from './ModelChoices';
import { ProviderForm } from './ProviderForm';
import { ToolForm } from './ToolForm';
import { WakeSettings } from './WakeSettings';

const BRIGHTNESS = [0.05, 0.2, 0.5, 1];

type Editing = { kind: 'provider'; provider?: Provider } | { kind: 'tool'; tool?: HttpTool } | { kind: 'memory' } | null;

export function SettingsScreen({ wake, onExit }: { wake: Settings; onExit: () => void }) {
  const { brain, device, loaded } = useSettings();
  const [editing, setEditing] = useState<Editing>(null);
  const close = useCallback(() => setEditing(null), []);
  useBack(editing ? close : onExit);

  if (!loaded) return <Page title="Settings">{null}</Page>;

  if (editing?.kind === 'memory') {
    return (
      <Page key="memory" title="Memory">
        <Button label="Back" onPress={close} />
        <MemoryScreen />
      </Page>
    );
  }

  if (editing) {
    return (
      <Page key="edit" title={editing.kind === 'provider' ? 'Provider' : 'HTTP tool'}>
        {editing.kind === 'provider' ? (
          <ProviderForm provider={editing.provider} onDone={close} />
        ) : (
          <ToolForm tool={editing.tool} onDone={close} />
        )}
        <Button label="Cancel" onPress={close} />
      </Page>
    );
  }

  return (
    <Page key="main" title="Settings">
      <Button label="Back" onPress={onExit} />

      <Text style={styles.heading}>Providers</Text>
      <Row>
        {brain.providers.map((provider) => (
          <Button
            key={provider.id}
            label={provider.name}
            onPress={() => setEditing({ kind: 'provider', provider })}
          />
        ))}
        <Button label="Add provider" onPress={() => setEditing({ kind: 'provider' })} />
      </Row>

      <ModelChoices />

      <Button label="Memory" onPress={() => setEditing({ kind: 'memory' })} />

      <Text style={styles.heading}>Personality</Text>
      <Field
        label="Instructions for the model"
        value={brain.personality}
        onChangeText={(personality) => updateBrain({ personality })}
        autoCapitalize="sentences"
        multiline
      />
      <Toggle
        label="Ignore recordings without the wake phrase"
        value={brain.discardWithoutPhrase}
        onChange={(discardWithoutPhrase) => updateBrain({ discardWithoutPhrase })}
      />

      <Text style={styles.heading}>Built-in tools</Text>
      {BUILT_IN_TOOLS.map((tool) => (
        <Toggle
          key={tool}
          label={tool}
          value={brain.enabledTools.includes(tool)}
          onChange={(enabled) =>
            updateBrain({
              enabledTools: BUILT_IN_TOOLS.filter((other) =>
                other === tool ? enabled : brain.enabledTools.includes(other),
              ),
            })
          }
        />
      ))}

      <Text style={styles.heading}>HTTP tools</Text>
      <Row>
        {brain.httpTools.map((tool) => (
          <Button key={tool.id} label={tool.name} onPress={() => setEditing({ kind: 'tool', tool })} />
        ))}
        <Button label="Add tool" onPress={() => setEditing({ kind: 'tool' })} />
      </Row>

      <Text style={styles.heading}>Keep listening after a reply</Text>
      <Chips
        options={FOLLOW_UP_SECONDS.map((seconds) => ({
          value: String(seconds),
          label: seconds ? `${seconds} s` : 'Off',
        }))}
        value={String(device.followUpSeconds)}
        onSelect={(value) => updateDevice({ followUpSeconds: Number(value) })}
      />
      <Text style={styles.detail}>
        In that time, speech without the wake word is sent to the speech provider.
      </Text>

      <Text style={styles.heading}>Bot mode</Text>
      <Text style={styles.detail}>Camera</Text>
      <Chips
        options={[
          { value: 'front', label: 'Front' },
          { value: 'back', label: 'Back' },
        ]}
        value={device.camera}
        onSelect={(camera) => updateDevice({ camera })}
      />
      <Text style={styles.detail}>Screen brightness</Text>
      <Chips
        options={BRIGHTNESS.map((value) => ({ value: String(value), label: `${value * 100}%` }))}
        value={String(device.brightness)}
        onSelect={(value) => updateDevice({ brightness: Number(value) })}
      />
      <Toggle
        label="Show what you said and the reply"
        value={device.captions}
        onChange={(captions) => updateDevice({ captions })}
      />
      <Text style={styles.detail}>Eye color</Text>
      <Row>
        {EYE_COLORS.map(({ name, value }) => (
          <Pressable
            key={value}
            accessibilityRole="button"
            accessibilityLabel={name}
            accessibilityState={{ selected: value === device.eyeColor }}
            onPress={() => updateDevice({ eyeColor: value })}
            style={[
              local.swatch,
              { backgroundColor: value },
              value === device.eyeColor && local.chosen,
            ]}
          />
        ))}
      </Row>
      <Text style={styles.detail}>Fall asleep after</Text>
      <Chips
        options={SLEEP_AFTER_MINUTES.map((minutes) => ({
          value: String(minutes),
          label: minutes ? `${minutes} min` : 'Never',
        }))}
        value={String(device.sleepAfterMinutes)}
        onSelect={(value) => updateDevice({ sleepAfterMinutes: Number(value) })}
      />
      <Text style={styles.detail}>React to sounds</Text>
      <Chips
        options={[
          { value: 'off', label: 'Off' },
          { value: 'face', label: 'Face only' },
          { value: 'voice', label: 'Face and voice' },
        ]}
        value={device.sounds}
        onSelect={(sounds) => updateDevice({ sounds })}
      />
      <Text style={styles.detail}>Sounds are measured on the phone and not sent.</Text>

      <Text style={styles.heading}>Wake word</Text>
      <WakeSettings settings={wake} />
    </Page>
  );
}

const local = StyleSheet.create({
  swatch: { width: 40, height: 40, borderRadius: 20, borderWidth: 3, borderColor: 'transparent' },
  chosen: { borderColor: '#f2f2f5' },
});
