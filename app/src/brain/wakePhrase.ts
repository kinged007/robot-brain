/** What transcribers write for the word before the name. */
const VARIANTS: Record<string, string[]> = {
  hey: ['hey', 'hay', 'hei', 'he', 'heh', 'eh', 'a', 'hi'],
  hi: ['hi', 'high', 'hii', 'hey'],
  okay: ['okay', 'ok', 'kay'],
};

type Word = { text: string; start: number; end: number };

function words(transcript: string): Word[] {
  return Array.from(transcript.matchAll(/[\p{L}\p{M}\p{N}'’]+/gu), (m) => ({
    text: normalize(m[0]),
    start: m.index,
    end: m.index + m[0].length,
  }));
}

export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\p{M}'’]/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** The number of letters that have to be added, dropped or changed. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length];
}

/** A likely mishearing of the name, such as "Robert" for "robot". */
const similar = (word: string, name: string) =>
  (name.length >= 3 && word.startsWith(name.slice(0, 3))) || (name.length >= 5 && distance(word, name) <= 2);

const isVariant = (word: string, expected: string) => (VARIANTS[expected] ?? [expected]).includes(word);

/** The number of words that make up the phrase at `at`, or 0. `loose` also takes a mishearing after the lead. */
function matchAt(list: Word[], at: number, lead: string[], name: string, loose = false): number {
  const nameAt = (i: number) => {
    if (i >= list.length) return 0;
    if (distance(list[i].text, name) <= 1) return 1;
    if (list[i + 1] && list[i].text + list[i + 1].text === name) return 2;
    return loose && lead.length && similar(list[i].text, name) ? 1 : 0;
  };
  if (lead.every((expected, i) => list[at + i] && isVariant(list[at + i].text, expected))) {
    const length = nameAt(at + lead.length);
    if (length) return lead.length + length;
  }
  // Written as one word, such as "heyrobot".
  const joined = list[at].text;
  return lead.length === 1 && joined.endsWith(name) && isVariant(joined.slice(0, -name.length), lead[0]) ? 1 : 0;
}

/**
 * The command after the wake phrase, or null without the phrase. The name alone is accepted when
 * the whole phrase is not there.
 */
export function afterWakePhrase(transcript: string, phrase: string): string | null {
  const lead = normalize(phrase).split(' ');
  const name = lead.pop()!;
  const list = words(transcript);
  // Ordinary English, such as "what is a robot", must not be cut in the middle of a clause.
  const startsClause = (i: number) => i === 0 || /[.!?,;:…。]/.test(transcript.slice(list[i - 1].end, list[i].start));
  const find = (before: string[], exact: boolean, loose = false) => {
    for (let i = 0; i < list.length; i++) {
      if (exact && !before.every((word, j) => list[i + j]?.text === word)) continue;
      // With a mishearing of the name, "he" for "hey" would also match "I think he got it".
      if (before.length && (list[i].text === 'a' || (loose && !exact)) && !startsClause(i)) continue;
      const length = matchAt(list, i, before, name, loose);
      if (length) return { at: i, length };
    }
    return null;
  };
  const whole = find(lead, true) ?? find(lead, false) ?? find(lead, true, true) ?? find(lead, false, true);
  const match = whole ?? find([], false);
  if (!match) return null;
  if (!whole && lead.length && !startsClause(match.at)) return transcript.trim();
  let next = match.at + match.length;
  // The phrase said twice.
  for (let length; next < list.length && (length = matchAt(list, next, lead, name)); ) next += length;
  return transcript.slice(list[next - 1].end).replace(/^[^\p{L}\p{N}]+/u, '').trim();
}
