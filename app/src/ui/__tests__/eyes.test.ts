import type { Expression } from '../../brain/types';
import { EYE_COLORS, parseSettings } from '../../settings/model';
import { Act, ActName, ACTS } from '../eyes/acts';
import {
  ACT_GAP_MS,
  direct,
  FADE_AFTER_MS,
  FIRST_ACT_MS,
  initialMemory,
  Input,
  LINGER_MS,
  Memory,
  MIN_EXPRESSION_MS,
  MOOD_CLEAR_MS,
  MOOD_GAP_MS,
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
  aspect: LANDSCAPE.width / LANDSCAPE.height,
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

/** Where the renderer puts a part, in pixels from the middle of the area. */
function placed(part: Part, area: Area, gaze = { x: 0, y: 0 }) {
  const unit = Math.min(area.width, area.height);
  const along = (place: number, size: number, box: number, offset: number) =>
    (place * size) / 2 + (offset - place * (box / 2 + DRIFT.limit)) * unit;
  return {
    x: along(part.px, area.width, part.bw, part.dx + (part.loose ? 0 : gaze.x)),
    y: along(part.py, area.height, part.bh, part.dy + (part.loose ? 0 : gaze.y)),
    w: Math.abs(part.w) * unit,
    h: part.h * unit,
  };
}

const inside = (part: Part, area: Area, gaze?: { x: number; y: number }) => {
  const { x, y, w, h } = placed(part, area, gaze);
  // The drift can move everything a little further.
  const room = DRIFT.limit * Math.min(area.width, area.height) - 0.5;
  return Math.abs(x) + w / 2 <= area.width / 2 - room && Math.abs(y) + h / 2 <= area.height / 2 - room;
};

describe.each([PORTRAIT, LANDSCAPE])('in a %p area', (area) => {
  const aspect = area.width / area.height;

  test('outside shows the eyes stay near the middle', () => {
    const random = seeded(3);
    const frames = [
      ...run(initialMemory(0), 0, 30 * MINUTE, { aspect }, random).shots.filter((s) => !s.act),
      ...scenes.listening(),
      ...scenes.photo(),
      ...scenes.moving(),
      ...scenes.thinking(true),
      ...scenes.problem(),
      ...scenes.yawn(),
      ...[0, 1, 2, 3, 4].flatMap(scenes.breathe),
      ...(Object.keys(EXPRESSIONS) as Expression[]).flatMap((name) => scenes.speaking(name, random)),
      ...Object.values(scenes.MOODS).flatMap((mood) => mood(random)),
    ];
    for (const { face, gaze = { x: 0, y: 0 } } of frames) {
      expect(Math.abs(gaze.x)).toBeLessThanOrEqual(GAZE_LIMIT.x);
      expect(Math.abs(gaze.y)).toBeLessThanOrEqual(GAZE_LIMIT.y);
      expect(eyesOf(face)).toHaveLength(2);
      for (const eye of eyesOf(face)) {
        expect(eye.px).toBe(0);
        expect(inside(eye, area, gaze)).toBe(true);
      }
    }
  });

  test.each(NAMES)('%s stays on the screen and returns to the middle', (name) => {
    const make: Act = ACTS[name];
    for (let seed = 1; seed <= 20; seed++) {
      const frames = make(seeded(seed * 7919), aspect);
      for (const { face, gaze } of frames) {
        expect(new Set(face.map((p) => p.id)).size).toBe(face.length);
        // It leaves the screen on purpose.
        if (name === 'peek') continue;
        for (const part of face.filter((p) => p.opacity > 0)) expect(inside(part, area, gaze)).toBe(true);
      }
      for (const end of [frames[0], frames.at(-1)!]) {
        expect(eyesOf(end.face)).toEqual(pair());
        expect(end.gaze).toBeUndefined();
      }
      expect(frames.reduce((total, f) => total + f.ms, 0)).toBeLessThan(18000);
    }
  });

  test.each<ActName>(['pong', 'peek', 'chase', 'screensaver'])('%s reaches the borders', (name) => {
    const make: Act = ACTS[name];
    const boxes = make(seeded(5), aspect).flatMap((f) => eyesOf(f.face).map((p) => placed(p, area)));
    expect(Math.max(...boxes.map((b) => Math.abs(b.x) + b.w / 2))).toBeGreaterThan(area.width * 0.4);
    expect(Math.max(...boxes.map((b) => Math.abs(b.y) + b.h / 2))).toBeGreaterThan(area.height * 0.4);
  });
});

test('chase follows the borders at a steady speed', () => {
  for (const { width, height } of [PORTRAIT, LANDSCAPE]) {
    const frames = ACTS.chase(seeded(1), width / height);
    const speeds = frames.flatMap((f, i) => {
      if (!f.linear) return [];
      const [a, b] = [frames[i - 1], f].map((frame) => placed(eyesOf(frame.face)[0], { width, height }));
      // Along one border, never across a corner.
      expect(Math.min(Math.abs(a.x - b.x), Math.abs(a.y - b.y))).toBeLessThan(width * 0.05);
      return [Math.hypot(a.x - b.x, a.y - b.y) / f.ms];
    });
    expect(Math.max(...speeds) / Math.min(...speeds)).toBeLessThan(2);
  }
});

const MOOD_NAMES = Object.keys(scenes.MOODS);

/** The starts of the shows or of the quiet expressions, with their frames. */
function episodes(shots: Timed[], kind: 'act' | 'mood') {
  const list: { name: string; time: number; end: number; frames: Timed[] }[] = [];
  shots.forEach((shot, i) => {
    const name = shot[kind];
    if (!name) return;
    if (shots[i - 1]?.[kind] !== name) list.push({ name, time: shot.time, end: 0, frames: [] });
    const last = list.at(-1)!;
    last.frames.push(shot);
    last.end = shot.time + shot.lasts;
  });
  return list;
}

const hour = () => run(initialMemory(0), 0, 60 * MINUTE, { sleepAfterMs: 0 }).shots;

test('idle eyes look ahead nearly all the time, with only quiet expressions of their own', () => {
  const quiet = hour().filter((s) => !s.act);
  expect(sum(quiet.filter(forward)) / sum(quiet)).toBeGreaterThan(0.85);
  expect(new Set(quiet.filter((s) => !s.mood).map((s) => looks(s.face)))).toEqual(new Set([neutral]));
  expect(MOOD_NAMES.sort()).toEqual(['bored', 'happy', 'playful', 'sleepy', 'thinking', 'yawn']);
  for (const { face } of quiet) {
    expect(face.some((p) => p.id === 'mark' || p.shape === 'heart')).toBe(false);
  }
});

test('quiet expressions are rare, short, varied and away from the shows', () => {
  const shots = hour();
  const moods = episodes(shots, 'mood');
  const acts = episodes(shots, 'act');
  expect(new Set(moods.map((m) => m.name))).toEqual(new Set(MOOD_NAMES));
  expect(moods.length).toBeGreaterThan(30);
  moods.forEach((mood, i) => {
    expect(mood.end - mood.time).toBeGreaterThanOrEqual(2000);
    expect(mood.end - mood.time).toBeLessThanOrEqual(4600);
    if (i) {
      expect(mood.name).not.toBe(moods[i - 1].name);
      expect(mood.time - moods[i - 1].time).toBeGreaterThanOrEqual(MOOD_GAP_MS[0]);
    }
    for (const act of acts) {
      expect(mood.end + MOOD_CLEAR_MS <= act.time || act.end + MOOD_CLEAR_MS <= mood.time).toBe(true);
    }
  });
});

test('no quiet expression right after a conversation or during the follow-up window', () => {
  const after = run(idle({ state: 'speaking' }, 90000).memory, 90000, 90000 + 20000).shots;
  expect(after.some((s) => s.mood)).toBe(false);
  const open = run(initialMemory(0), 0, 10 * MINUTE, { followUp: true }).shots;
  expect(open.some((s) => s.mood || s.act)).toBe(false);
});

test('it mostly yawns and looks sleepy before falling asleep', () => {
  const names: string[] = [];
  for (let seed = 1; seed <= 60; seed++) {
    const shots = run(initialMemory(0), 0, 5 * MINUTE, {}, seeded(seed * 104729)).shots;
    names.push(...episodes(shots, 'mood').filter((m) => m.time > 4 * MINUTE).map((m) => m.name));
  }
  expect(names.filter((n) => n === 'yawn' || n === 'sleepy').length / names.length).toBeGreaterThan(0.45);
});

test('glances and blinks are irregular and calm', () => {
  const undisturbed = { ...initialMemory(0), moodAt: Infinity, nextActAt: Infinity };
  const { shots } = run(undisturbed, 0, 2 * MINUTE, { sleepAfterMs: 0 });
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

test('the shows take about a tenth of the time, with quiet between them', () => {
  let inShows = 0;
  let total = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const { shots } = run(initialMemory(0), 0, 60 * MINUTE, { sleepAfterMs: 0 }, seeded(seed * 104729));
    total += sum(shots);
    inShows += sum(shots.filter((s) => s.act));
    const shows = episodes(shots, 'act');
    shows.slice(1).forEach((show, i) => {
      expect(show.time - shows[i].end).toBeGreaterThanOrEqual(ACT_GAP_MS[0]);
    });
  }
  expect(inShows / total).toBeGreaterThan(0.08);
  expect(inShows / total).toBeLessThan(0.12);
});

test('every show has its turn before one repeats, never twice in a row', () => {
  const names = episodes(hour(), 'act').map((s) => s.name);
  expect(NAMES).toHaveLength(9);
  for (let start = 0; start + 9 <= names.length; start += 9) {
    expect(new Set(names.slice(start, start + 9)).size).toBe(9);
  }
  expect(names.length).toBeGreaterThanOrEqual(18);
  names.slice(1).forEach((name, i) => expect(name).not.toBe(names[i]));
});

test('one or two shows come before it falls asleep after five minutes', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const shots = run(initialMemory(0), 0, 6 * MINUTE, {}, seeded(seed * 104729)).shots;
    const shows = episodes(shots, 'act');
    expect(shows.length).toBeGreaterThanOrEqual(1);
    expect(shows.length).toBeLessThanOrEqual(2);
    expect(shows[0].time).toBeGreaterThanOrEqual(FIRST_ACT_MS);
    expect(shows[0].time).toBeLessThan(FIRST_ACT_MS + 3000);
  }
});

/** Runs until the middle of the named show. */
function during(name: ActName) {
  let memory = initialMemory(0);
  const random = seeded(11);
  const changes = { sleepAfterMs: 0 };
  let now = 0;
  memory = { ...memory, bag: [name] };
  for (;;) {
    const next = direct(memory, { ...input, ...changes }, now, random);
    memory = next.memory;
    if (next.shot.act) break;
    now += next.shot.wait;
  }
  const middle = now + 3000;
  const played = run(memory, now + memory.frame.ms, middle, changes, random);
  return { memory: played.memory, now: middle };
}

test.each(NAMES)('a capture, a touch and a noise end %s at once', (name) => {
  const { memory, now } = during(name);
  expect(memory.lastAct).toBe(name);
  for (const changes of [
    { capturing: true },
    { noise: { id: 1, loud: false } },
    { noise: { id: 1, loud: true } },
    { voices: true },
    { followUp: true },
  ]) {
    const after = step(memory, now, { sleepAfterMs: 0, ...changes });
    expect(after.shot.act).toBeUndefined();
    expect(after.memory.queue.some((f) => f.act)).toBe(false);
    expect(eyesOf(after.shot.face).every((p) => p.px === 0 && p.py === 0)).toBe(true);
  }
  expect(step(memory, now, { capturing: true }).shot.face).toEqual(scenes.listening()[0].face);
  expect(step(stir(memory, now), now, { sleepAfterMs: 0 }).shot.act).toBeUndefined();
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
    run(initialMemory(0), 0, FIRST_ACT_MS + 5000, { sleepAfterMs: 0 }),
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

test('a chime of a timer ends sleep, also when the face was already happy', () => {
  const changes = { sleepAfterMs: MINUTE, expression: 'happy' as const };
  const { memory, now } = run(initialMemory(0), 0, 3 * MINUTE, changes);
  expect(memory.asleep).toBe(true);
  expect(step(memory, now, { ...changes, rings: 1 }).shot.asleep).toBe(false);
});
