/**
 * Home Assistant: sign-in tokens and its assistant.
 * https://contributors.home-assistant.io/core/internals/auth-api/
 */

import { abortable, abortError, deadline } from './http';

const TIMEOUT_MS = 15_000;
const FIND_TIMEOUT_MS = 5000;
/** A token that is about to expire is replaced before it is used. */
const EARLY_MS = 60_000;
/** After this long, a sentence starts a new conversation with Home Assistant. */
const CONVERSATION_MS = 5 * 60_000;
const MAX_ANSWER_CHARS = 600;
export const DEFAULT_ADDRESS = 'http://homeassistant.local:8123';

const SIGN_IN_AGAIN = 'Home Assistant needs a new sign-in. Tell the person to open Settings, then Tools, then Home Assistant.';

export type TokenStore = {
  read(): Promise<string | null>;
  write(text: string): Promise<void>;
  delete(): Promise<void>;
};

/** The server is part of the session, so that the tokens go nowhere else. */
type Session = { url: string; clientId: string; refreshToken: string; accessToken: string; expiresAt: number };

export type HomeAnswer = { speech: string; failed: boolean };

/** The addresses to try for what was typed, without paths, the most likely first. */
export function addresses(typed: string): string[] {
  const text = typed.trim();
  const match = /^(https?:\/\/)?([^\s/?#@]+)/i.exec(text);
  if (!match) return [];
  const [, scheme = 'http://', host] = match;
  const url = scheme.toLowerCase() + host.toLowerCase();
  if (url === DEFAULT_ADDRESS) return [url, url.replace(/:\d+$/, '')];
  // New installations of Home Assistant OS use port 80, others 8123.
  return /:\d+$/.test(host) || url.startsWith('https:') ? [url] : [url, `${url}:8123`];
}

export function authorizeUrl(url: string, clientId: string, redirectUri: string, state: string, challenge: string): string {
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });
  return `${url}/auth/authorize?${query}`;
}

async function request(
  fetcher: typeof fetch,
  url: string,
  init: RequestInit,
  signal: AbortSignal,
  timeoutMs = TIMEOUT_MS,
): Promise<{ status: number; json: any }> {
  const limit = deadline(signal, timeoutMs);
  try {
    const response = await abortable(fetcher(url, { ...init, signal: limit.signal }), limit.signal);
    const text = await abortable(response.text(), limit.signal);
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {}
    return { status: response.status, json };
  } catch {
    if (signal.aborted) throw abortError();
    throw new Error('Home Assistant could not be reached. The phone may not be on the home network.');
  } finally {
    limit.close();
  }
}

/** The first address at which Home Assistant answers, or null. */
export async function findServer(fetcher: typeof fetch, typed: string, signal: AbortSignal): Promise<string | null> {
  for (const url of addresses(typed)) {
    try {
      // Needs no sign-in. Older versions answer with the list alone.
      const { json } = await request(fetcher, `${url}/auth/providers`, {}, signal, FIND_TIMEOUT_MS);
      if (Array.isArray(json) || Array.isArray(json?.providers) || json?.code === 'onboarding_required') return url;
    } catch {
      if (signal.aborted) throw abortError();
    }
  }
  return null;
}

const form = (fields: Record<string, string>): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(fields).toString(),
});

export function createHomeAssistant(store: TokenStore, fetcher: typeof fetch, now: () => number = Date.now) {
  let conversation: { id: string; at: number } | null = null;
  let refreshing: Promise<Session> | null = null;
  /** Counts sign-ins and disconnects, so that a refresh from before cannot bring a session back. */
  let version = 0;

  const session = async (): Promise<Session | null> => {
    try {
      return JSON.parse((await store.read()) ?? 'null');
    } catch {
      return null;
    }
  };

  const forget = async () => {
    version++;
    conversation = null;
    await store.delete();
  };

  async function refresh(old: Session, signal: AbortSignal): Promise<Session> {
    const started = version;
    const { status, json } = await request(
      fetcher,
      `${old.url}/auth/token`,
      form({ grant_type: 'refresh_token', refresh_token: old.refreshToken, client_id: old.clientId }),
      signal,
    );
    if (started !== version) throw new Error(SIGN_IN_AGAIN);
    if (status === 400 || status === 401 || status === 403) {
      await forget();
      throw new Error(SIGN_IN_AGAIN);
    }
    if (status !== 200 || typeof json?.access_token !== 'string') {
      throw new Error(`Home Assistant answered with error ${status}.`);
    }
    const next = { ...old, accessToken: json.access_token, expiresAt: now() + Number(json.expires_in) * 1000 };
    await store.write(JSON.stringify(next));
    return next;
  }

  const revoke = ({ url, refreshToken }: Session, signal: AbortSignal) =>
    request(fetcher, `${url}/auth/revoke`, form({ token: refreshToken }), signal);

  /** One refresh at a time. */
  const refreshed = (old: Session, signal: AbortSignal) =>
    (refreshing ??= refresh(old, signal).finally(() => (refreshing = null)));

  return {
    /** The server that is signed in to, or null. */
    url: async () => (await session())?.url ?? null,

    async signIn(url: string, clientId: string, code: string, verifier: string, signal: AbortSignal): Promise<void> {
      const { status, json } = await request(
        fetcher,
        `${url}/auth/token`,
        form({ grant_type: 'authorization_code', code, client_id: clientId, code_verifier: verifier }),
        signal,
      );
      if (status !== 200 || typeof json?.access_token !== 'string' || typeof json.refresh_token !== 'string') {
        throw new Error(`Home Assistant did not accept the sign-in (${status}). Try again.`);
      }
      const previous = await session();
      version++;
      conversation = null;
      const next: Session = {
        url,
        clientId,
        refreshToken: json.refresh_token,
        accessToken: json.access_token,
        expiresAt: now() + Number(json.expires_in) * 1000,
      };
      await store.write(JSON.stringify(next));
      if (previous) await revoke(previous, signal).catch(() => {});
    },

    /** Sends one sentence to the assistant of Home Assistant. */
    async command(text: string, language: string | undefined, signal: AbortSignal): Promise<HomeAnswer> {
      let current = await session();
      if (!current) throw new Error(SIGN_IN_AGAIN);
      if (current.expiresAt - EARLY_MS <= now()) current = await refreshed(current, signal);
      const open = conversation && now() - conversation.at < CONVERSATION_MS ? conversation.id : undefined;
      const send = ({ url, accessToken }: Session) =>
        request(
          fetcher,
          `${url}/api/conversation/process`,
          {
            method: 'POST',
            headers: { 'content-type': 'application/json', Authorization: `Bearer ${accessToken}` },
            body: JSON.stringify({ text, language, conversation_id: open }),
          },
          signal,
        );
      let reply = await send(current);
      // A token can end early, for example after a restart of the server.
      if (reply.status === 401) reply = await send(await refreshed(current, signal));
      if (reply.status !== 200) throw new Error(`Home Assistant answered with error ${reply.status}.`);
      const { response, conversation_id } = reply.json ?? {};
      const speech = response?.speech?.plain?.speech;
      conversation = typeof conversation_id === 'string' ? { id: conversation_id, at: now() } : null;
      const failed = response?.response_type === 'error' || Boolean(response?.data?.failed?.length);
      return {
        speech: typeof speech === 'string' && speech ? speech.slice(0, MAX_ANSWER_CHARS) : failed ? 'It failed.' : 'Done.',
        failed,
      };
    },

    /** Removes the tokens. False when the server could not be told to revoke them. */
    async disconnect(signal: AbortSignal): Promise<boolean> {
      const current = await session();
      await forget();
      if (!current) return true;
      try {
        return (await revoke(current, signal)).status === 200;
      } catch {
        return false;
      }
    },
  };
}

export type HomeAssistant = ReturnType<typeof createHomeAssistant>;
