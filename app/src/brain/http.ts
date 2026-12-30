import type { Provider } from './types';

/** An error whose message is safe to show to the user. */
export class BrainError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    /** What the server said. */
    readonly detail = '',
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
    message = json.error?.message ?? (typeof json.error === 'string' ? json.error : (json.message ?? body));
  } catch {}
  return redact(String(message), [server.apiKey]).replace(/\s+/g, ' ').trim();
}

/** Shortened, for messages that quote the server. */
export function serverDetail(body: string, server: Server): string {
  return serverMessage(body, server).slice(0, 160);
}

export function statusError(server: Server, status: number, body: string, retryAfter: string | null): BrainError {
  const { name } = server.provider;
  const detail = serverMessage(body, server);
  let message: string;
  if (status === 401 || status === 403) message = `${name} refused the API key. Check the key in settings.`;
  else if (status === 404) {
    message = server.model
      ? `${name} does not have the model "${server.model}", or its address is wrong. Check both in settings.`
      : `${name} was not found at this address. Check the address in settings.`;
  } else if (status === 429) {
    const seconds = Math.ceil(Number(retryAfter));
    message = `${name} rate limit reached. Try again ${seconds > 0 ? `in ${seconds} s` : 'shortly'}.`;
  } else if (status === 529 || status === 503) message = `${name} is overloaded. Try again shortly.`;
  else if (status >= 500) message = `${name} had a server error (${status}). Try again.`;
  else message = `${name} rejected the request (${status}): ${detail.slice(0, 160)}`;
  return new BrainError(message, status, detail);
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
