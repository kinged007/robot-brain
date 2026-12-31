import { abortable, abortError, deadline } from './http';

const TIMEOUT_MS = 10_000;
const MAX_CHARS = 200_000;

/** A GET of JSON from a public service. Failures become short messages for the model. */
export async function fetchJson(
  fetcher: typeof fetch,
  service: string,
  url: string,
  signal: AbortSignal,
  headers?: Record<string, string>,
): Promise<any> {
  const limit = deadline(signal, TIMEOUT_MS);
  try {
    const response = await abortable(fetcher(url, { headers, signal: limit.signal }), limit.signal);
    if (!response.ok) throw new Error(`${service} answered with error ${response.status}.`);
    const text = await abortable(response.text(), limit.signal);
    if (text.length > MAX_CHARS) throw new Error(`${service} sent too much.`);
    return JSON.parse(text);
  } catch (error) {
    if (signal.aborted) throw abortError();
    if (limit.expired) throw new Error(`${service} did not answer in time.`);
    if (error instanceof SyntaxError) throw new Error(`${service} sent a reply that could not be read.`);
    if (error instanceof Error && error.message.startsWith(service)) throw error;
    throw new Error(`${service} could not be reached. The phone may be offline.`);
  } finally {
    limit.close();
  }
}
