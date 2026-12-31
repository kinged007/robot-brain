import type { Expression } from '../../brain/types';
import { EYE_COLORS, parseSettings } from '../../settings/model';
import { ActName, ACTS } from '../eyes/acts';
import {
  direct,
  FADE_AFTER_MS,
  FIRST_ACT_MS,
  initialMemory,
  Input,
  LINGER_MS,
  Memory,
  MIN_EXPRESSION_MS,
  NAP_MS,
  SETTLE_MS,
  Shot,
  stir,
} from '../eyes/director';
import { EXPRESSIONS, pair, startled } from '../eyes/faces';
import { Area, DRIFT, driftTarget, GAZE_LIMIT, Part } from '../eyes/pose';
import { BLINK, createRig, FADED, IDLE_FADE, Value } from '../eyes/rig';
import { listeningColor, softColor, toneColor } from '../eyes/shapes';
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
  noise: null,
  voices: false,
  sleepAfterMs: 5 * MINUTE,
};

function seeded(seed: number) {
  let value = seed;
  return () => {
    value = (value * 48271) % 2147483647;
    return value / 2147483647;
  };
}

type Timed = Shot & { time: number; lasts: number };

/** Runs the director as the stage does, and returns every shot with its time. */
function run(memory: Memory, from: number, until: number, changes: Partial<Input> = {}, random = seeded(7)) {
  const shots: Timed[] = [];
  let now = from;
  while (now < until) {
    const step = direct(memory, { ...input, ...changes }, now, random);
    memory = step.memory;
    const lasts = Math.min(step.shot.wait, until - now);
    shots.push({ ...step.shot, time: now, lasts });
    now += lasts;
  }
  return { memory, shots, now };
}

const step = (memory: Memory, now: number, changes: Partial<Input> = {}) =>
  direct(memory, { ...input, ...changes }, now, seeded(1));

/** Idle for long enough that the first shot is over. */
const idle = (changes: Partial<Input> = {}, until = 3000) => run(initialMemory(0), 0, until, changes);

const eyesOf = (face: Part[]) => face.filter((p) => p.id === 'left' || p.id === 'right');
const neutral = JSON.stringify(pair());
const looks = (face: Part[]) => JSON.stringify(face);
const forward = (shot: Shot) => shot.gaze.x === 0 && shot.gaze.y === 0;
const sum = (shots: Timed[]) => shots.reduce((total, s) => total + s.lasts, 0);

describe.each([PORTRAIT, LANDSCAPE])('in a %p area', (area) => {
  const unit = Math.min(area.width, area.height);

  test('the eyes stay in it and near the middle', () => {
    const random = seeded(3);
    const frames = [
      ...run(initialMemory(0), 0, 30 * MINUTE, {}, random).shots,
      ...scenes.listening(),
      ...scenes.photo(),
      ...scenes.moving(),
      ...scenes.thinking(true),
      ...scenes.problem(),
      ...scenes.yawn(),
      ...[0, 1, 2, 3, 4].flatMap(scenes.breathe),
      ...(Object.keys(EXPRESSIONS) as Expression[]).flatMap((name) => scenes.speaking(name, random)),
      ...NAMES.flatMap((name) => ACTS[name](random)),
    ];
    for (const { face, gaze = { x: 0, y: 0 } } of frames) {
      expect(Math.abs(gaze.x)).toBeLessThanOrEqual(GAZE_LIMIT.x);
      expect(Math.abs(gaze.y)).toBeLessThanOrEqual(GAZE_LIMIT.y);
      expect(eyesOf(face)).toHaveLength(2);
      for (const eye of eyesOf(face)) {
        expect(Math.abs(eye.dx + gaze.x) + eye.w / 2).toBeLessThanOrEqual(area.width / unit / 2);
        expect(Math.abs(eye.dy + gaze.y) + eye.h / 2).toBeLessThanOrEqual(area.height / unit / 2);
      }
    }
  });
});

test('idle eyes look ahead nearly all the time, without expressions', () => {
  const { shots } = run(initialMemory(0), 0, 10 * MINUTE, { sleepAfterMs: 0 });
  const quiet = shots.filter((s) => !s.act);
  expect(sum(quiet.filter(forward)) / sum(quiet)).toBeGreaterThan(0.85);
  expect(new Set(quiet.map((s) => looks(s.face)))).toEqual(new Set([neutral]));
});

test('glances and blinks are irregular and calm', () => {
  const { shots } = run(initialMemory(0), 0, 2 * MINUTE, { sleepAfterMs: 0 });
  const times = (matches: (shot: Timed, before: Timed) => boolean) =>
    shots.flatMap((s, i) => (i && matches(s, shots[i - 1]) ? [s.time] : []));
  const gaps = (list: number[]) => list.slice(1).map((time, i) => time - list[i]);

  const glances = gaps(times((s, before) => !forward(s) && forward(before)));
  expect(Math.min(...glances)).toBeGreaterThanOrEqual(6000);
  expect(Math.max(...glances)).toBeLessThanOrEqual(15000);

  const blinks = gaps(times((s, before) => s.blink !== before.blink));
  expect(blinks.every((gap) => gap === 350 || (gap >= 2000 && gap <= 6000))).toBe(true);
  expect(blinks).toContain(350);
  expect(new Set(blinks).size).toBeGreaterThan(5);
});

test('acts come rarely, are short, and start and end in the neutral look', () => {
  const { shots } = run(initialMemory(0), 0, 60 * MINUTE, { sleepAfterMs: 0 });
  const played: { name: ActName; time: number; frames: Timed[] }[] = [];
  shots.forEach((shot, i) => {
    if (!shot.act) return;
    if (shots[i - 1].act !== shot.act) played.push({ name: shot.act, time: shot.time, frames: [] });
    played.at(-1)!.frames.push(shot);
  });
  expect(played[0].time).toBeGreaterThanOrEqual(FIRST_ACT_MS);
  expect(played[0].time).toBeLessThan(FIRST_ACT_MS + 20000);
  expect(new Set(played.map((p) => p.name))).toEqual(new Set(NAMES));
  played.slice(1).forEach((act, i) => {
    expect(act.name).not.toBe(played[i].name);
    expect(act.time - played[i].time).toBeGreaterThanOrEqual(4 * MINUTE);
    expect(act.time - played[i].time).toBeLessThan(8 * MINUTE + 20000);
  });
  for (const { frames } of played) {
    expect(sum(frames)).toBeLessThanOrEqual(10000);
    for (const frame of [frames[0], frames.at(-1)!]) {
      expect(eyesOf(frame.face)).toEqual(pair());
      expect(forward(frame)).toBe(true);
    }
  }
});

test('transcribing and thinking are one view, with dots that come after a moment', () => {
  const dots = (shot: Shot) => shot.face.filter((p) => p.id.startsWith('think') && p.opacity > 0);
  const first = step(idle().memory, 3000, { state: 'transcribing' });
  expect(dots(first.shot)).toHaveLength(0);
  expect(first.shot.gaze.y).toBeLessThan(0);
  // The transcript arrives before the dots do.
  const second = step(first.memory, 3200, { state: 'thinking', messageId: 1 });
  expect(dots(second.shot)).toHaveLength(0);
  const later = run(second.memory, 3200, 8000, { state: 'thinking', messageId: 1 }).shots;
  expect(later.find((s) => dots(s).length)?.time).toBe(3600);
  expect(new Set(later.map((s) => looks([...eyesOf(s.face)]) + s.gaze.x)).size).toBe(1);
});

test('while speaking the eyes are still and only the voice moves', () => {
  const { shots } = run(idle().memory, 3000, 13000, { state: 'speaking' });
  expect(shots.every(forward)).toBe(true);
  expect(new Set(shots.map((s) => looks(eyesOf(s.face)))).size).toBe(1);
  expect(new Set(shots.map((s) => looks(s.face))).size).toBeGreaterThan(5);
  expect(shots.at(-1)!.blink).toBeGreaterThan(shots[0].blink);
});

test('an expression comes from the reply, stays a while and leaves', () => {
  const happy = { expression: 'happy' as const };
  const arched = (shot: Shot) => eyesOf(shot.face)[0].arched;
  let memory = step(idle().memory, 3000, { state: 'speaking', ...happy }).memory;
  const changed = run(memory, 3100, 3000 + MIN_EXPRESSION_MS, { state: 'speaking', expression: 'sad' });
  expect(changed.shots.every(arched)).toBe(true);
  memory = run(changed.memory, changed.now, 6000, { state: 'speaking', ...happy }).memory;

  const after = run(memory, 6000, 12000, happy).shots;
  expect(after.filter((s) => s.time < 6000 + LINGER_MS).every(arched)).toBe(true);
  expect(after.filter((s) => s.time >= 6000 + LINGER_MS).every((s) => looks(s.face) === neutral)).toBe(true);
  const last = after.findIndex((s) => looks(s.face) === neutral);
  expect(after[last].blink).toBeGreaterThan(after[last - 1].blink);
});

test('listening ends everything in the same update', () => {
  const busy = [
    run(initialMemory(0), 0, 2 * MINUTE, { sleepAfterMs: MINUTE }),
    run(initialMemory(0), 0, FIRST_ACT_MS + 15000, { sleepAfterMs: 0 }),
    idle({ state: 'speaking', expression: 'love' }),
  ];
  expect(busy[0].memory.asleep).toBe(true);
  expect(busy[1].memory.lastAct).not.toBeNull();
  for (const { memory, now } of busy) {
    const { shot, memory: after } = step(memory, now - 1, {
      capturing: true,
      noise: { id: 1, loud: true },
      voices: true,
    });
    expect(shot.face).toEqual(scenes.listening()[0].face);
    expect(shot).toMatchObject({ border: 'strong', asleep: false, urgent: true, gaze: { x: 0, y: 0 } });
    expect(shot.act).toBeUndefined();
    expect(shot.dim).toBeUndefined();
    expect(after.queue).toEqual([]);
  }
});

test.each<[string, Partial<Input>]>([
  ['a new message', { messageId: 1 }],
  ['a follow-up', { followUp: true }],
  ['a state', { state: 'thinking' }],
  ['an expression', { expression: 'happy' }],
])('%s ends sleep', (_, activity) => {
  const { memory, now } = run(initialMemory(0), 0, 2 * MINUTE, { sleepAfterMs: MINUTE });
  const { shot } = step(memory, now, { sleepAfterMs: MINUTE, ...activity });
  expect(shot).toMatchObject({ asleep: false, settled: false });
  expect(shot.dim).toBeUndefined();
});

test.each([1, 5, 15, 30])('sleep starts after %p minutes and dims the screen', (minutes) => {
  const sleepAfterMs = minutes * MINUTE;
  const { shots, memory } = run(initialMemory(0), 0, sleepAfterMs + MINUTE, { sleepAfterMs });
  const first = shots.find((shot) => shot.asleep)!;
  expect(first.time).toBeGreaterThanOrEqual(sleepAfterMs);
  expect(first.time).toBeLessThan(sleepAfterMs + 15000);
  expect(first.dim).toBeFalsy();
  expect(memory.asleep).toBe(true);
  expect(shots.at(-1)).toMatchObject({ dim: true });
  expect(shots.at(-1)!.face.some((p) => p.text === 'z')).toBe(true);
});

test('never does not sleep', () => {
  const { shots } = run(initialMemory(0), 0, 60 * MINUTE, { sleepAfterMs: 0 });
  expect(shots.some((shot) => shot.asleep || shot.dim)).toBe(false);
});

const asleep = () => run(initialMemory(0), 0, 2 * MINUTE, { sleepAfterMs: MINUTE });

test('waking up is gradual', () => {
  const { memory, now } = asleep();
  const { shot } = step(stir(memory, now), now, { sleepAfterMs: MINUTE });
  expect(shot).toMatchObject({ asleep: false, move: 700 });
});

test('a quiet noise brings a glance, and does not wake', () => {
  const noise = { id: 1, loud: false };
  const awake = idle();
  const { shots } = run(awake.memory, 3000, 5000, { noise });
  expect(shots[0].gaze.x).not.toBe(0);
  expect(shots.find((s) => s.time >= 3800)?.gaze.x).toBe(0);
  expect(shots.every((s) => looks(s.face) === neutral)).toBe(true);

  const sleeping = asleep();
  const { shot } = step(sleeping.memory, sleeping.now, { sleepAfterMs: MINUTE, noise });
  expect(shot).toMatchObject({ asleep: true, gaze: { x: 0, y: 0 } });
});

test('a loud noise wakes, startles, asks, and lets the robot sleep again', () => {
  const changes = { sleepAfterMs: MINUTE, noise: { id: 1, loud: true } };
  const { memory, now } = asleep();
  const { shots } = run(memory, now, now + NAP_MS + 10000, changes);
  expect(shots[0]).toMatchObject({ asleep: false, urgent: true });
  expect(shots[0].dim).toBeUndefined();
  expect(shots[0].face).toEqual(startled());
  expect(shots.find((s) => s.time >= now + 400)?.face).toEqual(EXPRESSIONS.confused());
  expect(looks(shots.find((s) => s.time >= now + 2400)!.face)).toBe(neutral);
  const again = shots.find((s) => s.asleep)!;
  expect(again.time - now).toBeGreaterThanOrEqual(NAP_MS);
  expect(again.time - now).toBeLessThan(NAP_MS + 3000);
});

test('voices wake once, and do not keep the robot awake', () => {
  const changes = { sleepAfterMs: MINUTE, voices: true };
  const { memory, now } = asleep();
  const { shots } = run(memory, now, now + 2 * MINUTE, changes);
  expect(shots[0]).toMatchObject({ asleep: false, face: EXPRESSIONS.curious() });
  expect(looks(shots.find((s) => s.time >= now + 2000)!.face)).toBe(neutral);
  expect(shots.find((s) => s.asleep)!.time - now).toBeLessThan(MINUTE + 15000);
  expect(shots.at(-1)!.asleep).toBe(true);
});

test.each<Partial<Input>>([
  { capturing: true },
  { state: 'thinking' },
  { state: 'speaking' },
  { state: 'moving' },
  { state: 'looking' },
])('sounds do not show while %p', (busy) => {
  const { memory } = idle(busy);
  const without = step(memory, 3000, busy).shot;
  const withSounds = step(memory, 3000, { ...busy, voices: true, noise: { id: 1, loud: true } }).shot;
  expect(withSounds).toEqual(without);
});

test('the border shows only while listening', () => {
  const border = (changes: Partial<Input>) => step(initialMemory(0), 0, changes).shot.border;
  expect(border({})).toBeNull();
  expect(border({ state: 'speaking' })).toBeNull();
  expect(border({ capturing: true, state: 'transcribing' })).toBe('strong');
  expect(border({ followUp: true })).toBe('thin');
  expect(border({ followUp: true, capturing: true })).toBe('strong');
});

test('the text of the last turn makes room after a while', () => {
  const { shots } = run(initialMemory(0), 0, 2 * SETTLE_MS);
  expect(shots[0].settled).toBe(false);
  expect(shots.at(-1)?.settled).toBe(true);
});

/** Records what the rig asks for, and finishes a movement when told to. */
function fakeRig() {
  const values: { calls: [number, number][]; done?: () => void }[] = [];
  const rig = createRig((): Value & (typeof values)[number] => {
    const value: (typeof values)[number] & Value = {
      calls: [],
      set: (to) => value.calls.push([to, 0]),
      to: (to, ms, linear, done) => {
        value.calls.push([to, ms]);
        value.done = done;
      },
    };
    values.push(value);
    return value;
  });
  return { rig, shut: rig.shut as unknown as (typeof values)[number], gaze: rig.gaze.x as unknown as (typeof values)[number] };
}

const shot = (changes: Partial<Shot> = {}): Shot => ({
  ...createStage(Date.now, seeded(1)).get(),
  move: 300,
  ...changes,
});

test('a blink goes on while the eyes look and change', () => {
  const { rig, shut, gaze } = fakeRig();
  rig.apply(shot({ blink: 1 }));
  expect(shut.calls).toEqual([[1, BLINK.close]]);
  rig.apply(shot({ blink: 1, gaze: { x: 0.1, y: 0 }, face: EXPRESSIONS.sad() }));
  expect(shut.calls).toHaveLength(1);
  expect(gaze.calls).toEqual([[0.1, 300]]);
  shut.done!();
  expect(shut.calls.at(-1)).toEqual([0, BLINK.open]);
});

test('a shape that cannot morph changes while the eyes are shut', () => {
  const { rig, shut } = fakeRig();
  const shape = () => rig.nodes().find((n) => n.key === 'left')!.spec.shape;
  rig.apply(shot({ face: EXPRESSIONS.love() }));
  expect(shape()).toBe('block');
  expect(shut.calls).toEqual([[1, BLINK.close]]);
  shut.done!();
  expect(shape()).toBe('heart');
});

test('a morph keeps the corners until the next blink', () => {
  const { rig, shut } = fakeRig();
  const corners = () => rig.nodes().find((n) => n.key === 'left')!.spec.radius;
  rig.apply(shot({ face: startled() }));
  expect(corners()).toBe(pair()[0].radius);
  rig.apply(shot({ face: startled(), blink: 1 }));
  shut.done!();
  expect(corners()).toBe(startled()[0].radius);
});

test('something urgent does not wait for a blink', () => {
  const { rig, shut } = fakeRig();
  rig.apply(shot({ face: EXPRESSIONS.love() }));
  rig.apply(shot({ face: scenes.listening()[0].face, urgent: true }));
  expect(shut.calls.at(-1)).toEqual([0, BLINK.close]);
  expect(rig.nodes().find((n) => n.key === 'left')!.spec.shape).toBe('block');
});

test('looking and blinking do not change the views', () => {
  const { rig } = fakeRig();
  const rendered = jest.fn();
  rig.subscribe(rendered);
  for (const next of run(initialMemory(0), 0, MINUTE).shots) rig.apply(next);
  expect(rendered).not.toHaveBeenCalled();
});

test('the face drifts at most 3 % of the shorter side', () => {
  expect(DRIFT.limit).toBe(0.03);
  for (const extreme of [0, 0.5, 0.999999]) {
    const { x, y } = driftTarget(() => extreme);
    expect(Math.abs(x)).toBeLessThanOrEqual(DRIFT.limit);
    expect(Math.abs(y)).toBeLessThanOrEqual(DRIFT.limit);
  }
});

test('idle eyes fade after a minute, also during acts', () => {
  const { shots } = run(initialMemory(0), 0, 10 * MINUTE, { sleepAfterMs: 0 });
  expect(shots.filter((s) => s.time < FADE_AFTER_MS).some((s) => s.faded)).toBe(false);
  expect(shots.filter((s) => s.time > FADE_AFTER_MS + 6000).every((s) => s.faded)).toBe(true);
  expect(shots.some((s) => s.act)).toBe(true);
});

test.each<[string, Partial<Input>]>([
  ['a capture', { capturing: true }],
  ['a follow-up', { followUp: true }],
  ['a new message', { messageId: 1 }],
  ['a state', { state: 'thinking' }],
  ['a quiet noise', { noise: { id: 1, loud: false } }],
  ['a loud noise', { noise: { id: 1, loud: true } }],
  ['voices', { voices: true }],
])('%s brings faded eyes back in the same update', (_, activity) => {
  const { memory, now } = run(initialMemory(0), 0, 2 * MINUTE, { sleepAfterMs: 0 });
  expect(step(memory, now, { sleepAfterMs: 0 }).shot.faded).toBe(true);
  expect(step(memory, now, { sleepAfterMs: 0, ...activity }).shot.faded).toBe(false);
});

test('a touch brings faded eyes back, and a lasting problem lets them fade', () => {
  const { memory, now } = run(initialMemory(0), 0, 2 * MINUTE, { sleepAfterMs: 0 });
  expect(step(stir(memory, now), now, { sleepAfterMs: 0 }).shot.faded).toBe(false);
  expect(run(initialMemory(0), 0, 2 * MINUTE, { healthy: false }).shots.at(-1)!.faded).toBe(true);
});

test('the fade is gradual and the return quick', () => {
  const { rig } = fakeRig();
  const veil = rig.veil as unknown as { calls: [number, number][] };
  rig.apply(shot({ faded: true }));
  rig.apply(shot({ faded: true }));
  rig.apply(shot({ faded: false }));
  expect(veil.calls).toEqual([
    [1 - FADED, IDLE_FADE.out],
    [0, IDLE_FADE.back],
  ]);
});

const luminance = (hex: string) =>
  [0.2126, 0.7152, 0.0722].reduce((total, weight, i) => {
    const c = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
    return total + weight * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  }, 0);

test('the drawn colors are dimmer than the chosen ones and differ from each other', () => {
  const drawn = EYE_COLORS.map(({ value }) => softColor(value));
  EYE_COLORS.forEach(({ value }, i) => {
    expect(luminance(drawn[i])).toBeLessThan(luminance(value) * 0.75);
    expect(luminance(listeningColor(value))).toBeGreaterThan(luminance(drawn[i]));
  });
  expect(new Set(drawn).size).toBe(EYE_COLORS.length);
  expect(luminance(toneColor('white', ''))).toBeLessThan(0.55);
});

test('an eye color saved by an earlier build is kept', () => {
  const saved = ['#3a7bd5', '#35c759', '#ffc933', '#ff8a2b', '#ff4d5e', '#ff5fae', '#a66bff', '#e4e4ee'];
  for (const eyeColor of saved) {
    expect(parseSettings({ device: { eyeColor } }).device.eyeColor).toBe(eyeColor);
  }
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
