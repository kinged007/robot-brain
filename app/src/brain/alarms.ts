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
  say(line: string, signal: AbortSignal): void;
  now?: () => number;
};

export function createAlarms({ timers, ready, chime, say, now = Date.now }: AlarmDeps) {
  let ringing: AbortController | null = null;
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
        const line = alarmLine(due, now());
        // Removed first, so that a restart during the ringing does not repeat it.
        timers.remove(due.map((t) => t.id));
        const { signal } = (ringing = new AbortController());
        try {
          for (let i = 0; i < CHIMES; i++) {
            await chime(signal);
            await pause(CHIME_GAP_MS, signal);
          }
          say(line, signal);
        } catch (error) {
          if (!signal.aborted) throw error;
        }
      } finally {
        checking = false;
      }
    },
    /** A tap or the wake word. Also stops the line, because it has the same signal. */
    stop(): void {
      ringing?.abort();
      ringing = null;
    },
  };
}
