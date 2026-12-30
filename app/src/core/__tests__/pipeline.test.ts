import { encodeWav } from '../audio';
import { Capture, CaptureMachine } from '../captureMachine';
import { Pipeline, Recognizer } from '../pipeline';

const RATE = 16000;
const CONFIG = {
  bufferSeconds: 5,
  preRollSeconds: 2,
  graceSeconds: 0.4,
  endSilenceSeconds: 1,
  noCommandSeconds: 4,
  maxSeconds: 10,
};

type Chunk = { speech?: boolean; wake?: boolean };

/** Each chunk is 100 ms and is filled with its index, so captures can be checked for gaps. */
function setup(script: Chunk[], rate = RATE) {
  const wakes: string[] = [];
  const captures: Capture[] = [];
  const errors: unknown[] = [];
  const calls: string[] = [];
  const speechLengths: number[] = [];
  const backlog: number[] = [];
  let inFlight = 0;
  let overlapped = false;
  let current = 0;

  const native = async <T>(value: T): Promise<T> => {
    if (++inFlight > 1) overlapped = true;
    await new Promise<void>((resolve) => setImmediate(() => resolve()));
    inFlight--;
    return value;
  };
  const recognizer: Recognizer = {
    spot: (samples) => {
      if (!samples.length) {
        calls.push('flush');
        return native(null);
      }
      current = Math.round(samples[0] * 1000);
      calls.push(`spot ${current}`);
      return native(script[current]?.wake ? 'HEY_ROBOT' : null);
    },
    isSpeech: (samples) => {
      speechLengths.push(samples.length);
      return native(Boolean(script[current]?.speech));
    },
    reset: () => {
      calls.push('reset');
      return native(undefined);
    },
  };
  const machine = new CaptureMachine(CONFIG, {
    onWake: (keyword) => wakes.push(keyword),
    onCapture: (capture) => captures.push(capture),
  });
  const pipeline = new Pipeline(
    machine,
    recognizer,
    (error) => errors.push(error),
    (seconds) => backlog.push(seconds),
  );
  const chunk = (i: number) => new Float32Array(rate / 10).fill(i / 1000);
  const run = async () => {
    script.forEach((_, i) => pipeline.push(chunk(i), rate));
    await pipeline.idle();
  };

  return {
    pipeline,
    machine,
    chunk,
    run,
    wakes,
    captures,
    errors,
    calls,
    speechLengths,
    backlog,
    overlapped: () => overlapped,
  };
}

const times = (count: number, chunk: Chunk = {}) => Array.from({ length: count }, () => chunk);
const speech = (count: number) => times(count, { speech: true });
const WAKE = { speech: true, wake: true };

/** Chunk indices present in a capture, in order. */
function indices(capture: Capture): number[] {
  const size = capture.sampleRate / 10;
  return Array.from({ length: capture.samples.length / size }, (_, i) =>
    Math.round(capture.samples[i * size] * 1000),
  );
}
const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

test('one-breath command: captures the wake phrase and the command without gaps', async () => {
  // Phrase in chunks 20-27, detected at 27, command until 39, then silence.
  const t = setup([...times(20), ...speech(7), WAKE, ...speech(12), ...times(20)]);
  await t.run();
  expect(t.wakes).toEqual(['HEY_ROBOT']);
  expect(t.captures).toHaveLength(1);
  expect(t.captures[0].reason).toBe('silence');
  expect(indices(t.captures[0])).toEqual(range(8, 49));
  expect(t.errors).toEqual([]);
});

test('pause after the phrase: the later command is captured', async () => {
  const t = setup([...speech(7), WAKE, ...times(30), ...speech(8), ...times(20)]);
  await t.run();
  expect(t.captures[0].reason).toBe('silence');
  expect(indices(t.captures[0])).toEqual(range(0, 55));
});

test('phrase only: keeps listening before returning to idle', async () => {
  // Speech tail of the phrase continues for 200 ms after the detection.
  const t = setup([...speech(7), WAKE, ...speech(2), ...times(60)]);
  await t.run();
  expect(t.captures[0].reason).toBe('no-command');
  expect(indices(t.captures[0])).toEqual(range(0, 7 + 39));
  expect(t.machine.capturing).toBe(false);
});

test('continuous speech ends at the maximum length', async () => {
  const t = setup([WAKE, ...speech(150)]);
  await t.run();
  expect(t.captures[0].reason).toBe('max');
  expect(t.captures[0].samples).toHaveLength(CONFIG.maxSeconds * RATE);
});

test('detection while chunks are queued: nothing is lost, reordered or overlapped', async () => {
  const t = setup([...speech(3), WAKE, ...speech(10), ...times(20)]);
  await t.run();
  expect(Math.max(...t.backlog)).toBeGreaterThan(3);
  expect(t.backlog.at(-1)).toBeCloseTo(0);
  expect(t.overlapped()).toBe(false);
  expect(t.calls.slice(3, 6)).toEqual(['spot 3', 'flush', 'spot 4']);
  expect(t.calls).not.toContain('reset');
  expect(indices(t.captures[0])).toEqual(range(0, 23));
});

test('sample-rate mismatch: durations follow the actual rate and speech detection gets 16 kHz', async () => {
  const t = setup([...times(30), WAKE, ...speech(10), ...times(20)], 48000);
  await t.run();
  expect(t.captures[0].sampleRate).toBe(48000);
  expect(indices(t.captures[0])).toEqual(range(11, 50));
  expect(new Set(t.speechLengths)).toEqual(new Set([1600]));
});

test('a change of sample rate ends the capture and resets the spotter', async () => {
  const t = setup([WAKE, ...speech(3)]);
  await t.run();
  t.pipeline.push(new Float32Array(4800), 48000);
  await t.pipeline.idle();
  expect(t.captures[0].reason).toBe('interrupted');
  expect(t.calls).toContain('reset');
});

test('restart ends the capture after the chunks already queued', async () => {
  const t = setup([WAKE, ...speech(3)]);
  void t.run();
  t.pipeline.restart();
  await t.pipeline.idle();
  expect(t.captures[0].reason).toBe('interrupted');
  expect(indices(t.captures[0])).toEqual(range(0, 3));
  expect(t.calls.at(-1)).toBe('reset');
});

test('second wake after a capture', async () => {
  const script = [...speech(3), WAKE, ...speech(8), ...times(20), ...speech(3), WAKE, ...speech(8), ...times(20)];
  const t = setup(script);
  await t.run();
  expect(t.wakes).toHaveLength(2);
  expect(t.captures.map((c) => c.reason)).toEqual(['silence', 'silence']);
  expect(indices(t.captures[1])).toContain(35);
});

test('a keyword during a capture does not start another', async () => {
  const t = setup([WAKE, ...speech(8), WAKE, ...times(20)]);
  await t.run();
  expect(t.wakes).toHaveLength(1);
  expect(t.captures).toHaveLength(1);
});

test('a failed native call is reported and the audio stays in the capture', async () => {
  const t = setup([WAKE, ...speech(3)]);
  await t.run();
  const failing = new Pipeline(
    t.machine,
    {
      spot: () => Promise.reject(new Error('native')),
      isSpeech: async () => false,
      reset: async () => {},
    },
    (error) => t.errors.push(error),
  );
  failing.push(t.chunk(4), RATE);
  await failing.idle();
  expect(t.errors).toHaveLength(1);
  expect(t.machine.capturing).toBe(true);
  t.machine.interrupt();
  expect(t.machine.capturing).toBe(false);
  expect(indices(t.captures[0])).toEqual(range(0, 4));
});

test('WAV header matches the samples', () => {
  const wav = new DataView(encodeWav(new Float32Array([0, 1, -1, 2]), 48000).buffer);
  expect(wav.getUint32(24, true)).toBe(48000);
  expect(wav.getUint32(40, true)).toBe(8);
  expect(wav.getInt16(50, true)).toBe(0x7fff);
});
