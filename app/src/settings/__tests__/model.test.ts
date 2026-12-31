import {
  AppSettings,
  DEFAULT_SETTINGS,
  fitToSchema,
  nextMaxTokens,
  parseHeaders,
  parseSettings,
  providerUses,
  removeProvider,
  serializeSettings,
} from '../model';
import { DEFAULT_HOME } from '../../brain/homeConfig';

const provider = { id: 'p1', name: 'Home', schema: 'openai', baseUrl: 'http://nas:11434/v1' } as const;
const tool = {
  id: 't1',
  name: 'lights',
  description: 'Switches the lights',
  parameters: { type: 'object' },
  method: 'POST' as const,
  url: 'http://nas/lights',
  headers: { Authorization: 'secret-token' },
};

const settings: AppSettings = {
  brain: {
    providers: [provider],
    llm: { providerId: 'p1', model: 'llama', maxTokens: 512, effort: 'low' },
    stt: { providerId: 'p1', model: 'whisper', language: 'en' },
    tts: { kind: 'server', providerId: 'p1', model: 'tts', voice: 'alto' },
    personality: 'Be brief.',
    enabledTools: ['move', 'look'],
    httpTools: [tool],
    home: {
      ...DEFAULT_HOME,
      dice: false,
      units: 'metric',
      place: { name: 'Paris', latitude: 48.85, longitude: 2.35, country: 'FR' },
    },
    discardWithoutPhrase: false,
    memory: false,
  },
  device: {
    camera: 'back',
    brightness: 0.5,
    captions: false,
    followUpSeconds: 20,
    eyeColor: '#ff5fae',
    sleepAfterMinutes: 0,
    sounds: 'face',
    setupDone: true,
  },
};

const stored = () => JSON.parse(serializeSettings(settings));

test('saved settings are read back, without the tool headers', () => {
  expect(serializeSettings(settings)).not.toContain('secret-token');
  expect(parseSettings(stored())).toEqual({
    ...settings,
    brain: { ...settings.brain, httpTools: [{ ...tool, headers: {} }] },
  });
});

test('settings saved before the eye color and sleep get their defaults', () => {
  const value = stored();
  delete value.device.eyeColor;
  delete value.device.sleepAfterMinutes;
  expect(parseSettings(value).device).toEqual({
    ...settings.device,
    eyeColor: '#3a7bd5',
    sleepAfterMinutes: 5,
  });
  value.device = { ...value.device, eyeColor: 'red', sleepAfterMinutes: 2 };
  expect(parseSettings(value).device).toMatchObject({ eyeColor: '#3a7bd5', sleepAfterMinutes: 5 });
});

test.each([undefined, null, 'text', 5, []])('%p gives the defaults', (value) => {
  expect(parseSettings(value)).toEqual(DEFAULT_SETTINGS);
});

test('an invalid part does not discard the others', () => {
  const value = stored();
  value.brain.llm.model = '';
  value.brain.providers.push({ id: 'p2', name: 'Bad', schema: 'openai', baseUrl: 'nas' });
  value.brain.httpTools.push({ ...tool, id: 't2', name: 'has space' });
  value.brain.enabledTools.push('fly');
  value.device.brightness = 7;
  const parsed = parseSettings(value);
  expect(parsed.brain.llm).toBeNull();
  expect(parsed.brain.providers).toEqual([provider]);
  expect(parsed.brain.httpTools.map((t) => t.id)).toEqual(['t1']);
  expect(parsed.brain.enabledTools).toEqual(['move', 'look']);
  expect(parsed.brain.stt).toEqual(settings.brain.stt);
  expect(parsed.device).toEqual({ ...settings.device, brightness: DEFAULT_SETTINGS.device.brightness });
});

test('a choice whose provider is missing is cleared', () => {
  const value = stored();
  value.brain.providers = [];
  const { brain } = parseSettings(value);
  expect([brain.llm, brain.stt, brain.tts]).toEqual([null, null, { kind: 'device' }]);
  expect(brain.personality).toBe('Be brief.');
});

test.each([undefined, 0, -1, 1.5, '900'])('a saved token limit of %p gives the default', (saved) => {
  const value = stored();
  value.brain.llm.maxTokens = saved;
  expect(parseSettings(value).brain.llm?.maxTokens).toBe(1024);
  value.brain.providers[0].schema = 'anthropic';
  expect(parseSettings(value).brain.llm?.maxTokens).toBe(4096);
});

test('the default token limit follows the schema and a typed one is kept', () => {
  expect(nextMaxTokens(1024, undefined, 'openai')).toBe(1024);
  expect(nextMaxTokens(1024, undefined, 'anthropic')).toBe(4096);
  expect(nextMaxTokens(1024, 'openai', 'anthropic')).toBe(4096);
  expect(nextMaxTokens(4096, 'anthropic', 'openai')).toBe(1024);
  expect(nextMaxTokens(2000, 'openai', 'anthropic')).toBe(2000);
  expect(nextMaxTokens(4096, 'openai', 'openai')).toBe(4096);
});

test('deleting a provider reports and clears its uses', () => {
  expect(providerUses(settings.brain, 'p1')).toEqual([
    'the language model',
    'speech to text',
    'text to speech',
  ]);
  const brain = removeProvider(settings.brain, 'p1');
  expect(providerUses(brain, 'p1')).toEqual([]);
  expect(brain).toMatchObject({ providers: [], llm: null, stt: null, tts: { kind: 'device' } });
});

test('reads header lines', () => {
  expect(parseHeaders('Authorization: Bearer a:b\n\n X-Id:1 ')).toEqual({
    Authorization: 'Bearer a:b',
    'X-Id': '1',
  });
  expect(parseHeaders('no colon')).toBeNull();
});

test('settings saved without the follow-up time get the default', () => {
  const device = { camera: 'back', brightness: 0.5, captions: false, setupDone: true };
  expect(parseSettings({ device }).device).toMatchObject({ ...device, followUpSeconds: 10 });
  expect(parseSettings({ device: { followUpSeconds: 0 } }).device.followUpSeconds).toBe(0);
  expect(parseSettings({ device: { followUpSeconds: 7 } }).device.followUpSeconds).toBe(10);
});

const speechOnly = ['elevenlabs', 'deepgram'] as const;

test.each(speechOnly)('%s is loaded for text to speech and for nothing else', (schema) => {
  const eleven = { id: 'e1', name: 'Speech', schema, baseUrl: 'https://speech.test' };
  const choice = { providerId: 'e1', model: 'm' };
  const brain: AppSettings['brain'] = {
    ...settings.brain,
    providers: [eleven],
    llm: { ...choice, maxTokens: 100 },
    stt: choice,
    tts: { kind: 'server', ...choice, voice: 'v' },
  };
  const loaded = parseSettings({ brain }).brain;
  expect(loaded.providers).toEqual([eleven]);
  expect(loaded.llm).toBeNull();
  expect(loaded.stt).toBeNull();
  expect(loaded.tts).toEqual(brain.tts);
});

test.each(speechOnly)('a change from or to the %s schema clears what used the provider', (schema) => {
  const to = fitToSchema(settings.brain, { ...provider, schema });
  expect(to).toEqual({ ...settings.brain, llm: null, stt: null, tts: { kind: 'device' } });
  const from = { ...settings.brain, providers: [{ ...provider, schema }] };
  expect(fitToSchema(from, provider)).toEqual({ ...from, llm: null, stt: null, tts: { kind: 'device' } });
  expect(fitToSchema(settings.brain, { ...provider, schema: 'anthropic' })).toBe(settings.brain);
});

test('a change between the two text to speech only schemas clears the voice', () => {
  const brain = { ...settings.brain, providers: [{ ...provider, schema: 'elevenlabs' as const }] };
  expect(fitToSchema(brain, { ...provider, schema: 'deepgram' }).tts).toEqual({ kind: 'device' });
});

test('saved settings with the removed expression tool still load', () => {
  const brain = { enabledTools: ['move', 'set_expression'] };
  expect(parseSettings({ brain }).brain.enabledTools).toEqual(['move']);
});

test('Deepgram model improvement is off unless it was switched on', () => {
  const deepgram = { id: 'd1', name: 'Deepgram', schema: 'deepgram', baseUrl: 'https://api.deepgram.com' };
  const tts = { kind: 'server', providerId: 'd1', model: 'aura-2', voice: 'aura-2-thalia-en' };
  const load = (value: object) => parseSettings({ brain: { providers: [deepgram], tts: value } }).brain.tts;
  expect(load(tts)).toEqual(tts);
  expect(load({ ...tts, modelImprovement: 'yes' })).toEqual(tts);
  expect(load({ ...tts, modelImprovement: true })).toEqual({ ...tts, modelImprovement: true });
});

test('settings from before the ready-made tools get them switched on, and keep the rest', () => {
  const old = stored();
  delete old.brain.home;
  const { brain } = parseSettings(old);
  expect(brain.home).toEqual(DEFAULT_HOME);
  expect(brain.enabledTools).toEqual(['move', 'look']);
  expect(brain.httpTools).toHaveLength(1);
});
