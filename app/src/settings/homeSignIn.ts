import * as WebBrowser from 'expo-web-browser';

import { startLoopback } from '../../modules/loopback';
import { homeAssistant } from '../assistant/homeAssistant';
import { authorizeUrl } from '../brain/homeAssistant';
import { codeChallenge, randomText } from './connect';

const RETURN_URL = 'robotbrain://connected';
const CALLBACK_GRACE_MS = 500;

/** OAuth with PKCE. Resolves false when the browser is closed before Home Assistant calls back. */
export async function signInToHomeAssistant(url: string, signal: AbortSignal): Promise<boolean> {
  const verifier = randomText(32);
  const state = randomText(16);
  const challenge = await codeChallenge(verifier);
  const server = await startLoopback({ path: '/callback', returnUrl: RETURN_URL });
  signal.addEventListener('abort', server.stop);
  server.callback.catch(() => {});
  try {
    if (signal.aborted) return false;
    // Home Assistant accepts a redirect with the scheme, host and port of the client ID.
    const clientId = `http://127.0.0.1:${server.port}/`;
    const page = authorizeUrl(url, clientId, `${clientId}callback`, state, challenge);
    const closed = WebBrowser.openAuthSessionAsync(page, RETURN_URL)
      // Android can report the closed browser just before the callback arrives.
      .then(() => new Promise<null>((resolve) => setTimeout(resolve, CALLBACK_GRACE_MS, null)));
    const callback = await Promise.race([server.callback, closed]);
    if (callback === null || signal.aborted) return false;

    const answer = new URLSearchParams(callback);
    const code = answer.get('code');
    if (!code) throw new Error('Home Assistant did not allow the sign-in.');
    if (answer.get('state') !== state) throw new Error('The sign-in answer did not match. Try again.');
    await homeAssistant.signIn(url, clientId, code, verifier, signal);
    return true;
  } finally {
    signal.removeEventListener('abort', server.stop);
    server.stop();
  }
}
