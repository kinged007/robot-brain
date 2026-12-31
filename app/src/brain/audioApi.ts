import { abortable, authHeaders, BrainError, endpoint, exchange, Server } from './http';
import type { SttConfig } from './types';

const AUDIO_TIMEOUT_MS = 60_000;

/** React Native cannot put bytes in a Blob, so the multipart body is built by hand. */
function multipart(fields: Record<string, string>, wav: Uint8Array) {
  const boundary = `robot${Math.random().toString(36).slice(2)}`;
  const head =
    Object.entries(fields)
      .map(([name, value]) => `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`)
      .join('') +
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="speech.wav"\r\n` +
    'Content-Type: audio/wav\r\n\r\n';
  const encoder = new TextEncoder();
  const start = encoder.encode(head);
  const end = encoder.encode(`\r\n--${boundary}--\r\n`);
  const body = new Uint8Array(start.length + wav.length + end.length);
  body.set(start);
  body.set(wav, start.length);
  body.set(end, start.length + wav.length);
  return { body, contentType: `multipart/form-data; boundary=${boundary}` };
}

export function transcribe(
  fetcher: typeof fetch,
  server: Server,
  { model, language }: SttConfig,
  wav: Uint8Array,
  signal: AbortSignal,
  prompt?: string,
): Promise<string> {
  const fields = { model, ...(language ? { language } : {}), ...(prompt ? { prompt } : {}) };
  const { body, contentType } = multipart(fields, wav);
  const headers = { 'content-type': contentType, ...authHeaders(server) };
  const url = endpoint(server.provider, '/audio/transcriptions');
  const init = { method: 'POST', headers, body };
  // A long recording takes longer to upload and to transcribe. 32 bytes are a millisecond at 16 kHz.
  const timeout = AUDIO_TIMEOUT_MS + wav.length / 32;
  return exchange(fetcher, server, url, init, signal, timeout, async (x) => {
    const json = await abortable(x.response.json(), x.signal);
    if (typeof json.text !== 'string') throw new BrainError(`${server.provider.name} sent no transcript.`);
    return json.text.trim();
  });
}

export type Audio = { bytes: Uint8Array; mediaType: string };

/** `type`: what the audio is when the server does not say. */
function speechRequest({ provider, model }: Server, voice: string, input: string, modelImprovement: boolean) {
  if (provider.schema === 'elevenlabs') {
    const path = `/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128`;
    return { path, json: { text: input, model_id: model }, type: 'audio/mpeg' };
  }
  if (provider.schema === 'deepgram') {
    const optOut = modelImprovement ? '' : '&mip_opt_out=true';
    const path = `/v1/speak?model=${encodeURIComponent(voice)}&encoding=mp3${optOut}`;
    return { path, json: { text: input }, type: 'audio/mpeg' };
  }
  return { path: '/audio/speech', json: { model, voice, input, response_format: 'wav' }, type: 'audio/wav' };
}

export function synthesize(
  fetcher: typeof fetch,
  server: Server,
  voice: string,
  input: string,
  signal: AbortSignal,
  modelImprovement = false,
): Promise<Audio> {
  const headers = { 'content-type': 'application/json', ...authHeaders(server) };
  const { path, json, type: expected } = speechRequest(server, voice, input, modelImprovement);
  const body = JSON.stringify(json);
  const url = endpoint(server.provider, path);
  const init = { method: 'POST', headers, body };
  return exchange(fetcher, server, url, init, signal, AUDIO_TIMEOUT_MS, async (x) => {
    const bytes = new Uint8Array(await abortable(x.response.arrayBuffer(), x.signal));
    const type = x.response.headers.get('content-type')?.split(';')[0];
    return { bytes, mediaType: type?.startsWith('audio/') ? type : expected };
  });
}
