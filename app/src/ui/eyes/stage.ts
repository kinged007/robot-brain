import { createStore } from '../createStore';
import { direct, initialMemory, Input, Shot, stir } from './director';
import { pair } from './faces';
import { at } from './pose';
import type { Random } from './scenes';

/** Runs the director with one timer, and keeps the shot that is shown. */
export function createStage(now: () => number, random: Random) {
  const shot = createStore<Shot>({
    pose: at(pair(), 0.5, 0.5),
    ms: 0,
    border: null,
    asleep: false,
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
    timer = setTimeout(step, next.shot.ms);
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
