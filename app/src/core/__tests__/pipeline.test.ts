import { encodeWav } from '../audio';
import { CAPTURE_CONFIG } from '../../defaults';
import { Capture, CaptureMachine } from '../captureMachine';
import { Pipeline, Recognizer } from '../pipeline';

const RATE = 16000;
const CONFIG = {
  bufferSeconds: 5,
  preRollSeconds: 2,
  graceSeconds: 0.4,
  endSilenceSeconds: 1,
  longSpeechSeconds: 6,
  longEndSilenceSeconds: 2.5,
  noCommandSeconds: 4,
  maxSeconds: 10,
};

type Chunk = { speech?: boolean; wake?: boolean; flushWake?: boolean };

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
  let ends = 0;
  let flushWake = false;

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
        const keyword = flushWake ? 'HI_ROBOT' : null;
        flushWake = false;
        return native(keyword);
      }
      // A restarted stream also gets earlier audio, so the last sample names the chunk.
      current = Math.round(samples[samples.length - 1] * 1000);
      calls.push(`spot ${current}`);
      flushWake = Boolean(script[current]?.flushWake);
      return native(script[current]?.wake ? 'HEY_ROBOT' : null);
    },
    isSpeech: (samples) => {
      speechLengths.push(samples.length);
      return native(Boolean(script[current]?.speech));
    },
    restartSpotter: () => native(undefined),
    reset: () => {
      calls.push('reset');
      return native(undefined);
    },
  };
  const machine = new CaptureMachine(CONFIG, {
    onFollowUp: () => {},
    onWindow: () => {},
    onWake: (keyword) => wakes.push(keyword),
    onCapture: (capture) => captures.push(capture),
    onEnd: () => ends++,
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
    ends: () => ends,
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

test('phrase, 2 s pause, command: handed over at the pause and again with the command', async () => {
  const t = setup([...speech(7), WAKE, ...times(20), ...speech(8), ...times(20)]);
  await t.run();
  expect(t.captures.map((c) => c.reason)).toEqual(['pause', 'silence']);
  expect(indices(t.captures[0])).toEqual(range(0, 17));
  expect(indices(t.captures[1])).toEqual(range(0, 45));
  expect(t.ends()).toBe(1);
});

test('phrase only: keeps listening before returning to idle', async () => {
  // Speech tail of the phrase continues for 200 ms after the detection.
  const t = setup([...speech(7), WAKE, ...speech(2), ...times(60)]);
  for (let i = 0; i < 7 + 39; i++) t.pipeline.push(t.chunk(i), RATE);
  await t.pipeline.idle();
  expect(t.machine.capturing).toBe(true);
  t.pipeline.push(t.chunk(46), RATE);
  await t.pipeline.idle();
  expect(t.machine.capturing).toBe(false);
  expect(t.captures.map((c) => c.reason)).toEqual(['pause']);
  expect(t.ends()).toBe(1);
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

test('a wake during a capture ends it and starts one with its own pre-roll and limit', async () => {
  // The second wake is close to the limit of the first capture.
  const t = setup([WAKE, ...speech(94), WAKE, ...speech(30), ...times(20)]);
  await t.run();
  expect(t.wakes).toHaveLength(2);
  expect(t.captures.map((c) => c.reason)).toEqual(['new-wake', 'silence']);
  expect(indices(t.captures[0])).toEqual(range(0, 95));
  expect(indices(t.captures[1])).toEqual(range(76, 135));
  expect(t.ends()).toBe(2);
});

test('a keyword found while decoding the rest of a chunk is a wake too', async () => {
  const t = setup([{ ...WAKE, flushWake: true }, ...speech(8), ...times(20)]);
  await t.run();
  expect(t.wakes).toEqual(['HEY_ROBOT', 'HI_ROBOT']);
  expect(t.captures.map((c) => c.reason)).toEqual(['new-wake', 'silence']);
  expect(t.calls.slice(0, 4)).toEqual(['spot 0', 'flush', 'flush', 'spot 1']);
});

describe('a short one-breath command is handed over soon after it ends', () => {
  const CHUNK_MS = 20;
  const PHRASE_MS = 700;
  const HANGOVER_MS = 100;
  const cases = [350, 500, 900].flatMap((command) =>
    [100, 300, 500, 700].map((delay) => [command, delay]),
  );

  test.each(cases)('command %i ms, detection delay %i ms', (command, delay) => {
    const end = 1000 + PHRASE_MS + command;
    let now = 0;
    const handovers: { at: number; capture: Capture }[] = [];
    const machine = new CaptureMachine(CAPTURE_CONFIG, {
      onFollowUp: () => {},
      onWindow: () => {},
      onWake: () => {},
      onCapture: (capture) => handovers.push({ at: now, capture }),
      onEnd: () => {},
    });
    while (now < 10_000) {
      const start = now;
      now += CHUNK_MS;
      machine.audio(new Float32Array((RATE * CHUNK_MS) / 1000), RATE);
      if (now === 1000 + PHRASE_MS + delay) machine.wake('HEY_ROBOT');
      machine.voice(start >= 1000 && start < end + HANGOVER_MS);
    }
    const first = handovers.find(({ at, capture }) => {
      const from = at - (capture.samples.length / RATE) * 1000;
      return from <= 1000 && at >= end;
    });
    expect(first?.at).toBeLessThanOrEqual(end + (CAPTURE_CONFIG.endSilenceSeconds + 0.2) * 1000);
  });
});

test('a failed native call is reported and the audio stays in the capture', async () => {
  const t = setup([WAKE, ...speech(3)]);
  await t.run();
  const failing = new Pipeline(
    t.machine,
    {
      spot: () => Promise.reject(new Error('native')),
      isSpeech: async () => false,
      restartSpotter: async () => {},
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
