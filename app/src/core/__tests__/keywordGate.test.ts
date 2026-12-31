import { CaptureMachine, Capture } from '../captureMachine';
import { KeywordGate } from '../keywordGate';
import { Pipeline, Recognizer } from '../pipeline';

const RATE = 16000;
const QUIET = 10;
const LOUD = 1000;

/** A chunk of constant level, in 16-bit units. */
const chunk = (level: number, ms = 100, rate = RATE) =>
  new Float32Array((rate * ms) / 1000).fill(level / 32768);

const times = (count: number, level: number) => Array.from({ length: count }, () => level);

/** The indices of the chunks before which the stream restarts. */
function restarts(levels: number[], ms = 100): number[] {
  const gate = new KeywordGate();
  return levels.flatMap((level, i) => (gate.add(chunk(level, ms), RATE) ? [i] : []));
}

test('restarts when the level rises after quiet', () => {
  expect(restarts([...times(20, QUIET), LOUD])).toEqual([20]);
});

test('does not restart again inside a phrase, or after a pause of 0.5 s', () => {
  expect(restarts([...times(10, QUIET), LOUD, LOUD, ...times(4, QUIET), LOUD])).toEqual([10]);
});

test('restarts again after a longer pause', () => {
  expect(restarts([...times(10, QUIET), LOUD, ...times(5, QUIET), LOUD])).toEqual([10, 16]);
});

test('steady loud noise does not restart, and the floor covers only 3 s', () => {
  expect(restarts(times(100, 5000))).toEqual([]);
  // After 3 s of loud noise, the earlier quiet no longer counts.
  const noise = [...times(10, QUIET), ...times(40, 5000), 6000];
  expect(restarts(noise)).toEqual([10]);
});

test('the level must be above twice the floor plus 3', () => {
  expect(restarts([...times(10, 100), 203])).toEqual([]);
  expect(restarts([...times(10, 100), 204])).toEqual([10]);
});

test('counts time, not chunks', () => {
  // 0.5 s and 0.52 s of quiet between two sounds, in chunks of 20 ms.
  expect(restarts([...times(50, QUIET), LOUD, ...times(24, QUIET), LOUD], 20)).toEqual([50]);
  expect(restarts([...times(50, QUIET), LOUD, ...times(25, QUIET), LOUD], 20)).toEqual([50, 76]);
});

test('replays exactly the last 300 ms, whatever the chunk sizes', () => {
  const gate = new KeywordGate();
  [130, 70, 160, 40].forEach((ms, i) => expect(gate.add(chunk(QUIET + i, ms), RATE)).toBeNull());
  const before = gate.add(chunk(LOUD), RATE)!;
  expect(before).toHaveLength(0.3 * RATE);
  const levels = [...before].map((s) => Math.round(s * 32768));
  // 30 ms of the first chunk, then the others, in order.
  expect(levels).toEqual([
    ...times(0.03 * RATE, QUIET),
    ...times(0.07 * RATE, QUIET + 1),
    ...times(0.16 * RATE, QUIET + 2),
    ...times(0.04 * RATE, QUIET + 3),
  ]);
});

/** Chunk `i` has the level `level` plus `i`, so that the audio of each call can be identified. */
function setup({ failRestart = false, wakeOn = [] as number[][] } = {}) {
  const calls: (string | number[])[] = [];
  const captures: Capture[] = [];
  const errors: unknown[] = [];
  const ids = (samples: Float32Array, size = 1600) =>
    Array.from({ length: samples.length / size }, (_, i) => Math.round(samples[i * size] * 32768) % 100);
  const recognizer: Recognizer = {
    spot: async (samples) => {
      if (!samples.length) return null;
      const heard = ids(samples);
      calls.push(heard);
      return wakeOn.some((w) => String(w) === String(heard)) ? 'HEY_ROBOT' : null;
    },
    isSpeech: async (samples) => samples[0] * 32768 > 500,
    restartSpotter: async () => {
      calls.push('restart');
      if (failRestart) throw new Error('native');
    },
    reset: async () => void calls.push('reset'),
  };
  const machine = new CaptureMachine(
    { bufferSeconds: 5, preRollSeconds: 2, graceSeconds: 0.4, endSilenceSeconds: 1, longSpeechSeconds: 6, longEndSilenceSeconds: 2.5, noCommandSeconds: 4, maxSeconds: 10 },
    {
      onWake: () => {},
      onFollowUp: () => {},
      onWindow: () => {},
      onCapture: (c) => captures.push(c),
      onEnd: () => {},
    },
  );
  const pipeline = new Pipeline(machine, recognizer, (e) => errors.push(e));
  let next = 0;
  const push = async (levels: number[]) => {
    levels.forEach((level) => pipeline.push(chunk(level + next++), RATE));
    await pipeline.idle();
  };
  return { pipeline, machine, calls, captures, errors, push, ids };
}

test('spots the replayed audio and the chunk in one call after the restart', async () => {
  const t = setup();
  await t.push([...times(5, 100), 1000]);
  expect(t.calls).toEqual([[0], [1], [2], [3], [4], 'restart', [2, 3, 4, 5]]);
});

test('a keyword in the replayed call wakes', async () => {
  const t = setup({ wakeOn: [[2, 3, 4, 5]] });
  await t.push([...times(5, 100), 1000]);
  expect(t.machine.capturing).toBe(true);
});

test('a restart does not interrupt an open capture or add audio to it twice', async () => {
  const t = setup({ wakeOn: [[1]] });
  await t.push([100, 100, ...times(6, 100), 1000, ...times(15, 100)]);
  expect(t.calls.filter((c) => c === 'restart')).toHaveLength(1);
  expect(t.calls).not.toContain('reset');
  const capture = t.captures.at(-1)!;
  expect(capture.reason).toBe('silence');
  const heard = t.ids(capture.samples);
  expect(heard).toEqual(heard.map((_, i) => i));
});

test.each([
  ['a restarted audio stream', (t: ReturnType<typeof setup>) => t.pipeline.restart()],
  ['a new sample rate', (t: ReturnType<typeof setup>) => t.pipeline.push(chunk(100, 100, 48000), 48000)],
])('replays nothing from before %s', async (_, reset) => {
  const t = setup();
  await t.push(times(5, 100));
  reset(t);
  await t.pipeline.idle();
  t.calls.length = 0;
  // Back at the first rate, which is a reset too in the second case.
  await t.push([100, 1000]);
  expect(t.calls.filter((c) => Array.isArray(c))).toEqual([[5], [5, 6]]);
});

test('a failed restart is reported, and the chunk is still spotted', async () => {
  const t = setup({ failRestart: true });
  await t.push([...times(5, 100), 1000]);
  expect(t.errors).toHaveLength(1);
  expect(t.calls.slice(-2)).toEqual(['restart', [5]]);
});
