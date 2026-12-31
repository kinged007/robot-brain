import { CAPTURE_CONFIG } from '../../defaults';
import { Capture, CaptureMachine } from '../captureMachine';

const RATE = 16000;
const CHUNK = RATE / 10;

/** Feeds 100 ms chunks to a machine that has just woken. Each step is [seconds, speech]. */
function record(...steps: [number, boolean][]) {
  const captures: Capture[] = [];
  const machine = new CaptureMachine(CAPTURE_CONFIG, {
    onWake: () => {},
    onFollowUp: () => {},
    onWindow: () => {},
    onCapture: (capture) => captures.push(capture),
    onEnd: () => {},
  });
  machine.audio(new Float32Array(CHUNK), RATE);
  machine.wake('HEY_ROBOT');
  for (const [seconds, speech] of steps) {
    for (let i = 0; i < seconds * 10; i++) {
      machine.audio(new Float32Array(CHUNK), RATE);
      machine.voice(speech);
    }
  }
  const whole = captures.filter((capture) => capture.reason !== 'pause');
  return { machine, whole, seconds: whole.map((capture) => Math.round(capture.samples.length / RATE)) };
}

test('a short command ends after 1.2 s of silence', () => {
  expect(record([2, true], [1.1, false]).whole).toHaveLength(0);
  expect(record([2, true], [1.3, false]).whole.map((c) => c.reason)).toEqual(['silence']);
});

test('a long explanation with pauses of 2 s stays one capture', () => {
  const { whole, seconds } = record([7, true], [2, false], [5, true], [2, false], [20, true], [2.6, false]);
  expect(whole.map((c) => c.reason)).toEqual(['silence']);
  expect(seconds).toEqual([39]);
});

test('a recording that reaches 180 s is handed over as it is', () => {
  const { machine, whole, seconds } = record([200, true]);
  expect(whole.map((c) => c.reason)).toEqual(['max']);
  expect(seconds).toEqual([180]);
  expect(machine.capturing).toBe(false);
});
