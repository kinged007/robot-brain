import { authHeaders, Choice, endpoint, exchange, getJson, noList, Server } from './http';

/** The voice is what Deepgram calls the model. This is the family of the voices offered. */
export const DEEPGRAM_MODEL = 'aura-2';
export const DEEPGRAM_VOICE = 'aura-2-thalia-en';

/** The voice list answers any key, so the key is checked on its own. */
export function checkDeepgramKey(fetcher: typeof fetch, server: Server, signal: AbortSignal): Promise<void> {
  const url = endpoint(server.provider, '/v1/auth/token');
  return exchange(fetcher, server, url, { headers: authHeaders(server) }, signal, 15_000, async () => {});
}

const capitalized = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);

/** The default voice first, then the English voices. */
export async function deepgramVoices(fetcher: typeof fetch, server: Server, signal: AbortSignal): Promise<Choice[]> {
  const json = await getJson(fetcher, server, '/v1/models', signal);
  if (!Array.isArray(json?.tts)) throw noList(server, 'voice');
  const voices = new Map<string, { label: string; rank: number }>();
  for (const { canonical_name: value, name, architecture, languages, metadata } of json.tts) {
    if (architecture !== DEEPGRAM_MODEL || typeof value !== 'string') continue;
    const gender = ['feminine', 'masculine'].find((tag) => metadata?.tags?.includes(tag));
    const label = [capitalized(String(metadata?.display_name || name || value)), metadata?.accent || languages?.[0], gender]
      .filter(Boolean)
      .join(', ');
    const english = languages?.some((language: string) => language.startsWith('en'));
    voices.set(value, { label, rank: value === DEEPGRAM_VOICE ? 0 : english ? 1 : 2 });
  }
  return [...voices]
    .sort(([, a], [, b]) => a.rank - b.rank || a.label.localeCompare(b.label))
    .map(([value, { label }]) => ({ value, label }));
}
