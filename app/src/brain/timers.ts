/** Timers and reminders, kept in a file so that they survive a restart. */

export type Timer = { id: number; at: number; text: string };

export const MAX_TIMERS = 20;
const MAX_TEXT = 200;
const MAX_AHEAD_MS = 366 * 24 * 3_600_000;

export type TimerFile = { read(): Promise<string | null>; write(text: string): void };

function parse(text: string | null): Timer[] {
  try {
    const value = JSON.parse(text ?? '[]');
    if (!Array.isArray(value)) return [];
    return value.filter(
      (t) => Number.isInteger(t?.id) && Number.isFinite(t?.at) && typeof t?.text === 'string',
    );
  } catch {
    return [];
  }
}

export function createTimers(file: TimerFile, now: () => number = Date.now) {
  let timers: Timer[] = [];
  let loading: Promise<void> | null = null;

  const save = (next: Timer[]) => {
    timers = next.sort((a, b) => a.at - b.at);
    file.write(JSON.stringify(timers));
  };

  return {
    load(): Promise<void> {
      loading ??= file.read().then(
        (text) => void (timers = parse(text)),
        () => {},
      );
      return loading;
    },
    list: (): readonly Timer[] => timers,
    add(at: number, text: string): Timer {
      if (timers.length >= MAX_TIMERS) throw new Error(`There are already ${MAX_TIMERS} timers. Cancel one first.`);
      if (!(at > now() && at - now() <= MAX_AHEAD_MS)) throw new Error('The time must be in the next year.');
      const timer = { id: Math.max(0, ...timers.map((t) => t.id)) + 1, at, text: text.trim().slice(0, MAX_TEXT) };
      save([...timers, timer]);
      return timer;
    },
    remove(ids: number[]): void {
      save(timers.filter((t) => !ids.includes(t.id)));
    },
    due: (): Timer[] => timers.filter((t) => t.at <= now()),
  };
}

export type Timers = ReturnType<typeof createTimers>;

const two = (value: number) => String(value).padStart(2, '0');

/** The local time, with the date when it is not today. */
export function clockTime(at: number, now = Date.now()): string {
  const date = new Date(at);
  const time = `${two(date.getHours())}:${two(date.getMinutes())}`;
  if (date.toDateString() === new Date(now).toDateString()) return time;
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${time}`;
}

/** `HH:MM` is the next such time. `YYYY-MM-DD HH:MM` is that day. Null for anything else. */
export function parseTime(value: string, now = Date.now()): number | null {
  const match = /^(?:(\d{4})-(\d\d)-(\d\d)[ T])?(\d{1,2}):(\d\d)(?::\d\d)?$/.exec(value.trim());
  if (!match) return null;
  const [, year, month, day, hours, minutes] = match;
  if (Number(hours) > 23 || Number(minutes) > 59) return null;
  const date = new Date(now);
  if (year) date.setFullYear(Number(year), Number(month) - 1, Number(day));
  date.setHours(Number(hours), Number(minutes), 0, 0);
  if (!year && date.getTime() <= now) date.setDate(date.getDate() + 1);
  return date.getTime();
}

const listed = (timers: readonly Timer[], now: number) =>
  timers.map((t) => `${t.id}: ${clockTime(t.at, now)}${t.text ? ` "${t.text}"` : ''}`).join('; ');

const LIMIT = 'It rings only while this app is open. A missed one is announced when the app starts again. Tell the person this.';

export function runTimer(timers: Timers, input: Record<string, unknown>, now = Date.now()): string {
  const { action, minutes, at, id } = input;
  const text = typeof input.text === 'string' ? input.text : '';
  if (action === 'list') {
    return timers.list().length ? `Timers: ${listed(timers.list(), now)}.` : 'No timers are set.';
  }
  if (action === 'cancel') {
    const all = timers.list();
    const wanted = text.trim().toLowerCase();
    const chosen =
      id != null
        ? all.filter((t) => t.id === Number(id))
        : wanted === 'all'
          ? all
          : wanted
            ? all.filter((t) => t.text.toLowerCase().includes(wanted))
            : all.length === 1
              ? all
              : [];
    if (!chosen.length) {
      return all.length ? `Nothing was cancelled. Say which one: ${listed(all, now)}.` : 'No timers are set.';
    }
    const content = `Cancelled: ${listed(chosen, now)}.`;
    timers.remove(chosen.map((t) => t.id));
    return content;
  }
  if (action !== 'set') throw new Error('action must be set, list or cancel.');
  let time: number | null = null;
  if (minutes != null) {
    const amount = Number(minutes);
    if (!(amount > 0)) throw new Error('minutes must be a positive number.');
    time = now + amount * 60_000;
  } else if (typeof at === 'string') time = parseTime(at, now);
  if (time === null) throw new Error('Give minutes, or at as "HH:MM" or "YYYY-MM-DD HH:MM".');
  const timer = timers.add(time, text);
  return `Set timer ${timer.id} for ${clockTime(timer.at, now)}. ${LIMIT}`;
}
