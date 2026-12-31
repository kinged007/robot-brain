import { useState } from 'react';
import { Alert, Text } from 'react-native';

import { fetchModels } from '../assistant/listModels';
import type { Provider, Schema } from '../brain/types';
import { newId, providerUses } from '../settings/model';
import { Preset, PRESETS } from '../settings/presets';
import { deleteProvider, getSettings, saveProvider } from '../settings/store';
import { isHttpUrl, isInsecureUrl } from '../settings/url';
import { Button, Chips, Field, Row, styles } from '../ui/components';
import { GuidedConnect } from './GuidedConnect';

export function InsecureWarning({ url }: { url: string }) {
  if (!isInsecureUrl(url)) return null;
  return (
    <Text style={styles.error}>
      Warning: this is plain http to an address outside your home network. The key would be sent
      unencrypted.
    </Text>
  );
}

export function ProviderForm({ provider, onDone }: { provider?: Provider; onDone: () => void }) {
  const [id] = useState(() => provider?.id ?? newId('provider'));
  const [name, setName] = useState(provider?.name ?? '');
  const [schema, setSchema] = useState<Schema>(provider?.schema ?? 'openai');
  const [baseUrl, setBaseUrl] = useState(provider?.baseUrl ?? '');
  const [key, setKey] = useState('');
  const [note, setNote] = useState('');
  const [status, setStatus] = useState('');
  const [guided, setGuided] = useState<Preset | null>(null);

  const draft: Provider = {
    id,
    name: name.trim(),
    schema,
    baseUrl: baseUrl.trim().replace(/\/+$/, ''),
  };
  const problem = !draft.name
    ? 'Enter a name'
    : !isHttpUrl(draft.baseUrl)
      ? 'Enter a base URL that starts with http:// or https://'
      : null;

  const apply = (preset: Preset) => {
    setName(preset.name);
    setSchema(preset.schema);
    setBaseUrl(preset.baseUrl);
    setNote(preset.note);
  };

  const test = async () => {
    if (problem) return setStatus(problem);
    setStatus('Testing');
    try {
      const models = await fetchModels(draft, key.trim() || undefined);
      setStatus(`Connected, ${models.length} models`);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    }
  };

  const save = async () => {
    if (problem) return setStatus(problem);
    try {
      await saveProvider(draft, key.trim() || undefined);
      onDone();
    } catch {
      setStatus('The key could not be stored');
    }
  };

  const remove = () => {
    const uses = providerUses(getSettings().brain, id);
    Alert.alert(
      'Delete provider',
      uses.length
        ? `${name} is in use for ${uses.join(' and ')}. Deleting it clears that choice.`
        : `Delete ${name}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => void deleteProvider(id).then(onDone, () => setStatus('Delete failed')),
        },
      ],
    );
  };

  if (guided) {
    return (
      <GuidedConnect
        key={guided.label}
        preset={guided}
        onDone={onDone}
        onManual={() => {
          apply(guided);
          setGuided(null);
        }}
      />
    );
  }

  return (
    <>
      {!provider && (
        <Row>
          {PRESETS.map((preset) => (
            <Button key={preset.label} label={preset.label} onPress={() => (preset.guide ? setGuided(preset) : apply(preset))} />
          ))}
        </Row>
      )}
      {note !== '' && <Text style={styles.detail}>{note}</Text>}
      <Field label="Name" value={name} onChangeText={setName} />
      <Chips
        options={[
          { value: 'openai', label: 'OpenAI schema' },
          { value: 'anthropic', label: 'Anthropic schema' },
          { value: 'elevenlabs', label: 'ElevenLabs schema' },
          { value: 'deepgram', label: 'Deepgram schema' },
        ]}
        value={schema}
        onSelect={setSchema}
      />
      <Field label="Base URL" value={baseUrl} onChangeText={setBaseUrl} keyboardType="url" />
      <InsecureWarning url={draft.baseUrl} />
      <Field
        label="API key"
        value={key}
        onChangeText={setKey}
        secureTextEntry
        placeholder={provider ? 'Leave empty to keep the stored key' : 'Empty if none is needed'}
      />
      {status !== '' && <Text style={styles.text}>{status}</Text>}
      <Row>
        <Button label="Test connection" onPress={() => void test()} />
        <Button label="Save" onPress={() => void save()} />
        {provider && <Button label="Delete" onPress={remove} />}
      </Row>
    </>
  );
}
