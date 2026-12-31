import { MODELS, PHRASES, recommendedSettings, VAD_FILE } from '../../defaults';

const mockState = { saved: null as string | null, copies: [] as [string, string][] };
const mockInit = jest.fn(async (_config: Record<string, unknown>) => ({ success: true }));
const mockWrite = jest.fn((_uri: string, _text: string) => {});

jest.mock('@siteed/sherpa-onnx.rn', () => ({
  KWS: { init: (config: Record<string, unknown>) => mockInit(config) },
  VAD: { init: async () => ({ success: true }) },
}));
jest.mock('expo-asset', () => ({
  Asset: { fromModule: (localUri: string) => ({ downloadAsync: async () => ({ localUri }) }) },
}));
jest.mock('expo-file-system', () => {
  class Entry {
    uri: string;
    constructor(...parts: (string | { uri: string })[]) {
      this.uri = parts.map((part) => (typeof part === 'string' ? part : part.uri)).join('/');
    }
    create() {}
    delete() {}
    list() {
      return [];
    }
    get exists() {
      return mockState.saved !== null;
    }
    async text() {
      return mockState.saved;
    }
    async write(text: string) {
      mockWrite(this.uri, text);
    }
    writeSync(text: string) {
      mockState.saved = text;
    }
    async copy(target: Entry) {
      mockState.copies.push([this.uri, target.uri]);
    }
  }
  return { File: Entry, Directory: Entry, Paths: { document: 'doc', cache: 'cache' } };
});
jest.mock('expo-audio', () => ({
  getRecordingPermissionsAsync: async () => ({ granted: true }),
}));
jest.mock('../../../modules/recording-feedback', () => null);
jest.mock('../feedback', () => ({ prepareChime: async () => {}, wakeFeedback: () => {} }));

// The assets are stand-ins named after their path, so the models do not have to be downloaded.
const assets = [
  VAD_FILE,
  ...Object.entries(MODELS).flatMap(([model, files]) => Object.values(files).map((f) => `${model}/${f}`)),
];
assets.forEach((path) => jest.doMock(`../../../assets/models/${path}`, () => path, { virtual: true }));

/* eslint-disable @typescript-eslint/no-require-imports */
const recognizer = require('../recognizer') as typeof import('../recognizer');
const { load } = require('../store') as typeof import('../store');
const { listener } = require('../listener') as typeof import('../listener');
/* eslint-enable @typescript-eslint/no-require-imports */

const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise<void>((done) => setImmediate(() => done()));
};

beforeEach(() => {
  mockState.saved = null;
  mockState.copies = [];
  mockInit.mockClear();
  mockWrite.mockClear();
});

test('every model file is copied into the folder of its model', async () => {
  await recognizer.loadModels();
  expect(mockState.copies).toEqual(
    expect.arrayContaining(assets.map((path) => [path, `doc/models/${path}`])),
  );
  expect(mockState.copies).toHaveLength(assets.length);
});

test.each([
  ['hey robot', 'zhen', 3, 0.05, 0, 8],
  ['hey computer', 'gigaspeech', 3, 0.05, 1, 8],
  ['hey jarvis', 'zhen', 5, 0.01, 0, 8],
  ['okay robot', 'gigaspeech', 3, 0.05, 1, 16],
] as const)('%s uses its model and values', async (label, model, score, threshold, blanks, paths) => {
  await recognizer.initSpotter({ ...recommendedSettings(label), chime: false });
  expect(mockInit).toHaveBeenCalledWith({
    modelDir: `doc/models/${model}`,
    modelFiles: MODELS[model],
    keywordsFile: 'keywords.txt',
    keywordsScore: score,
    keywordsThreshold: threshold,
    numTrailingBlanks: blanks,
    maxActivePaths: paths,
    numThreads: 1,
  });
  const keyword = label.toUpperCase().replace(' ', '_');
  expect(mockWrite).toHaveBeenCalledWith(`doc/models/${model}/keywords.txt`, expect.stringContaining(`@${keyword}\n`));
});

test('the phrases are the tested ones', () => {
  expect(PHRASES.map((p) => p.label)).toEqual(['hey robot', 'hey computer', 'hey jarvis', 'okay robot']);
});

const counts = { wakes: 4, missed: 2, falseWakes: 1 };
const old = { threshold: 0.25, score: 1.5, trailingBlanks: 1, chime: true };

test.each([
  ['okay robot', 'okay robot'],
  ['hi robot', 'hey robot'],
])('settings saved by an earlier version with "%s" keep the chime and counts', async (saved, phrase) => {
  mockState.saved = JSON.stringify({ settings: { ...old, phrase: saved }, counts });
  await expect(load()).resolves.toEqual({
    settings: { ...recommendedSettings(phrase), chime: true },
    counts,
  });
});

test('changed values saved by this version are kept', async () => {
  const settings = { ...recommendedSettings('hey jarvis'), threshold: 0.2, chime: false };
  mockState.saved = JSON.stringify({ version: 2, settings, counts });
  await expect(load()).resolves.toEqual({ settings, counts });
});

test('saved settings without the matches tracked keep their values', async () => {
  const { maxActivePaths, ...saved } = { ...recommendedSettings('okay robot'), threshold: 0.2, chime: true };
  mockState.saved = JSON.stringify({ version: 2, settings: saved, counts });
  await expect(load()).resolves.toEqual({ settings: { ...saved, maxActivePaths }, counts });
});

test('the phrase changes model while listening, and the values can be reset', async () => {
  const stream = { start: jest.fn(async () => {}), stop: jest.fn() };
  const detach = listener.attach(stream as never);
  await settle();
  expect(stream.start).toHaveBeenCalled();

  listener.applySettings(recommendedSettings('hey computer'));
  await settle();
  expect(mockInit.mock.lastCall![0].modelDir).toBe('doc/models/gigaspeech');
  listener.applySettings({ threshold: 0.4 });
  await settle();
  expect(mockInit.mock.lastCall![0].keywordsThreshold).toBe(0.4);
  mockInit.mockClear();
  listener.applySettings({ maxActivePaths: 12 });
  await settle();
  expect(mockInit).toHaveBeenCalledTimes(1);
  expect(mockInit.mock.lastCall![0].maxActivePaths).toBe(12);
  listener.applySettings(recommendedSettings('hey computer'));
  await settle();
  expect(mockInit.mock.lastCall![0]).toMatchObject({ keywordsThreshold: 0.05, maxActivePaths: 8 });
  expect(JSON.parse(mockState.saved!)).toMatchObject({ version: 2, settings: { phrase: 'hey computer' } });
  expect(stream.stop).not.toHaveBeenCalled();
  detach();
});
