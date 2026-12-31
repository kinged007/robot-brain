import { RingBuffer } from '../ringBuffer';

const range = (from: number, to: number) => Float32Array.from({ length: to - from }, (_, i) => from + i);

test('returns the newest samples in order after wrapping around', () => {
  const ring = new RingBuffer(10);
  ring.push(range(0, 7));
  ring.push(range(7, 14));
  expect(Array.from(ring.last(10))).toEqual(Array.from(range(4, 14)));
  expect(Array.from(ring.last(3))).toEqual([11, 12, 13]);
});

test('keeps the tail of a chunk longer than the buffer', () => {
  const ring = new RingBuffer(4);
  ring.push(range(0, 3));
  ring.push(range(3, 13));
  expect(Array.from(ring.last(9))).toEqual([9, 10, 11, 12]);
});

test('returns only what was written', () => {
  const ring = new RingBuffer(8);
  ring.push(range(0, 2));
  expect(Array.from(ring.last(8))).toEqual([0, 1]);
});
