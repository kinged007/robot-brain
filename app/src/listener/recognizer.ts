import { KWS, VAD } from '@siteed/sherpa-onnx.rn';
import { Asset } from 'expo-asset';
import { Directory, File, Paths } from 'expo-file-system';

import { Recognizer, VAD_SAMPLE_RATE } from '../core/pipeline';
import { MODEL_FILES, PHRASES, Settings, VAD_CONFIG } from '../defaults';

// Keys match MODEL_FILES. Metro needs literal paths.
/* eslint-disable @typescript-eslint/no-require-imports */
const MODEL_ASSETS: Record<keyof typeof MODEL_FILES, number> = {
  encoder: require('../../assets/models/encoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx'),
  decoder: require('../../assets/models/decoder-epoch-12-avg-2-chunk-16-left-64.onnx'),
  joiner: require('../../assets/models/joiner-epoch-12-avg-2-chunk-16-left-64.int8.onnx'),
  tokens: require('../../assets/models/tokens.txt'),
  vad: require('../../assets/models/silero_vad_v5.onnx'),
};
/* eslint-enable @typescript-eslint/no-require-imports */

const modelDir = new Directory(Paths.document, 'models');

function check(result: { success: boolean; error?: string }, what: string) {
  if (!result.success) throw new Error(`${what}: ${result.error ?? 'failed'}`);
}

/** The native code reads models from plain files, so the bundled assets are copied out. */
export async function loadModels(): Promise<void> {
  modelDir.create({ idempotent: true, intermediates: true });
  for (const key of Object.keys(MODEL_FILES) as (keyof typeof MODEL_FILES)[]) {
    const asset = await Asset.fromModule(MODEL_ASSETS[key]).downloadAsync();
    if (!asset.localUri) throw new Error(`Model asset is missing: ${MODEL_FILES[key]}`);
    await new File(asset.localUri).copy(new File(modelDir, MODEL_FILES[key]), { overwrite: true });
  }
  check(
    await VAD.init({ modelDir: modelDir.uri, modelFile: MODEL_FILES.vad, ...VAD_CONFIG }),
    'Voice activity detector',
  );
}

export async function initSpotter(settings: Settings): Promise<void> {
  const phrase = PHRASES.find((p) => p.label === settings.phrase) ?? PHRASES[0];
  await new File(modelDir, 'keywords.txt').write(`${phrase.line}\n`);
  check(
    await KWS.init({
      modelDir: modelDir.uri,
      modelFiles: {
        encoder: MODEL_FILES.encoder,
        decoder: MODEL_FILES.decoder,
        joiner: MODEL_FILES.joiner,
        tokens: MODEL_FILES.tokens,
      },
      keywordsFile: 'keywords.txt',
      keywordsThreshold: settings.threshold,
      keywordsScore: settings.score,
      numTrailingBlanks: settings.trailingBlanks,
      numThreads: 1,
    }),
    'Keyword spotter',
  );
}

export const recognizer: Recognizer = {
  async spot(samples, sampleRate) {
    const result = await KWS.acceptWaveform(sampleRate, Array.from(samples));
    check(result, 'Keyword spotting');
    return result.detected ? result.keyword : null;
  },
  async isSpeech(samples) {
    const result = await VAD.acceptWaveform(VAD_SAMPLE_RATE, Array.from(samples));
    check(result, 'Voice activity detection');
    return result.isSpeechDetected;
  },
  // A new stream drops audio that is not decoded yet, so the pipeline replays the latest audio.
  // A detection needs no restart: the native code does it.
  async restartSpotter() {
    check(await KWS.resetStream(), 'Keyword stream restart');
  },
  // Only for a broken audio stream.
  async reset() {
    check(await KWS.resetStream(), 'Keyword stream reset');
    check(await VAD.reset(), 'Voice activity reset');
  },
};
