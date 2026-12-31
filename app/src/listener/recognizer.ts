import { KWS, VAD } from '@siteed/sherpa-onnx.rn';
import { Asset } from 'expo-asset';
import { Directory, File, Paths } from 'expo-file-system';

import { Recognizer, VAD_SAMPLE_RATE } from '../core/pipeline';
import { findPhrase, ModelName, MODELS, Settings, VAD_CONFIG, VAD_FILE } from '../defaults';

// Keys match MODELS. Metro needs literal paths.
/* eslint-disable @typescript-eslint/no-require-imports */
const MODEL_ASSETS: Record<ModelName, Record<keyof (typeof MODELS)[ModelName], number>> = {
  zhen: {
    encoder: require('../../assets/models/zhen/encoder-epoch-13-avg-2-chunk-16-left-64.int8.onnx'),
    decoder: require('../../assets/models/zhen/decoder-epoch-13-avg-2-chunk-16-left-64.onnx'),
    joiner: require('../../assets/models/zhen/joiner-epoch-13-avg-2-chunk-16-left-64.int8.onnx'),
    tokens: require('../../assets/models/zhen/tokens.txt'),
  },
  gigaspeech: {
    encoder: require('../../assets/models/gigaspeech/encoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx'),
    decoder: require('../../assets/models/gigaspeech/decoder-epoch-12-avg-2-chunk-16-left-64.onnx'),
    joiner: require('../../assets/models/gigaspeech/joiner-epoch-12-avg-2-chunk-16-left-64.int8.onnx'),
    tokens: require('../../assets/models/gigaspeech/tokens.txt'),
  },
};
const VAD_ASSET: number = require('../../assets/models/silero_vad_v5.onnx');
/* eslint-enable @typescript-eslint/no-require-imports */

const modelDir = new Directory(Paths.document, 'models');

function check(result: { success: boolean; error?: string }, what: string) {
  if (!result.success) throw new Error(`${what}: ${result.error ?? 'failed'}`);
}

/** The native code reads models from plain files, so the bundled assets are copied out. */
async function copyAsset(module: number, directory: Directory, name: string): Promise<void> {
  const asset = await Asset.fromModule(module).downloadAsync();
  if (!asset.localUri) throw new Error(`Model asset is missing: ${name}`);
  await new File(asset.localUri).copy(new File(directory, name), { overwrite: true });
}

export async function loadModels(): Promise<void> {
  for (const model of Object.keys(MODELS) as ModelName[]) {
    const directory = new Directory(modelDir, model);
    directory.create({ idempotent: true, intermediates: true });
    for (const key of Object.keys(MODELS[model]) as (keyof (typeof MODELS)[ModelName])[]) {
      await copyAsset(MODEL_ASSETS[model][key], directory, MODELS[model][key]);
    }
  }
  await copyAsset(VAD_ASSET, modelDir, VAD_FILE);
  check(
    await VAD.init({ modelDir: modelDir.uri, modelFile: VAD_FILE, ...VAD_CONFIG }),
    'Voice activity detector',
  );
}

export async function initSpotter(settings: Settings): Promise<void> {
  const { model, lines } = findPhrase(settings.phrase);
  const directory = new Directory(modelDir, model);
  await new File(directory, 'keywords.txt').write(lines.map((line) => `${line}\n`).join(''));
  check(
    await KWS.init({
      modelDir: directory.uri,
      modelFiles: MODELS[model],
      keywordsFile: 'keywords.txt',
      keywordsThreshold: settings.threshold,
      keywordsScore: settings.score,
      numTrailingBlanks: settings.trailingBlanks,
      maxActivePaths: settings.maxActivePaths,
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
