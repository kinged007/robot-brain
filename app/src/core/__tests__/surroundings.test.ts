import { createRemarks, Noise, REMARKS, Surroundings } from '../surroundings';

const RATE = 16000;
const CHUNK = 0.1;
// Levels in dB below full scale.
const QUIET = -50;
const BANG = -10;

/** A square wave has the level of its amplitude. */
function chunk(level: number): Float32Array {
  const amplitude = 10 ** (level / 20);
  return Float32Array.from({ length: RATE * CHUNK }, (_, i) => (i % 2 ? amplitude : -amplitude));
}

function room() {
  const surroundings = new Surroundings();
  const noises: Noise[] = [];
  const remarks: AbortSignal[] = [];
  function play(seconds: number, level = QUIET, { speech = false, busy = false } = {}) {
    for (let i = 0; i < Math.round(seconds / CHUNK); i++) {
      const { noise, remark } = surroundings.add(chunk(level), RATE, speech, busy);
      if (noise) noises.push(noise);
      if (remark) remarks.push(remark);
    }
  }
  return { surroundings, noises, remarks, play };
}

test('a bang after silence is one loud noise, reported after the voice detector had time', () => {
  const { noises, play } = room();
  play(10);
  play(0.3, BANG);
  expect(noises).toEqual([]);
  play(1);
  expect(noises).toHaveLength(1);
  expect(noises[0].loud).toBe(true);
  expect(noises[0].rise).toBeCloseTo(40, 0);
  expect(noises[0].level).toBeCloseTo(BANG, 0);
});

test.each([
  ['a smaller rise', QUIET, QUIET + 15],
  ['a large rise that is still faint', -70, -35],
])('%s is noticeable and not loud', (_, quiet, level) => {
  const { noises, play } = room();
  play(10, quiet);
  play(1, level);
  expect(noises.map(({ loud }) => loud)).toEqual([false]);
});

test('a rise below the limit is nothing', () => {
  const { noises, play } = room();
  play(10);
  play(2, QUIET + 9);
  expect(noises).toEqual([]);
});

test('a noise that stays becomes the usual level and does not trigger again', () => {
  const { surroundings, noises, play } = room();
  play(10);
  play(120, -20);
  expect(noises).toHaveLength(1);
  expect(surroundings.usual).toBeCloseTo(-20, 0);
});

test('a slow rise is no noise', () => {
  const { noises, play } = room();
  play(10);
  for (let level = QUIET; level <= -10; level++) play(1, level);
  expect(noises).toEqual([]);
});

test('a bang in a loud room has to stand out from it', () => {
  const { noises, play } = room();
  play(30, -20);
  play(0.3, -12);
  play(30, -20);
  expect(noises).toEqual([]);
  play(0.3, -2);
  play(1, -20);
  expect(noises.map(({ loud }) => loud)).toEqual([false]);
});

test.each([0, 0.2, 0.5])('speech %p s after the rise, such as "hey robot", is no noise', (before) => {
  const { noises, play } = room();
  play(10);
  if (before) play(before, BANG);
  play(1, BANG, { speech: true });
  play(5);
  expect(noises).toEqual([]);
});

test('the own voice, a wake and a second after them are ignored', () => {
  const { surroundings, noises, play } = room();
  play(10);
  play(2, BANG, { busy: true });
  play(0.9, BANG);
  play(5);
  expect(noises).toEqual([]);
  expect(surroundings.usual).toBeCloseTo(QUIET, 0);
});

test('a wake during the wait drops the noise', () => {
  const { noises, play } = room();
  play(10);
  play(0.2, BANG);
  play(1, BANG, { busy: true });
  play(5);
  expect(noises).toEqual([]);
});

test('a touch drops the noise that is waiting', () => {
  const { surroundings, noises, play } = room();
  play(10);
  play(0.2, BANG);
  surroundings.hold();
  play(5);
  expect(noises).toEqual([]);
});

test('the first seconds after the microphone starts are ignored', () => {
  const { surroundings, noises, play } = room();
  play(1);
  play(0.3, BANG);
  play(30);
  surroundings.reset();
  play(1);
  play(0.3, BANG);
  play(5);
  expect(noises).toEqual([]);
});

test('zeros, as during a phone call, start over', () => {
  const { surroundings, noises, play } = room();
  play(10);
  surroundings.add(new Float32Array(RATE * CHUNK), RATE, false, false);
  expect(surroundings.usual).toBeNull();
  play(2, BANG);
  expect(noises).toEqual([]);
});

test('at most one noise in 20 seconds', () => {
  const { noises, play } = room();
  play(10);
  for (let i = 0; i < 6; i++) {
    play(0.3, BANG);
    play(9.7);
  }
  expect(noises).toHaveLength(2);
});

test('voices are on when speech fills 40 % of 30 seconds, and off when it is rare', () => {
  const { surroundings, play } = room();
  play(5);
  for (let i = 0; i < 2; i++) {
    play(3, -30, { speech: true });
    play(3);
  }
  expect(surroundings.voices).toBe(false);
  for (let i = 0; i < 3; i++) {
    play(3, -30, { speech: true });
    play(3);
  }
  expect(surroundings.voices).toBe(true);
  play(15);
  expect(surroundings.voices).toBe(true);
  play(15);
  expect(surroundings.voices).toBe(false);
});

test('a conversation with the robot is not voices', () => {
  const { surroundings, play } = room();
  play(5);
  play(60, -30, { speech: true, busy: true });
  play(20);
  expect(surroundings.voices).toBe(false);
});

function bang(play: ReturnType<typeof room>['play'], level = BANG) {
  play(0.3, level);
  play(2);
}

test('a loud noise after ten quiet minutes allows a remark, 1.5 s after it', () => {
  const { remarks, play } = room();
  play(601);
  play(0.3, BANG);
  play(1);
  expect(remarks).toHaveLength(0);
  play(0.4);
  expect(remarks).toHaveLength(1);
  expect(remarks[0].aborted).toBe(false);
});

test('no remark before ten quiet minutes, or about a noise that is only noticeable', () => {
  const early = room();
  early.play(590);
  bang(early.play);
  const soft = room();
  soft.play(601);
  bang(soft.play, QUIET + 15);
  expect(early.noises).toHaveLength(1);
  expect(soft.noises).toHaveLength(1);
  expect([...early.remarks, ...soft.remarks]).toEqual([]);
});

test.each([
  ['a noise', (play: ReturnType<typeof room>['play']) => bang(play)],
  ['voices', (play: ReturnType<typeof room>['play']) => play(5, -30, { speech: true })],
  ['a conversation', (play: ReturnType<typeof room>['play']) => play(2, -30, { busy: true })],
])('%s starts the ten quiet minutes again', (_, disturb) => {
  const { remarks, play } = room();
  play(400);
  disturb(play);
  play(400);
  const before = remarks.length;
  bang(play);
  expect(remarks).toHaveLength(before);
});

test.each([
  ['speech', { speech: true }],
  ['a wake', { busy: true }],
])('%s before the remark drops it', (_, event) => {
  const { remarks, play } = room();
  play(601);
  play(0.3, BANG);
  play(0.5);
  play(0.3, -30, event);
  play(5);
  expect(remarks).toEqual([]);
});

test('speech after the remark was allowed aborts it, and the own voice does not', () => {
  const spoken = room();
  spoken.play(601);
  bang(spoken.play);
  spoken.play(1, -20, { busy: true });
  spoken.play(2, -20, { speech: true });
  expect(spoken.remarks[0].aborted).toBe(false);

  const interrupted = room();
  interrupted.play(601);
  bang(interrupted.play);
  interrupted.play(0.2, -30, { speech: true });
  expect(interrupted.remarks[0].aborted).toBe(true);
});

const at = (hour: number, minute = 0) => new Date(2026, 5, 1, hour, minute);

test.each([
  [7, false],
  [8, true],
  [21, true],
  [22, false],
  [2, false],
])('at %p o’clock a remark is possible: %p', (hour, possible) => {
  expect(createRemarks(() => 0)(at(hour, 30)) !== null).toBe(possible);
});

test('a remark has a chance of one in three', () => {
  expect(createRemarks(() => 0.34)(at(12))).toBeNull();
  expect(createRemarks(() => 0.32)(at(12))).toBe(REMARKS[0]);
  expect(createRemarks(() => 0)(at(12))).toBe(REMARKS[0]);
});

test('at most one remark in 30 minutes', () => {
  const remarks = createRemarks(() => 0);
  expect(remarks(at(12))).not.toBeNull();
  expect(remarks(at(12, 29))).toBeNull();
  expect(remarks(at(12, 30))).not.toBeNull();
});
