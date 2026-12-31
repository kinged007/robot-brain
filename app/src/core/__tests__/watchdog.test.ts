import { audioMissing } from '../watchdog';

test('reports missing audio on an on-time check', () => {
  expect(audioMissing(10_000, 9_500, 9_000)).toBe(true);
  expect(audioMissing(10_000, 9_500, 9_200)).toBe(false);
});

test('a stalled thread does not count as missing audio', () => {
  expect(audioMissing(10_000, 8_000, 8_000)).toBe(false);
  // The queued buffers are delivered before the next check.
  expect(audioMissing(10_500, 10_000, 10_001)).toBe(false);
  // Still nothing at the next on-time check.
  expect(audioMissing(10_500, 10_000, 8_000)).toBe(true);
});
