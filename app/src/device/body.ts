import type { Body } from '../brain/types';

const CM_PER_SECOND = 20;
const DEGREES_PER_SECOND = 90;
const SIMULATED = '(simulated, there is no robot body yet)';

const duration = (amount: number, perSecond: number) =>
  Math.min(6000, Math.max(500, (Math.abs(amount) / perSecond) * 1000));

/** Stands in for the robot hardware. `onAction` reports the running action, or null when done. */
export function createSimulatedBody(onAction: (action: string | null) => void): Body {
  let interrupt: (() => void) | null = null;

  function run(action: string, ms: number, done: string, signal: AbortSignal): Promise<string> {
    interrupt?.();
    const stopped = `Stopped before finishing ${SIMULATED}`;
    if (signal.aborted) return Promise.resolve(stopped);
    onAction(`simulated: ${action}`);
    return new Promise((resolve) => {
      const finish = (result: string) => {
        clearTimeout(timer);
        signal.removeEventListener('abort', abort);
        interrupt = null;
        onAction(null);
        resolve(result);
      };
      const abort = () => finish(stopped);
      const timer = setTimeout(() => finish(`${done} ${SIMULATED}`), ms);
      signal.addEventListener('abort', abort);
      interrupt = abort;
    });
  }

  return {
    move(centimeters, signal) {
      const direction = centimeters < 0 ? 'backward' : 'forward';
      const distance = `${direction} ${Math.abs(centimeters)}`;
      return run(
        `move ${distance}`,
        duration(centimeters, CM_PER_SECOND),
        `Moved ${distance} cm`,
        signal,
      );
    },
    turn(degrees, signal) {
      const angle = `${degrees < 0 ? 'left' : 'right'} ${Math.abs(degrees)}`;
      return run(
        `turn ${angle}`,
        duration(degrees, DEGREES_PER_SECOND),
        `Turned ${angle} degrees`,
        signal,
      );
    },
    async stop() {
      interrupt?.();
    },
  };
}
