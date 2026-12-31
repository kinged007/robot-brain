import { createSimulatedBody } from '../body';

beforeEach(() => {
  jest.useFakeTimers();
});

test('takes time, says it is simulated and reports the action', async () => {
  const actions: (string | null)[] = [];
  const body = createSimulatedBody((action) => actions.push(action));
  const result = body.turn(-90, new AbortController().signal);
  await jest.advanceTimersByTimeAsync(1000);
  await expect(result).resolves.toBe('Turned left 90 degrees (simulated, there is no robot body yet)');
  expect(actions).toEqual(['simulated: turn left 90', null]);
});

test('stops on abort and on stop', async () => {
  const body = createSimulatedBody(() => {});
  const controller = new AbortController();
  const aborted = body.move(100, controller.signal);
  controller.abort();
  await expect(aborted).resolves.toContain('Stopped');
  const stopped = body.move(100, new AbortController().signal);
  await body.stop();
  await expect(stopped).resolves.toContain('Stopped');
  expect(jest.getTimerCount()).toBe(0);
});
