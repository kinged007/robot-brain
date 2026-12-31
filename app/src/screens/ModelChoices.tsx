import * as Speech from 'expo-speech';
import { useState } from 'react';
import { Text } from 'react-native';

import { fetchElevenLabsModels, fetchElevenLabsVoices, fetchModels } from '../assistant/listModels';
import { ELEVENLABS_MODEL } from '../brain';
import type { LlmConfig, Provider, Schema } from '../brain/types';
import { defaultMaxTokens, EFFORTS, nextMaxTokens } from '../settings/model';
import { ANTHROPIC_HINT, ANTHROPIC_MODEL } from '../settings/presets';
import { getSettings, updateBrain, useSettings } from '../settings/store';
import { Chips, Field, styles } from '../ui/components';
import { Picker } from '../ui/Picker';

const NONE = '';

function ProviderChips({
  providers,
  value,
  onSelect,
  none = 'None',
}: {
  providers: Provider[];
  value: string;
  onSelect: (id: string) => void;
  none?: string;
}) {
  return (
    <Chips
      options={[
        { value: NONE, label: none },
        ...providers.map((p) => ({ value: p.id, label: p.name })),
      ]}
      value={value}
      onSelect={onSelect}
    />
  );
}

// Each section keeps a draft, because the settings only hold complete choices.

function LlmSection({ providers }: { providers: Provider[] }) {
  const [draft, setDraft] = useState(
    () =>
      getSettings().brain.llm ?? {
        providerId: NONE,
        model: '',
        maxTokens: defaultMaxTokens('openai'),
      },
  );
  const [maxTokens, setMaxTokens] = useState(String(draft.maxTokens));
  const provider = providers.find((p) => p.id === draft.providerId);
  // Kept while no provider is selected, so that a typed token limit survives.
  const [schema, setSchema] = useState<Schema | undefined>(provider?.schema);

  const change = (changes: Partial<LlmConfig>) => {
    const next = { ...draft, ...changes };
    setDraft(next);
    const model = next.model.trim();
    updateBrain({ llm: next.providerId && model ? { ...next, model } : null });
  };

  const select = (providerId: string) => {
    if (providerId === draft.providerId) return;
    const next = providers.find((p) => p.id === providerId)?.schema;
    const anthropic = next === 'anthropic';
    const tokens = next ? nextMaxTokens(draft.maxTokens, schema, next) : draft.maxTokens;
    if (next) {
      setSchema(next);
      setMaxTokens(String(tokens));
    }
    change({
      providerId,
      model: anthropic ? ANTHROPIC_MODEL : '',
      effort: anthropic ? 'low' : undefined,
      maxTokens: tokens,
    });
  };

  return (
    <>
      <Text style={styles.heading}>Language model</Text>
      <ProviderChips providers={providers} value={draft.providerId} onSelect={select} />
      {provider && (
        <>
          {provider.schema === 'anthropic' && <Text style={styles.detail}>{ANTHROPIC_HINT}</Text>}
          <Picker
            key={provider.id}
            label="Model"
            value={draft.model}
            onChange={(model) => change({ model })}
            load={() => fetchModels(provider, undefined, 'llm')}
          />
          <Text style={styles.detail}>Effort (many servers reject it)</Text>
          <Chips
            options={[
              { value: NONE, label: 'Not sent' },
              ...EFFORTS.map((effort) => ({ value: effort, label: effort })),
            ]}
            value={draft.effort ?? NONE}
            onSelect={(effort) => change({ effort: effort || undefined })}
          />
          <Field
            label="Maximum reply tokens"
            value={maxTokens}
            keyboardType="number-pad"
            onChangeText={(input) => {
              setMaxTokens(input);
              const tokens = Number(input);
              if (Number.isInteger(tokens) && tokens > 0) change({ maxTokens: tokens });
            }}
          />
          <Text style={styles.detail}>
            Lower helps with per-minute token limits, higher avoids cut off replies.
          </Text>
        </>
      )}
    </>
  );
}

function SttSection({ providers }: { providers: Provider[] }) {
  const [draft, setDraft] = useState(() => {
    const stt = getSettings().brain.stt;
    return { providerId: stt?.providerId ?? NONE, model: stt?.model ?? '', language: stt?.language ?? '' };
  });
  const provider = providers.find((p) => p.id === draft.providerId);

  const change = (changes: Partial<typeof draft>) => {
    const next = { ...draft, ...changes };
    setDraft(next);
    const model = next.model.trim();
    const language = next.language.trim();
    updateBrain({
      stt:
        next.providerId && model
          ? { providerId: next.providerId, model, ...(language && { language }) }
          : null,
    });
  };

  return (
    <>
      <Text style={styles.heading}>Speech to text</Text>
      <ProviderChips
        providers={providers}
        value={draft.providerId}
        onSelect={(providerId) => providerId !== draft.providerId && change({ providerId, model: '' })}
      />
      {provider && (
        <>
          <Picker
            key={provider.id}
            label="Model"
            value={draft.model}
            onChange={(model) => change({ model })}
            load={() => fetchModels(provider, undefined, 'stt')}
          />
          <Field
            label="Language (optional, such as en)"
            value={draft.language}
            onChangeText={(language) => change({ language })}
          />
        </>
      )}
    </>
  );
}

const deviceVoices = async () =>
  (await Speech.getAvailableVoicesAsync()).map((voice) => voice.identifier).sort();

function TtsSection({ providers }: { providers: Provider[] }) {
  const [draft, setDraft] = useState(() => {
    const tts = getSettings().brain.tts;
    return tts.kind === 'server'
      ? { providerId: tts.providerId, model: tts.model, voice: tts.voice, deviceVoice: '' }
      : { providerId: NONE, model: '', voice: '', deviceVoice: tts.voice ?? '' };
  });
  const provider = providers.find((p) => p.id === draft.providerId);
  const elevenLabs = provider?.schema === 'elevenlabs';

  const change = (changes: Partial<typeof draft>) => {
    const next = { ...draft, ...changes };
    setDraft(next);
    const model = next.model.trim();
    const voice = next.voice.trim();
    const deviceVoice = next.deviceVoice.trim();
    updateBrain({
      tts:
        next.providerId && model && voice
          ? { kind: 'server', providerId: next.providerId, model, voice }
          : { kind: 'device', ...(deviceVoice && { voice: deviceVoice }) },
    });
  };

  const select = (providerId: string) => {
    if (providerId === draft.providerId) return;
    const toElevenLabs = providers.find((p) => p.id === providerId)?.schema === 'elevenlabs';
    change({
      providerId,
      model: toElevenLabs ? ELEVENLABS_MODEL : '',
      // An ElevenLabs voice id means nothing to another server, and the reverse.
      ...((elevenLabs || toElevenLabs) && { voice: '' }),
    });
  };

  return (
    <>
      <Text style={styles.heading}>Text to speech</Text>
      <ProviderChips
        providers={providers}
        value={draft.providerId}
        none="Device voice"
        onSelect={select}
      />
      {provider ? (
        <>
          <Picker
            key={provider.id}
            label="Model"
            value={draft.model}
            onChange={(model) => change({ model })}
            named={elevenLabs}
            load={() =>
              elevenLabs ? fetchElevenLabsModels(provider) : fetchModels(provider, undefined, 'tts')
            }
          />
          {elevenLabs ? (
            <Picker
              key={`voice-${provider.id}`}
              label="Voice"
              value={draft.voice}
              onChange={(voice) => change({ voice })}
              named
              load={() => fetchElevenLabsVoices(provider)}
            />
          ) : (
            <Field label="Voice name" value={draft.voice} onChangeText={(voice) => change({ voice })} />
          )}
          {!(draft.model.trim() && draft.voice.trim()) && (
            <Text style={styles.detail}>The device voice is used until model and voice are set.</Text>
          )}
        </>
      ) : (
        <Picker
          label="Device voice (empty for the default)"
          value={draft.deviceVoice}
          onChange={(deviceVoice) => change({ deviceVoice })}
          load={deviceVoices}
        />
      )}
    </>
  );
}

export function ModelChoices() {
  const { providers } = useSettings().brain;
  // The Anthropic API has no speech endpoints, and ElevenLabs is used for text to speech only.
  return (
    <>
      <LlmSection providers={providers.filter((p) => p.schema !== 'elevenlabs')} />
      <SttSection providers={providers.filter((p) => p.schema === 'openai')} />
      <TtsSection providers={providers.filter((p) => p.schema !== 'anthropic')} />
    </>
  );
}
