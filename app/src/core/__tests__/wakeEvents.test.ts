import { encodeWav } from '../audio';
import { WakeEvents } from '../wakeEvents';

test('numbers each wake and hands the WAV to every subscriber', () => {
  const errors: unknown[] = [];
  const events = new WakeEvents((error) => errors.push(error));
  const seen: [string, number][] = [];
  events.subscribe({
    onWake: () => {
      throw new Error('broken subscriber');
    },
    onCapture: () => {},
  });
  const unsubscribe = events.subscribe({
    onWake: (id) => seen.push(['wake', id]),
    onCapture: (id) => seen.push(['capture', id]),
  });
  const samples = new Float32Array([0, 0.5]);

  events.wake();
  expect(events.capture(samples, 16000)).toEqual(encodeWav(samples, 16000));
  events.capture(samples, 16000);
  events.wake();
  unsubscribe();
  events.wake();

  expect(seen).toEqual([
    ['wake', 1],
    ['capture', 1],
    ['capture', 1],
    ['wake', 2],
  ]);
  expect(errors).toHaveLength(3);
});
