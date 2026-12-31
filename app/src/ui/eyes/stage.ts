import { createStore } from '../createStore';
import { direct, initialMemory, Input, Shot, stir } from './director';
import { pair } from './faces';
import type { Random } from './scenes';

/** Runs the director with one timer, and keeps the shot that is shown. */
export function createStage(now: () => number, random: Random) {
  const shot = createStore<Shot>({
    face: pair(),
    gaze: { x: 0, y: 0 },
    ms: 0,
    move: 0,
    blink: 0,
    slowBlink: false,
    wait: 0,
    border: null,
    asleep: false,
    faded: false,
    settled: false,
  });
  let memory = initialMemory(now());
  let input: Input | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const step = () => {
    clearTimeout(timer);
    if (!input) return;
    const next = direct(memory, input, now(), random);
    memory = next.memory;
    shot.set(next.shot);
    timer = setTimeout(step, next.shot.wait);
  };

  return {
    subscribe: shot.subscribe,
    get: shot.get,
    update(next: Input) {
      input = next;
      step();
    },
    /** Returns whether the touch woke it. */
    touch(): boolean {
      const { asleep } = memory;
      memory = stir(memory, now());
      step();
      return asleep;
    },
    stop() {
      clearTimeout(timer);
    },
  };
}
