// Downloads the keyword and VAD models into assets/models and verifies their checksums.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, lstatSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RELEASES = 'https://github.com/k2-fsa/sherpa-onnx/releases/download';
const KWS = 'sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01';
const KWS_SHA256 = 'f170013b4716e41b62b9bfd809687c207cef798ef9bc6534d524e17af9b6561a';
const VAD = 'silero_vad_v5.onnx';
const VAD_SHA256 = '6b99cbfd39246b6706f98ec13c7c50c6b299181f2474fa05cbc8046acc274396';
// Must match MODEL_FILES in src/defaults.ts.
const KWS_FILES = [
  'encoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx',
  'decoder-epoch-12-avg-2-chunk-16-left-64.onnx',
  'joiner-epoch-12-avg-2-chunk-16-left-64.int8.onnx',
  'tokens.txt',
];

async function download(url, sha256, destination) {
  console.log(`Downloading ${url}`);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  const data = Buffer.from(await response.arrayBuffer());
  const actual = createHash('sha256').update(data).digest('hex');
  if (actual !== sha256) throw new Error(`Checksum mismatch for ${url}: ${actual}`);
  writeFileSync(destination, data);
}

const target = fileURLToPath(new URL('../assets/models/', import.meta.url));
const temp = mkdtempSync(join(tmpdir(), 'kws-models-'));
try {
  const archive = join(temp, `${KWS}.tar.bz2`);
  await download(`${RELEASES}/kws-models/${KWS}.tar.bz2`, KWS_SHA256, archive);
  const extracted = mkdtempSync(join(temp, 'extracted-'));
  execFileSync('tar', ['-xjf', archive, '-C', extracted]);

  mkdirSync(target, { recursive: true });
  for (const name of KWS_FILES) {
    const source = join(extracted, KWS, name);
    if (!lstatSync(source).isFile()) throw new Error(`Not a regular file: ${name}`);
    copyFileSync(source, join(target, name));
  }
  await download(`${RELEASES}/asr-models/${VAD}`, VAD_SHA256, join(target, VAD));
  console.log(`Models are in ${target}`);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
