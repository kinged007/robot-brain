import { listener } from '../listener';

jest.mock('expo-audio', () => ({}));
jest.mock('expo-file-system', () => ({ Paths: {}, File: class {}, Directory: class {} }));
jest.mock('../../../modules/recording-feedback', () => null);
jest.mock('../feedback', () => ({ prepareChime: async () => {}, wakeFeedback: () => {} }));
jest.mock('../store', () => ({ load: async () => ({}), save: () => {} }));
jest.mock('../recognizer', () => ({
  recognizer: {
    spot: async () => null,
    // Speech has its own level, so that a test chooses it by the samples.
    isSpeech: async (samples: Float32Array) => Math.abs(Math.abs(samples[0]) - 0.03) < 0.001,
    restartSpotter: async () => {},
    reset: async () => {},
  },
}));

const RATE = 16000;
const QUIET = 0.003;
const SPEECH = 0.03;
const BANG = 0.5;

/** The listener takes buffers only while its stream runs, so the test feeds the pipeline. */
async function play(seconds: number, amplitude = QUIET) {
  const { pipeline } = listener as unknown as {
    pipeline: { push(samples: Float32Array, rate: number): void; idle(): Promise<void> };
  };
  for (let i = 0; i < Math.round(seconds * 10); i++) {
    pipeline.push(new Float32Array(RATE / 10).fill(amplitude), RATE);
  }
  await pipeline.idle();
}

const { getSnapshot, levels } = listener;

// The tests share the listener, so their order matters.
test('with the setting off, noise and voices never change', async () => {
  await play(10);
  await play(0.3, BANG);
  await play(1);
  expect(levels.get().noise).toMatchObject({ loud: true });
  await play(20, SPEECH);
  expect(getSnapshot()).toMatchObject({ noise: null, voices: false });
});

test('a noise gets a new id, and people talking are reported', async () => {
  listener.reactToSounds(true);
  await play(60);
  await play(0.3, BANG);
  await play(1);
  expect(getSnapshot().noise).toEqual({ id: 1, loud: true });
  await play(30);
  await play(0.3, BANG);
  await play(1);
  expect(getSnapshot().noise).toEqual({ id: 2, loud: true });
  await play(20, SPEECH);
  expect(getSnapshot().voices).toBe(true);
  listener.reactToSounds(false);
  expect(getSnapshot().voices).toBe(false);
});

test('nothing is heard while the robot is busy or the screen was touched', async () => {
  listener.reactToSounds(true);
  await play(60);
  const before = getSnapshot().noise;
  listener.setBusy(true);
  await play(0.3, BANG);
  await play(1);
  listener.setBusy(false);
  await play(30);
  listener.touched();
  await play(0.3, BANG);
  await play(1);
  expect(getSnapshot().noise).toBe(before);
});

test('a remark is offered after ten quiet minutes, without a capture', async () => {
  const remark = jest.fn();
  const unsubscribe = listener.onRemark(remark);
  await play(605);
  await play(0.3, BANG);
  await play(2);
  expect(remark).toHaveBeenCalledTimes(1);
  expect(getSnapshot()).toMatchObject({ capturing: false, followUp: false, lastCapture: null });
  unsubscribe();
});
