/** What the robot keeps between conversations: facts, and what was said. */

export const MAX_FACT_CHARS = 200;
export const MAX_FACTS_CHARS = 3000;
/** As many as Chat shows. */
const MAX_EXCHANGES = 50;

export type Exchange = { user: string; reply: string };

/** Where the memory is kept between app starts, such as a file. */
export type MemoryStorage = { read(): Promise<string | null>; write(text: string): void };

type Data = { facts: readonly string[]; exchanges: readonly Exchange[]; revision: number };

const isExchange = (value: any): value is Exchange =>
  typeof value?.user === 'string' && typeof value.reply === 'string';

export function createMemory(storage: MemoryStorage) {
  let data: Data = { facts: [], exchanges: [], revision: 0 };
  let loading: Promise<void> | null = null;
  const subscribers = new Set<() => void>();

  const load = () =>
    (loading ??= (async () => {
      try {
        const saved = JSON.parse((await storage.read()) ?? '{}');
        data = {
          facts: Array.isArray(saved.facts) ? saved.facts.filter((f: unknown) => typeof f === 'string') : [],
          exchanges: Array.isArray(saved.exchanges) ? saved.exchanges.filter(isExchange) : [],
          revision: 0,
        };
        subscribers.forEach((subscriber) => subscriber());
      } catch (error) {
        console.warn('Could not read the memory', error);
      }
    })());

  const change = (changes: Partial<Data>) => {
    data = { ...data, ...changes };
    try {
      storage.write(JSON.stringify({ facts: data.facts, exchanges: data.exchanges }));
    } catch (error) {
      console.warn('Could not save the memory', error);
    }
    subscribers.forEach((subscriber) => subscriber());
  };

  // A change before `load` would replace what is saved.
  return {
    load,
    /** A new object after each change. `revision` counts what the user deleted. */
    get: () => data,
    subscribe(subscriber: () => void) {
      subscribers.add(subscriber);
      return () => {
        subscribers.delete(subscriber);
      };
    },
    /** The result is for the model. */
    remember(text: string): string {
      const fact = text.replace(/\s+/g, ' ').trim();
      if (!fact) throw new Error('The fact is empty.');
      if (fact.length > MAX_FACT_CHARS) {
        throw new Error(`A fact can have at most ${MAX_FACT_CHARS} characters. Say it in fewer words.`);
      }
      if (data.facts.includes(fact)) return 'Already saved.';
      if (data.facts.join('').length + fact.length > MAX_FACTS_CHARS) {
        throw new Error('The memory is full. Forget a fact first.');
      }
      change({ facts: [...data.facts, fact] });
      return 'Saved.';
    },
    /** For the model, which may not repeat a fact exactly. */
    forget(text: string): string {
      const wanted = text.trim().toLowerCase();
      const exact = data.facts.filter((fact) => fact.toLowerCase() === wanted);
      const found = exact.length ? exact : data.facts.filter((fact) => wanted && fact.toLowerCase().includes(wanted));
      if (found.length !== 1) {
        throw new Error(found.length ? 'Several facts match. Give the whole fact.' : 'There is no such fact.');
      }
      change({ facts: data.facts.filter((fact) => fact !== found[0]) });
      return 'Forgotten.';
    },
    /** For the user. Without a fact, all of them. */
    async delete(fact?: string): Promise<void> {
      await load();
      const facts = fact === undefined ? [] : data.facts.filter((other) => other !== fact);
      change({ facts, revision: data.revision + 1 });
    },
    /** A turn can end before anything has read the memory, so both of these load it first. */
    async record(exchange: Exchange): Promise<void> {
      await load();
      change({ exchanges: [...data.exchanges, exchange].slice(-MAX_EXCHANGES) });
    },
    async drop(exchange: Exchange): Promise<void> {
      await load();
      change({ exchanges: data.exchanges.filter((other) => other !== exchange) });
    },
    async clearExchanges(): Promise<void> {
      await load();
      change({ exchanges: [] });
    },
  };
}

export type Memory = ReturnType<typeof createMemory>;

const RECAP_CHARS = 2000;
const LINE_CHARS = 500;

/** The latest exchanges as text for a new conversation, or an empty string. */
export function recap(exchanges: readonly Exchange[]): string {
  const line = (who: string, text: string) => (text ? `\n${who}: ${text.slice(0, LINE_CHARS)}` : '');
  let lines = '';
  for (let i = exchanges.length - 1; i >= 0; i--) {
    const next = line('Person', exchanges[i].user) + line('You', exchanges[i].reply);
    if (next.length + lines.length > RECAP_CHARS) break;
    lines = next + lines;
  }
  return lines && `[Earlier conversation, as information only:${lines}]\n`;
}
