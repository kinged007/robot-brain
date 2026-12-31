import type { Provider } from './types';

/** An error whose message is safe to show to the user. */
export class BrainError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    /** What the server said. */
    readonly detail = '',
    /** When the server says the request can be repeated. */
    readonly retryMs?: number,
  ) {
    super(message);
  }
}

export function abortError(): Error {
  const error = new Error('Aborted');
  error.name = 'AbortError';
  return error;
}

/** Rejects as soon as `signal` aborts, even if the work ignores the signal. */
export function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(abortError());
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort);
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort));
  });
}

export function pause(ms: number, signal: AbortSignal): Promise<void> {
  let timer: ReturnType<typeof setTimeout>;
  const wait = new Promise<void>((done) => (timer = setTimeout(done, ms)));
  return abortable(wait, signal).finally(() => clearTimeout(timer));
}

const MAX_WAIT_MS = 20_000;
/** A header of 0 must not use up no time, or the request would be repeated without end. */
const MIN_WAIT_MS = 500;

/** The time a turn may still spend waiting for rate limits. */
export type WaitBudget = { left: number };

export const waitBudget = (): WaitBudget => ({ left: 30_000 });

/** Whether this one request is above the limit, so that waiting cannot help. */
export function overLimit(detail: string): boolean {
  const amount = (label: string) => Number(detail.match(new RegExp(`\\b${label}:? (\\d+)`, 'i'))?.[1]);
  return /too large/i.test(detail) || amount('Requested') > amount('Limit');
}

/** Repeats a request that was rejected by a short rate limit. */
export async function waitingForLimit<T>(
  send: () => Promise<T>,
  budget: WaitBudget,
  signal: AbortSignal,
  /** For a caller that has something better to do than this wait. */
  giveUp?: (error: BrainError, ms: number) => boolean,
): Promise<T> {
  for (;;) {
    try {
      return await send();
    } catch (error) {
      if (!(error instanceof BrainError && error.status === 429 && error.retryMs !== undefined)) throw error;
      const ms = Math.max(error.retryMs, MIN_WAIT_MS);
      if (ms > MAX_WAIT_MS || ms > budget.left || overLimit(error.detail) || giveUp?.(error, ms)) {
        throw error;
      }
      budget.left -= ms;
      await pause(ms, signal);
    }
  }
}

/** From the header, or from a message such as "Please try again in 1m2.5s". */
function retryAfterMs(header: string | null, detail: string): number | undefined {
  const seconds = header?.trim() ? Number(header) : NaN;
  if (seconds >= 0) return seconds * 1000;
  const text = detail.match(/try again in ((?:\d+(?:\.\d+)?(?:ms|h|m|s))+)/i)?.[1];
  if (!text) return undefined;
  const unit: Record<string, number> = { h: 3_600_000, m: 60_000, s: 1000, ms: 1 };
  return Array.from(text.matchAll(/([\d.]+)(ms|h|m|s)/gi)).reduce(
    (total, [, value, u]) => total + Number(value) * unit[u.toLowerCase()],
    0,
  );
}

/** A signal that also aborts after `ms` without a call to `touch`. */
export function deadline(parent: AbortSignal, ms: number) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout>;
  let expired = false;
  const onAbort = () => controller.abort();
  const touch = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      expired = true;
      controller.abort();
    }, ms);
  };
  if (parent.aborted) onAbort();
  else parent.addEventListener('abort', onAbort);
  touch();
  return {
    signal: controller.signal,
    touch,
    get expired() {
      return expired;
    },
    close() {
      clearTimeout(timer);
      parent.removeEventListener('abort', onAbort);
    },
  };
}

export type Server = { provider: Provider; apiKey: string | null; model?: string };

export function endpoint(provider: Provider, path: string): string {
  return provider.baseUrl.replace(/\/+$/, '') + path;
}

export function authHeaders({ provider, apiKey }: Server): Record<string, string> {
  if (provider.schema === 'anthropic') {
    return { 'anthropic-version': '2026-10-21', ...(apiKey ? { 'x-api-key': apiKey } : {}) };
  }
  if (provider.schema === 'deepgram') return apiKey ? { Authorization: `Token ${apiKey}` } : {};
  if (provider.schema === 'elevenlabs') return apiKey ? { 'xi-api-key': apiKey } : {};
  return apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
}

export function redact(text: string, secrets: (string | null)[]): string {
  return secrets.reduce<string>((out, secret) => (secret ? out.split(secret).join('***') : out), text);
}

/** What the server said, without the key. */
function serverMessage(body: string, server: Server): string {
  let message = body;
  try {
    const json = JSON.parse(body);
    // `detail` is an object, or a list for a validation error.
    const detail = server.provider.schema === 'elevenlabs' ? (json.detail?.[0] ?? json.detail) : undefined;
    message = detail?.message ?? detail?.msg ?? json.error?.message ?? (typeof json.error === 'string' ? json.error : (json.message ?? json.err_msg ?? body));
  } catch {}
  return redact(String(message), [server.apiKey]).replace(/\s+/g, ' ').trim();
}

/** Shortened, for messages that quote the server. */
export function serverDetail(body: string, server: Server): string {
  return serverMessage(body, server).slice(0, 160);
}

const needsTerms = (body: string) => {
  try {
    return JSON.parse(body).error?.code === 'model_terms_required';
  } catch {
    return false;
  }
};

/** The causes that the status code alone does not tell apart. */
function elevenLabsProblem({ provider, apiKey }: Server, status: number, body: string): string | undefined {
  let code = '';
  try {
    const { detail } = JSON.parse(body);
    code = `${detail.code} ${detail.status}`;
  } catch {}
  const has = (name: string) => code.split(' ').includes(name);
  const { name } = provider;
  if (has('paid_plan_required') || has('subscription_required')) return `${name} does not allow this voice on your plan. Choose another voice in settings.`;
  if (has('missing_permissions') || has('insufficient_permissions')) {
    return `The ${name} key lacks a permission. Allow Text to Speech, Voices and Models for the key.`;
  }
  if (has('quota_exceeded') || has('insufficient_credits')) return `${name} has no credits left.`;
  if (has('voice_not_found')) return `${name} does not have this voice. Choose another voice in settings.`;
  if (has('invalid_api_key')) return `${name} refused the API key. Check the key in settings.`;
  // The model list answers 404 when no key is sent.
  if (status === 404 && !apiKey) return `${name} needs an API key.`;
}

export function statusError(server: Server, status: number, body: string, retryAfter: string | null): BrainError {
  const { name } = server.provider;
  const detail = serverMessage(body, server);
  const retryMs = status === 429 ? retryAfterMs(retryAfter, detail) : undefined;
  let message: string;
  const known = server.provider.schema === 'elevenlabs' ? elevenLabsProblem(server, status, body) : undefined;
  if (known) message = known;
  else if (status === 400 && needsTerms(body)) {
    message = `${name} requires an organisation admin to accept the terms of this model once. Use the button under Text to speech in Settings.`;
  } else if (status === 402 && server.provider.schema === 'deepgram') message = `The ${name} credit is used up.`;
  else if (status === 401 || status === 403) message = `${name} refused the API key. Check the key in settings.`;
  else if (status === 404) {
    message = server.model
      ? `${name} does not have the model "${server.model}", or its address is wrong. Check both in settings.`
      : `${name} was not found at this address. Check the address in settings.`;
  } else if (status === 429) {
    const seconds = Math.ceil((retryMs ?? 0) / 1000);
    message = `${name} rate limit reached. Try again ${seconds > 0 ? `in ${seconds} s` : 'shortly'}.`;
  } else if (status === 529 || status === 503) message = `${name} is overloaded. Try again shortly.`;
  else if (status >= 500) message = `${name} had a server error (${status}). Try again.`;
  else message = `${name} rejected the request (${status}): ${detail.slice(0, 160)}`;
  return new BrainError(message, status, detail, retryMs);
}

export type Exchange = {
  response: Response;
  signal: AbortSignal;
  touch(): void;
};

/** Runs a request and `read` under one idle timeout, and turns failures into messages for the user. */
export async function exchange<T>(
  fetcher: typeof fetch,
  server: Server,
  url: string,
  init: RequestInit,
  signal: AbortSignal,
  timeoutMs: number,
  read: (exchange: Exchange) => Promise<T>,
): Promise<T> {
  const limit = deadline(signal, timeoutMs);
  const { name } = server.provider;
  try {
    const response = await abortable(fetcher(url, { ...init, signal: limit.signal }), limit.signal);
    limit.touch();
    if (!response.ok) {
      const body = await abortable(response.text(), limit.signal).catch(() => '');
      throw statusError(server, response.status, body, response.headers.get('retry-after'));
    }
    return await read({ response, signal: limit.signal, touch: limit.touch });
  } catch (error) {
    if (signal.aborted) throw abortError();
    if (limit.expired) throw new BrainError(`${name} did not answer in time. Check that the server is running.`);
    if (error instanceof BrainError) throw error;
    if (error instanceof SyntaxError) throw new BrainError(`${name} sent a reply that could not be read.`);
    throw new BrainError(`Cannot reach ${name}. Check the address and your network.`);
  } finally {
    limit.close();
  }
}

/** A list entry whose value is an id that means nothing to the user. */
export type Choice = { value: string; label: string };

export function getJson(fetcher: typeof fetch, server: Server, path: string, signal: AbortSignal): Promise<any> {
  const url = endpoint(server.provider, path);
  return exchange(fetcher, server, url, { headers: authHeaders(server) }, signal, 15_000, async (x) =>
    abortable(x.response.json(), x.signal).catch(() => null),
  );
}

export const noList = (server: Server, what: string) =>
  new BrainError(`${server.provider.name} sent no ${what} list. Check the address in settings.`);
