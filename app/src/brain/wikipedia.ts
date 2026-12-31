import { fetchJson } from './web';

const MAX_CHARS = 900;
/** Wikimedia asks each client to name itself. */
const CLIENT = 'RobotBrain/1.0';

export async function lookUp(
  fetcher: typeof fetch,
  topic: string,
  language: string | undefined,
  signal: AbortSignal,
): Promise<string> {
  // The language becomes part of the host name.
  const code = /^[a-z]{2,3}(?=$|[-_])/i.exec(language ?? '')?.[0].toLowerCase() ?? 'en';
  const url =
    `https://${code}.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&generator=search` +
    `&gsrsearch=${encodeURIComponent(topic.slice(0, 200))}&gsrlimit=1&prop=extracts&exintro=1&explaintext=1`;
  const headers = { 'User-Agent': CLIENT, 'Api-User-Agent': CLIENT };
  const json = await fetchJson(fetcher, 'Wikipedia', url, signal, headers);
  const page = json?.query?.pages?.[0];
  const text = String(page?.extract ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return `Wikipedia has nothing about "${topic.slice(0, 60)}".`;
  const short = text.length > MAX_CHARS ? `${text.slice(0, MAX_CHARS)} [cut]` : text;
  return `From Wikipedia, "${page.title}": ${short}`;
}
