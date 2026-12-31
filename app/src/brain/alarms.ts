import { pause } from './http';
import { clockTime, Timer, Timers } from './timers';

export const CHIMES = 3;
const CHIME_GAP_MS = 700;
/** The brain can refuse for a moment, such as while it transcribes a follow-up. */
const SAY_TRIES = 10;
const SAY_GAP_MS = 1000;
/** A timer this late was missed, so its time is said. */
const LATE_MS = 60_000;

export function alarmLine(due: readonly Timer[], now: number): string {
  return due
    .map(({ at, text }) => {
      const late = now - at > LATE_MS ? `, from ${clockTime(at, now)}` : '';
      return text ? `Reminder${late}: ${text}.` : `Your timer${late} is up.`;
    })
    .join(' ');
}

export type AlarmDeps = {
  timers: Timers;
  /** Whether the robot is idle and can be heard. */
  ready(): boolean;
  /** Rings once. `signal` aborts when the ringing is stopped. */
  chime(signal: AbortSignal): Promise<void>;
  ringing(on: boolean): void;
  /** False when the robot cannot speak now. */
  say(line: string, signal: AbortSignal): boolean;
  /** Puts the line on the screen when it cannot be spoken. */
  show(line: string): void;
  now?: () => number;
};

export function createAlarms({ timers, ready, chime, ringing, say, show, now = Date.now }: AlarmDeps) {
  let current: AbortController | null = null;
  let dismissed = false;
  let checking = false;
  /** Shown and not spoken. They stay in the file, so that the next start announces them. */
  const given = new Set<string>();
  // With the time, because the number of a cancelled timer is used again.
  const key = ({ id, at }: Timer) => `${id}:${at}`;

  async function speak(line: string, signal: AbortSignal): Promise<boolean> {
    for (let tries = 0; tries < SAY_TRIES; ) {
      if (ready()) {
        if (say(line, signal)) return true;
        tries++;
      }
      await pause(SAY_GAP_MS, signal);
    }
    return false;
  }

  return {
    /** Called every second. A timer that is due while the robot is busy waits. */
    async check(): Promise<void> {
      if (checking) return;
      checking = true;
      try {
        await timers.load();
        const due = timers.due().filter((t) => !given.has(key(t)));
        if (!due.length || !ready()) return;
        const { signal } = (current = new AbortController());
        dismissed = false;
        ringing(true);
        let spoken = false;
        try {
          for (let i = 0; i < CHIMES; i++) {
            await chime(signal);
            await pause(CHIME_GAP_MS, signal);
          }
          spoken = await speak(alarmLine(due, now()), signal);
        } catch {
          // A tap or the wake word ends it. Leaving the app keeps the timer for later.
          if (signal.aborted && !dismissed) return;
          spoken = signal.aborted;
        } finally {
          ringing(false);
        }
        if (!spoken) {
          due.forEach((t) => given.add(key(t)));
          show(alarmLine(due, now()));
          return;
        }
        timers.remove(due.map((t) => t.id));
      } finally {
        checking = false;
      }
    },
    /** `dismiss`: the person stopped it with a tap or the wake word. Also stops the spoken line. */
    stop(dismiss = true): void {
      dismissed = dismiss;
      current?.abort();
    },
  };
}
