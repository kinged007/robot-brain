import { pause } from './http';
import { clockTime, Timer, Timers } from './timers';

export const CHIMES = 3;
const CHIME_GAP_MS = 700;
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
  now?: () => number;
};

export function createAlarms({ timers, ready, chime, ringing, say, now = Date.now }: AlarmDeps) {
  let current: AbortController | null = null;
  let dismissed = false;
  let checking = false;

  return {
    /** Called every second. A timer that is due while the robot is busy waits. */
    async check(): Promise<void> {
      if (checking) return;
      checking = true;
      try {
        await timers.load();
        const due = timers.due();
        if (!due.length || !ready()) return;
        const { signal } = (current = new AbortController());
        dismissed = false;
        ringing(true);
        try {
          for (let i = 0; i < CHIMES; i++) {
            await chime(signal);
            await pause(CHIME_GAP_MS, signal);
          }
          if (!say(alarmLine(due, now()), signal)) return;
        } catch (error) {
          if (!signal.aborted) throw error;
          if (!dismissed) return;
        } finally {
          ringing(false);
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
