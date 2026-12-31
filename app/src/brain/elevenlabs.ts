import { abortable, authHeaders, BrainError, endpoint, exchange, Server } from './http';

/** A list entry whose value is an id that means nothing to the user. */
export type Choice = { value: string; label: string };

/** Low delay, half the credit cost per character of the larger models, and served over plain HTTP. */
export const ELEVENLABS_MODEL = 'eleven_flash_v2_5';

const TIMEOUT_MS = 15_000;

function getJson(fetcher: typeof fetch, server: Server, path: string, signal: AbortSignal): Promise<any> {
  const url = endpoint(server.provider, path);
  return exchange(fetcher, server, url, { headers: authHeaders(server) }, signal, TIMEOUT_MS, async (x) =>
    abortable(x.response.json(), x.signal).catch(() => null),
  );
}

const noList = (server: Server, what: string) =>
  new BrainError(`${server.provider.name} sent no ${what} list. Check the address in settings.`);

/** The models that can do text to speech, the suggested one first. */
export async function elevenLabsModels(fetcher: typeof fetch, server: Server, signal: AbortSignal): Promise<Choice[]> {
  const models = await getJson(fetcher, server, '/v1/models', signal);
  if (!Array.isArray(models)) throw noList(server, 'model');
  return models
    .filter((m) => m.can_do_text_to_speech && typeof m.model_id === 'string')
    .map((m) => ({ value: m.model_id as string, label: String(m.name || m.model_id) }))
    .sort((a, b) => Number(b.value === ELEVENLABS_MODEL) - Number(a.value === ELEVENLABS_MODEL));
}

/**
 * The free plan cannot use Voice Library voices over the API. The voice list has no field that says
 * so, therefore the category and the copy status stand in for it.
 */
const onFreePlan = (voice: any) =>
  ['premade', 'generated', 'cloned'].includes(voice.category) && !voice.sharing?.status?.startsWith('copied');

/** The voices of the account, those for the free plan first. */
export async function elevenLabsVoices(fetcher: typeof fetch, server: Server, signal: AbortSignal): Promise<Choice[]> {
  const voices: any[] = [];
  let next = '';
  do {
    const json = await getJson(fetcher, server, `/v2/voices?page_size=100${next}`, signal);
    if (!Array.isArray(json?.voices)) throw noList(server, 'voice');
    voices.push(...json.voices);
    next = json.has_more && json.next_page_token ? `&next_page_token=${encodeURIComponent(json.next_page_token)}` : '';
  } while (next);
  return voices
    .filter((v) => typeof v.voice_id === 'string')
    .map((v) => ({ value: v.voice_id as string, name: String(v.name || v.voice_id), free: onFreePlan(v) }))
    .sort((a, b) => Number(b.free) - Number(a.free) || a.name.localeCompare(b.name))
    .map(({ value, name, free }) => ({ value, label: free ? name : `${name} (may need a paid plan)` }));
}
