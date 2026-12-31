import type { Expression } from '../../brain/types';
import { EXPRESSIONS, pair, SPREAD } from './faces';
import { Frame, Gaze, Part, part } from './pose';

export type Random = () => number;

export const between = (random: Random, low: number, high: number) => low + random() * (high - low);
export const pick = <T>(random: Random, list: readonly T[]): T =>
  list[Math.floor(random() * list.length)];

/** Changes the eyes and keeps the extras. */
export const eyes = (parts: Part[], change: (eye: Part) => Partial<Part>): Part[] =>
  parts.map((p) => (p.id === 'left' || p.id === 'right' ? { ...p, ...change(p) } : p));

export const closed = (parts: Part[]) => eyes(parts, () => ({ h: 0.035, lidTop: 0, lidBottom: 0 }));

export function listening(): Frame[] {
  return [{ face: pair({ w: 0.33, h: 0.52, radius: 0.36 }), ms: 1000, move: 120 }];
}

export function photo(): Frame[] {
  const lens = (opacity: number) => [
    ...pair({ shape: 'ring', w: 0.32, h: 0.32, radius: 0.5 }),
    part('flash', { dy: -0.27, w: 0.07, h: 0.07, radius: 0.5, tone: 'white', opacity, loose: true }),
  ];
  return [
    { face: lens(0), ms: 700 },
    { face: lens(1), ms: 200, move: 150 },
    { face: lens(0), ms: 900 },
  ];
}

export function moving(): Frame[] {
  const face = pair({ h: 0.3, lidTop: 0.2 });
  return [
    { face, gaze: { x: 0.05, y: 0 }, ms: 2500, move: 900 },
    { face, gaze: { x: -0.05, y: 0 }, ms: 2500, move: 900 },
  ];
}

/** Also while the speech is transcribed. The dots come after a moment, so a fast reply has none. */
export function thinking(first: boolean): Frame[] {
  const dots = (active: number) => [
    ...pair(),
    ...[0, 1, 2].map((dot) =>
      part(`think${dot}`, {
        dx: (dot - 1) * 0.09,
        dy: 0.27,
        w: 0.04,
        h: 0.04,
        radius: 0.5,
        loose: true,
        opacity: active < 0 ? 0 : dot === active ? 1 : 0.35,
      }),
    ),
  ];
  const gaze = { x: 0.07, y: -0.06 };
  const pulse = [0, 1, 2].map((active) => ({ face: dots(active), gaze, ms: 420, move: 400 }));
  return first ? [{ face: dots(-1), gaze, ms: 600 }, ...pulse] : pulse;
}

export function speaking(expression: Expression, random: Random): Frame[] {
  const bars = [0, 1, 2, 3, 4].map((i) =>
    part(`voice${i}`, {
      dx: (i - 2) * 0.075,
      dy: 0.35,
      w: 0.045,
      h: between(random, 0.07, i === 2 ? 0.14 : 0.12),
      radius: 0.5,
      loose: true,
    }),
  );
  return [{ face: [...EXPRESSIONS[expression](), ...bars], ms: 300 }];
}

export function problem(): Frame[] {
  const slits = (opacity: number) => [
    ...pair({ h: 0.07, w: 0.26, radius: 0.36 }, { tilt: 10 }, { tilt: -10 }),
    part('mark', { shape: 'text', text: '!', tone: 'red', dy: -0.2, w: 0.14, h: 0.19, opacity, loose: true }),
  ];
  return [
    { face: slits(1), ms: 900, move: 700 },
    { face: slits(0.4), ms: 900, move: 700 },
  ];
}

const shut = () => pair({ h: 0.04, w: 0.26 });

const gape = (open: number, lid: number, h = 0.3) => [
  ...pair({ h, lidTop: lid, lidBottom: lid / 3 }),
  part('yawn', { shape: 'ring', dy: 0.27, w: 0.2, h: 0.24, radius: 0.5, opacity: open, loose: true }),
];

export function yawn(): Frame[] {
  const up = { x: 0, y: -0.06 };
  return [
    { face: gape(0, 0.4), ms: 900, move: 700 },
    { face: gape(1, 0.55), gaze: up, ms: 1400, move: 1000 },
    { face: gape(1, 0, 0.04), gaze: up, ms: 700, move: 500 },
    { face: gape(0, 0.6), ms: 900, move: 700 },
    { face: pair({ h: 0.2, lidTop: 0.5 }), ms: 900, move: 700 },
    { face: shut(), ms: 1000, move: 800 },
  ];
}

/** One slow breath. Each `beat` starts a new "z", which drifts up and fades. */
export function breathe(beat: number): Frame[] {
  const inhale = beat % 2 === 0;
  const snores = [0, 1, 2, 3].flatMap((age) =>
    age > beat
      ? []
      : [
          part(`z${(beat - age) % 5}`, {
            shape: 'text',
            text: 'z',
            dx: SPREAD + 0.06 + age * 0.08,
            dy: -0.1 - age * 0.09,
            w: 0.1 + age * 0.035,
            h: 0.12 + age * 0.04,
            opacity: [0.9, 0.7, 0.45, 0][age],
            loose: true,
          }),
        ],
  );
  const body = eyes(shut(), () => ({ h: inhale ? 0.055 : 0.035, dy: inhale ? 0.01 : 0.035 }));
  return [{ face: [...body, ...snores], ms: 2200, move: 2200 }];
}

/** An expression that the robot has by itself, as if it were thinking. */
function quiet(face: Part[], random: Random, gaze?: Gaze): Frame[] {
  return [
    { face, gaze, ms: between(random, 2000, 4000), wink: true },
    { face: pair(), ms: 400, wink: true },
  ];
}

export const MOODS = {
  yawn: (): Frame[] => [
    { face: gape(0, 0.4), ms: 500 },
    { face: gape(1, 0.55), gaze: { x: 0, y: -0.04 }, ms: 1400, move: 900 },
    { face: gape(1, 0, 0.04), gaze: { x: 0, y: -0.04 }, ms: 600, move: 500 },
    { face: gape(0, 0.5), ms: 600, move: 500 },
    { face: pair(), ms: 400, wink: true },
  ],
  bored: (random: Random) => quiet(EXPRESSIONS.bored(), random),
  sleepy: (random: Random) => quiet(EXPRESSIONS.sleepy(), random),
  playful: (random: Random) => quiet(EXPRESSIONS.playful(), random),
  happy: (random: Random) => quiet(EXPRESSIONS.happy(), random),
  thinking: (random: Random) => quiet(EXPRESSIONS.curious(), random, { x: 0.05, y: -0.05 }),
};

export type Mood = keyof typeof MOODS;
