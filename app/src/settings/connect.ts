import * as Clipboard from 'expo-clipboard';
import * as Crypto from 'expo-crypto';
import * as WebBrowser from 'expo-web-browser';
import { AppState, Platform } from 'react-native';

import { startLoopback } from '../../modules/loopback';
import { appFetch } from '../assistant/assistant';
import { fetchModels } from '../assistant/listModels';
import { newId } from './model';
import type { KeyGuide, Preset } from './presets';
import { getSettings, saveProvider } from './store';

const RETURN_URL = 'robotbrain://connected';
const EXCHANGE_TIMEOUT_MS = 15_000;
const CALLBACK_GRACE_MS = 500;

/** Tests the key and saves it with the provider, which replaces one with the same address. */
async function connect(preset: Preset, key: string, signal: AbortSignal): Promise<boolean> {
  const { name, schema, baseUrl } = preset;
  const existing = getSettings().brain.providers.find((p) => p.baseUrl === baseUrl);
  const provider = existing ?? { id: newId('provider'), name, schema, baseUrl };
  await fetchModels(provider, key);
  if (signal.aborted) return false;
  await saveProvider(provider, key);
  return true;
}

const clipboardText = async () => (await Clipboard.getStringAsync()).trim();

async function connectCopied(preset: Preset, key: string, signal: AbortSignal): Promise<boolean> {
  const connected = await connect(preset, key, signal);
  if (connected) await Clipboard.setStringAsync('');
  return connected;
}

/** Opens the page and resolves when the user is back from it. */
async function visit(url: string, signal: AbortSignal): Promise<void> {
  let back = () => {};
  const returned = new Promise<void>((resolve) => (back = resolve));
  // Android resolves as soon as the browser opens, and allows reading the clipboard only with window focus.
  const android = Platform.OS === 'android';
  const focus = android ? AppState.addEventListener('focus', back) : null;
  signal.addEventListener('abort', back);
  try {
    await WebBrowser.openBrowserAsync(url);
    if (!android) back();
    await returned;
  } finally {
    focus?.remove();
    signal.removeEventListener('abort', back);
  }
}

/** Resolves false when the user comes back without a key of this provider on the clipboard. */
export async function connectFromKeyPage(
  preset: Preset,
  guide: KeyGuide,
  signal: AbortSignal,
): Promise<boolean> {
  await visit(guide.keyUrl, signal);
  if (signal.aborted) return false;
  const key = await clipboardText();
  return guide.keyFormat.test(key) && connectCopied(preset, key, signal);
}

/** For the button the user presses, so any text is tried. */
export async function connectPasted(preset: Preset, signal: AbortSignal): Promise<boolean> {
  const key = await clipboardText();
  return key !== '' && connectCopied(preset, key, signal);
}

const base64Url = (base64: string) => base64.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
export const randomText = (bytes: number) => base64Url(btoa(String.fromCharCode(...Crypto.getRandomBytes(bytes))));

export async function codeChallenge(verifier: string): Promise<string> {
  const options = { encoding: Crypto.CryptoEncoding.BASE64 };
  return base64Url(await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier, options));
}

async function exchange(code: string, verifier: string): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), EXCHANGE_TIMEOUT_MS);
  try {
    const response = await appFetch('https://openrouter.ai/api/v1/auth/keys', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' }),
      signal: controller.signal,
    });
    // A parse error would quote the reply, which can hold the key.
    const reply = response.ok ? await response.json().catch(() => null) : null;
    const key = reply?.key;
    if (typeof key !== 'string' || !key) throw new Error('OpenRouter did not give a key. Try again.');
    return key;
  } catch (error) {
    if (controller.signal.aborted) throw new Error('OpenRouter did not answer in time');
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

/** OAuth with PKCE. Resolves false when the browser is closed before OpenRouter calls back. */
export async function signInToOpenRouter(preset: Preset, signal: AbortSignal): Promise<boolean> {
  const verifier = randomText(32);
  const state = randomText(16);
  const challenge = await codeChallenge(verifier);
  const server = await startLoopback({ path: '/callback', returnUrl: RETURN_URL });
  signal.addEventListener('abort', server.stop);
  // Stopping rejects it, also when nothing waits for it yet.
  server.callback.catch(() => {});
  try {
    if (signal.aborted) return false;
    const query = new URLSearchParams({
      callback_url: `http://localhost:${server.port}/callback`,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      key_label: 'Robot Brain',
      state,
    });
    const closed = WebBrowser.openAuthSessionAsync(`https://openrouter.ai/auth?${query}`, RETURN_URL)
      // Android can report the closed browser just before the callback arrives.
      .then(() => new Promise<null>((resolve) => setTimeout(resolve, CALLBACK_GRACE_MS, null)));
    const callback = await Promise.race([server.callback, closed]);
    if (callback === null || signal.aborted) return false;

    const answer = new URLSearchParams(callback);
    const code = answer.get('code');
    if (!code) throw new Error('OpenRouter did not allow the sign-in');
    if (answer.get('state') !== state) throw new Error('The sign-in answer did not match. Try again.');
    return await connect(preset, await exchange(code, verifier), signal);
  } finally {
    signal.removeEventListener('abort', server.stop);
    server.stop();
  }
}
