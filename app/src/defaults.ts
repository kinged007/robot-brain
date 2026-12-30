// Detection defaults. The benchmark's recommended values and encoded keyword lines replace these.

export const MODEL_FILES = {
  encoder: 'encoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx',
  decoder: 'decoder-epoch-12-avg-2-chunk-16-left-64.onnx',
  joiner: 'joiner-epoch-12-avg-2-chunk-16-left-64.int8.onnx',
  tokens: 'tokens.txt',
  vad: 'silero_vad_v5.onnx',
};

/** `line` is the phrase encoded with the keyword model's bpe.model. */
export const PHRASES = [
  { label: 'hey robot', line: '▁HE Y ▁RO B O T @HEY_ROBOT' },
  { label: 'hi robot', line: '▁HI ▁RO B O T @HI_ROBOT' },
  { label: 'okay robot', line: '▁OKAY ▁RO B O T @OKAY_ROBOT' },
];

export const DEFAULT_SETTINGS = {
  phrase: PHRASES[0].label,
  threshold: 0.25,
  score: 1.5,
  trailingBlanks: 1,
  chime: false,
};

export type Settings = typeof DEFAULT_SETTINGS;

export const CAPTURE_CONFIG = {
  bufferSeconds: 5,
  preRollSeconds: 2.5,
  // Speech within this time of the detection can be the end of the wake phrase, so it does not count as a command.
  graceSeconds: 0.4,
  endSilenceSeconds: 1.2,
  noCommandSeconds: 5,
  maxSeconds: 15,
};

export const VAD_CONFIG = {
  threshold: 0.5,
  minSilenceDuration: 0.1,
  minSpeechDuration: 0.25,
  maxSpeechDuration: 30,
};

export const REQUESTED_SAMPLE_RATE = 16000;
