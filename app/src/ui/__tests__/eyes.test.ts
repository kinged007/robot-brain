import type { Expression } from '../../brain/types';
import { ACTS, ActName, HIDING } from '../eyes/acts';
import { BORED_MS, direct, initialMemory, Input, LINGER_MS, Memory, SETTLE_MS, stir } from '../eyes/director';
import { EXPRESSIONS } from '../eyes/faces';
import { Area, place, Pose } from '../eyes/pose';
import * as scenes from '../eyes/scenes';
import { createStage } from '../eyes/stage';

const PORTRAIT: Area = { width: 393, height: 873 };
const LANDSCAPE: Area = { width: 873, height: 393 };
const NAMES = Object.keys(ACTS) as ActName[];
const MINUTE = 60000;

const input: Input = {
  healthy: true,
  capturing: false,
  followUp: false,
  takingPhoto: false,
  state: 'idle',
  expression: 'neutral',
  messageId: 0,
  sleepAfterMs: 5 * MINUTE,
};

function seeded(seed: number) {
  let value = seed;
  return () => {
    value = (value * 48271) % 2147483647;
    return value / 2147483647;
  };
}

function outside(pose: Pose, area: Area): string[] {
  return pose
    .filter((item) => item.opacity > 0)
    .filter((item) => {
      const { cx, cy, width, height } = place(item, area);
      const slack = 0.5;
      return (
        cx - width / 2 < -slack ||
        cy - height / 2 < -slack ||
        cx + width / 2 > area.width + slack ||
        cy + height / 2 > area.height + slack
      );
    })
    .map((item) => item.id);
}

const eyesOf = (pose: Pose) => pose.filter((item) => item.id === 'left' || item.id === 'right');

/** Runs the director as the stage does, and returns every shot with its time. */
function run(memory: Memory, from: number, until: number, changes: Partial<Input>, random = seeded(7)) {
  const shots = [];
  let now = from;
  while (now < until) {
    const step = direct(memory, { ...input, ...changes }, now, random);
    memory = step.memory;
    shots.push({ ...step.shot, time: now });
    now += step.shot.ms;
  }
  return { memory, shots, now };
}

test.each([PORTRAIT, LANDSCAPE])('both eyes stay inside a %p area', (area) => {
  const random = seeded(3);
  const poses: Pose[] = [];
  for (let i = 0; i < 300; i++) poses.push(...scenes.lookAround(random).map((f) => f.pose));
  const frames = [
    ...scenes.listening(),
    ...scenes.photo(),
    ...scenes.moving(),
    ...scenes.thinking(),
    ...scenes.transcribing(),
    ...scenes.problem(),
    ...scenes.yawn(),
    ...[0, 1, 2, 3, 4].flatMap(scenes.breathe),
  ];
  for (const name of Object.keys(EXPRESSIONS) as Expression[]) {
    for (let i = 0; i < 20; i++) {
      frames.push(...scenes.expressing(name, random), ...scenes.speaking(name, random));
    }
  }
  for (const name of NAMES.filter((n) => !HIDING.includes(n))) {
    for (let i = 0; i < 20; i++) frames.push(...ACTS[name](random));
  }
  poses.push(...frames.map((f) => f.pose));
  for (const pose of poses) {
    const eyes = eyesOf(pose);
    expect(eyes).toHaveLength(2);
    expect(outside(eyes, area)).toEqual([]);
  }
});

test.each([PORTRAIT, LANDSCAPE])('looking around reaches the borders of a %p area', (area) => {
  const { shots } = run(initialMemory(0), 0, BORED_MS - 3000, { sleepAfterMs: 0 });
  const random = seeded(3);
  const boxes = [...shots, ...Array.from({ length: 100 }, () => scenes.lookAround(random)).flat()]
    .flatMap((s) => eyesOf(s.pose))
    .map((item) => place(item, area));
  expect(Math.min(...boxes.map((b) => b.cx - b.width / 2))).toBeLessThan(area.width * 0.05);
  expect(Math.max(...boxes.map((b) => b.cx + b.width / 2))).toBeGreaterThan(area.width * 0.95);
  expect(Math.min(...boxes.map((b) => b.cy - b.height / 2))).toBeLessThan(area.height * 0.08);
  expect(Math.max(...boxes.map((b) => b.cy + b.height / 2))).toBeGreaterThan(area.height * 0.92);
});

test('parts of a pose have different ids', () => {
  const random = seeded(5);
  for (const name of NAMES) {
    for (const { pose } of ACTS[name](random)) {
      expect(new Set(pose.map((item) => item.id)).size).toBe(pose.length);
    }
  }
});

test('every expression has its own pose', () => {
  const names = Object.keys(EXPRESSIONS) as Expression[];
  expect(names).toHaveLength(21);
  const poses = names.map((name) => JSON.stringify(EXPRESSIONS[name]()));
  expect(new Set(poses).size).toBe(names.length);
});

test('acts start when bored, in random order and never twice in a row', () => {
  const { shots } = run(initialMemory(0), 0, 30 * MINUTE, { sleepAfterMs: 0 });
  const first = shots.find((shot) => shot.act);
  expect(first?.time).toBeGreaterThanOrEqual(BORED_MS);
  expect(first?.time).toBeLessThan(BORED_MS + 5000);

  const played: ActName[] = [];
  shots.forEach((shot, i) => {
    if (shot.act && shots[i - 1]?.act !== shot.act) {
      played.push(shot.act);
      // Quiet time before each act.
      expect(shots[i - 1].act).toBeUndefined();
    }
  });
  expect(new Set(played).size).toBe(NAMES.length);
  expect(NAMES.length).toBeGreaterThanOrEqual(8);
  played.forEach((name, i) => expect(name).not.toBe(played[i - 1]));
});

describe.each<[string, Partial<Input>]>([
  ['an act', { sleepAfterMs: 0 }],
  ['sleep', { sleepAfterMs: MINUTE }],
])('during %s', (_, changes) => {
  const busy = () => run(initialMemory(0), 0, 2 * MINUTE, changes);

  test('a capture ends it in the same update', () => {
    const { memory, now } = busy();
    expect(memory.asleep || memory.queue.some((f) => f.act) || memory.lastAct !== null).toBe(true);
    const step = direct(memory, { ...input, ...changes, capturing: true }, now - 1, seeded(1));
    expect(step.shot.pose).toEqual(scenes.listening()[0].pose);
    expect(step.shot).toMatchObject({ border: 'strong', asleep: false });
    expect(step.shot.act).toBeUndefined();
    expect(step.shot.dim).toBeUndefined();
    expect(step.memory.queue.some((f) => f.act || f.dim)).toBe(false);
  });

  test.each<[string, Partial<Input>]>([
    ['a new message', { messageId: 1 }],
    ['a follow-up', { followUp: true }],
    ['a state', { state: 'thinking' }],
    ['an expression', { expression: 'happy' }],
  ])('%s ends it', (__, activity) => {
    const { memory, now } = busy();
    const { shot } = direct(memory, { ...input, ...changes, ...activity }, now, seeded(1));
    expect(shot).toMatchObject({ asleep: false, settled: false });
    expect(shot.act).toBeUndefined();
    expect(shot.dim).toBeUndefined();
  });

  test('a touch ends it', () => {
    const { memory, now } = busy();
    const { shot } = direct(stir(memory, now), { ...input, ...changes }, now, seeded(1));
    expect(shot.asleep).toBe(false);
    expect(shot.act).toBeUndefined();
  });
});

test.each([1, 5, 15, 30])('sleep starts after %p minutes and dims the screen', (minutes) => {
  const sleepAfterMs = minutes * MINUTE;
  const { shots, memory } = run(initialMemory(0), 0, sleepAfterMs + MINUTE, { sleepAfterMs });
  const first = shots.find((shot) => shot.asleep)!;
  expect(first.time).toBeGreaterThanOrEqual(sleepAfterMs);
  expect(first.time).toBeLessThan(sleepAfterMs + 30000);
  expect(first.dim).toBeFalsy();
  expect(memory.asleep).toBe(true);
  expect(shots.at(-1)?.dim).toBe(true);
  expect(shots.at(-1)?.pose.some((item) => item.text === 'z')).toBe(true);
});

test('activity restarts the time until sleep', () => {
  const sleepAfterMs = MINUTE;
  let { memory } = run(initialMemory(0), 0, 50000, { sleepAfterMs });
  memory = direct(memory, { ...input, sleepAfterMs, messageId: 1 }, 50000, seeded(1)).memory;
  const later = run(memory, 51000, 108000, { sleepAfterMs, messageId: 1 });
  expect(later.shots.some((shot) => shot.asleep)).toBe(false);
  expect(run(later.memory, later.now, 3 * MINUTE, { sleepAfterMs, messageId: 1 }).memory.asleep).toBe(true);
});

test('never does not sleep', () => {
  const { shots } = run(initialMemory(0), 0, 60 * MINUTE, { sleepAfterMs: 0 });
  expect(shots.some((shot) => shot.asleep || shot.dim)).toBe(false);
});

test('the border shows only while listening', () => {
  const border = (changes: Partial<Input>) =>
    direct(initialMemory(0), { ...input, ...changes }, 0, seeded(1)).shot.border;
  expect(border({})).toBeNull();
  expect(border({ state: 'speaking' })).toBeNull();
  expect(border({ capturing: true, state: 'transcribing' })).toBe('strong');
  expect(border({ followUp: true })).toBe('thin');
  expect(border({ followUp: true, capturing: true })).toBe('strong');
});

test('an expression stays after the reply and then fades to neutral', () => {
  const happy = { expression: 'happy' as const, sleepAfterMs: 0 };
  let memory = direct(initialMemory(0), { ...input, ...happy, state: 'speaking' }, 0, seeded(1)).memory;
  const { shots } = run(memory, 1000, 1000 + 2 * LINGER_MS, happy);
  const lidded = (shot: (typeof shots)[number]) => eyesOf(shot.pose)[0].arched;
  expect(shots.filter((s) => s.time < LINGER_MS).every(lidded)).toBe(true);
  memory = run(memory, 1000, 3 * LINGER_MS, happy).memory;
  expect(memory.expressionUntil).toBeLessThan(3 * LINGER_MS);
});

test('the text of the last turn makes room after a while', () => {
  const { shots } = run(initialMemory(0), 0, 2 * SETTLE_MS, {});
  expect(shots[0].settled).toBe(false);
  expect(shots.at(-1)?.settled).toBe(true);
});

test('the stage advances by itself, wakes on a touch and stops', () => {
  jest.useFakeTimers();
  const stage = createStage(Date.now, seeded(2));
  const shown = jest.fn();
  stage.subscribe(shown);
  stage.update({ ...input, sleepAfterMs: MINUTE });
  expect(stage.touch()).toBe(false);
  jest.advanceTimersByTime(2 * MINUTE);
  expect(stage.get().asleep).toBe(true);
  expect(stage.touch()).toBe(true);
  expect(stage.get().asleep).toBe(false);
  stage.stop();
  shown.mockClear();
  jest.advanceTimersByTime(MINUTE);
  expect(shown).not.toHaveBeenCalled();
  jest.useRealTimers();
});
