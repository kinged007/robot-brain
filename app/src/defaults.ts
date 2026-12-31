// Keyword models and detection values, chosen with the wake word benchmark.

/** The folder of each model, both in `assets/models` and on the phone, and its files. */
export const MODELS = {
  zhen: {
    encoder: 'encoder-epoch-13-avg-2-chunk-16-left-64.int8.onnx',
    decoder: 'decoder-epoch-13-avg-2-chunk-16-left-64.onnx',
    joiner: 'joiner-epoch-13-avg-2-chunk-16-left-64.int8.onnx',
    tokens: 'tokens.txt',
  },
  gigaspeech: {
    encoder: 'encoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx',
    decoder: 'decoder-epoch-12-avg-2-chunk-16-left-64.onnx',
    joiner: 'joiner-epoch-12-avg-2-chunk-16-left-64.int8.onnx',
    tokens: 'tokens.txt',
  },
};

export type ModelName = keyof typeof MODELS;

export const VAD_FILE = 'silero_vad_v5.onnx';

type Phrase = {
  label: string;
  model: ModelName;
  /** The phrase encoded with the tokens of the model, once for each accepted pronunciation. */
  lines: string[];
  score: number;
  threshold: number;
  trailingBlanks: number;
  maxActivePaths: number;
};

// prettier-ignore
export const PHRASES: Phrase[] = [
  { label: 'hey robot', model: 'zhen', lines: ['HH EY1 R OW1 B AA2 T @HEY_ROBOT'], score: 3, threshold: 0.05, trailingBlanks: 0, maxActivePaths: 8 },
  { label: 'hey computer', model: 'gigaspeech', lines: ['▁HE Y ▁COMP U TER @HEY_COMPUTER'], score: 3, threshold: 0.05, trailingBlanks: 1, maxActivePaths: 8 },
  { label: 'hey jarvis', model: 'zhen', lines: ['HH EY1 JH AA1 R V AH0 S @HEY_JARVIS'], score: 5, threshold: 0.01, trailingBlanks: 0, maxActivePaths: 8 },
  { label: 'okay robot', model: 'gigaspeech', lines: ['▁OKAY ▁RO B O T @OKAY_ROBOT'], score: 3, threshold: 0.05, trailingBlanks: 1, maxActivePaths: 16 },
];

/** The first phrase for a label that does not exist. */
export const findPhrase = (label?: string) => PHRASES.find((p) => p.label === label) ?? PHRASES[0];

/** The phrase with the detection values that the user can change. */
export function recommendedSettings(label?: string) {
  const { label: phrase, threshold, score, trailingBlanks, maxActivePaths } = findPhrase(label);
  return { phrase, threshold, score, trailingBlanks, maxActivePaths };
}

export const DEFAULT_SETTINGS = { ...recommendedSettings(), chime: false };

export type Settings = typeof DEFAULT_SETTINGS;

export const CAPTURE_CONFIG = {
  bufferSeconds: 5,
  preRollSeconds: 2.5,
  // Speech within this time of the detection can be the end of the wake phrase, so it does not count as a command.
  graceSeconds: 0.4,
  endSilenceSeconds: 1.2,
  longSpeechSeconds: 6,
  longEndSilenceSeconds: 2.5,
  noCommandSeconds: 5,
  maxSeconds: 180,
};

export const VAD_CONFIG = {
  threshold: 0.5,
  minSilenceDuration: 0.1,
  minSpeechDuration: 0.1,
  maxSpeechDuration: 30,
};

export const REQUESTED_SAMPLE_RATE = 16000;
