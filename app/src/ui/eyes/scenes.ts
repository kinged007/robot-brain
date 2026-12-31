import type { Expression } from '../../brain/types';
import { EXPRESSIONS, pair, SPREAD } from './faces';
import { at, Frame, Item, Part, part, Pose } from './pose';

export type Random = () => number;

export const between = (random: Random, low: number, high: number) => low + random() * (high - low);
export const pick = <T>(random: Random, list: readonly T[]): T =>
  list[Math.floor(random() * list.length)];

export const frame = (pose: Pose, ms: number, linear?: boolean): Frame => ({ pose, ms, linear });

/** Changes the eyes and keeps the extras. */
export const eyes = (parts: Part[], change: (eye: Part) => Partial<Part>): Part[] =>
  parts.map((p) => (p.id === 'left' || p.id === 'right' ? { ...p, ...change(p) } : p));

export const closed = (parts: Part[]) => eyes(parts, () => ({ h: 0.035, lidTop: 0, lidBottom: 0 }));

export function blink(parts: Part[], x: number, y: number): Frame[] {
  return [frame(at(closed(parts), x, y), 90), frame(at(parts, x, y), 120)];
}

export function listening(): Frame[] {
  const wide = (h: number) => at(pair({ w: 0.33, h, radius: 0.45 }), 0.5, 0.5);
  return [frame(wide(0.52), 120), frame(wide(0.52), 500), frame(wide(0.48), 500)];
}

export function photo(): Frame[] {
  const lens = (size: number, opacity: number) =>
    at(
      [
        ...pair({ shape: 'ring', w: size, h: size, radius: 0.5 }),
        part('flash', { dy: -0.27, w: 0.07, h: 0.07, radius: 0.5, tone: 'white', opacity }),
      ],
      0.5,
      0.5,
    );
  return [frame(lens(0.36, 0), 250), frame(lens(0.3, 0), 300), frame(lens(0.36, 1), 200)];
}

export function moving(): Frame[] {
  const lean = (side: number) =>
    at(
      [
        ...pair({ h: 0.22, radius: 0.45, lidTop: 0.2, tilt: side * 8 }),
        ...[-0.11, 0, 0.11].map((dy, i) =>
          part(`speed${i}`, { dx: -side * 0.39, dy, w: i === 1 ? 0.09 : 0.05, h: 0.025, radius: 0.5 }),
        ),
      ],
      0.5 + side * 0.5,
      0.5,
    );
  return [frame(lean(1), 450), frame(lean(-1), 450)];
}

export function thinking(): Frame[] {
  return [0, 1, 2, 0, 1, 2].map((active, i) => {
    const side = i < 3 ? 1 : -1;
    return frame(
      at(
        [
          ...pair(
            { w: 0.21, h: 0.23, dx: -SPREAD },
            { lidTop: side > 0 ? 0.45 : 0, angleTop: 10 },
            { dx: SPREAD, lidTop: side > 0 ? 0 : 0.45, angleTop: -10 },
          ),
          ...[0, 1, 2].map((dot) =>
            part(`think${dot}`, {
              dx: (dot - 1) * 0.1,
              dy: dot === active ? 0.19 : 0.23,
              w: 0.05,
              h: 0.05,
              radius: 0.5,
              opacity: dot === active ? 1 : 0.45,
            }),
          ),
        ],
        0.5 + side * 0.28,
        0.22,
      ),
      320,
    );
  });
}

export function transcribing(): Frame[] {
  const read = (x: number) => at(pair({ h: 0.2, radius: 0.4, lidTop: 0.25 }), x, 0.5);
  return [frame(read(0.2), 180), frame(read(0.8), 600, true)];
}

export function speaking(expression: Expression, random: Random): Frame[] {
  const x = between(random, 0.35, 0.65);
  return Array.from({ length: 6 }, () => {
    const swell = between(random, 0.82, 1.1);
    const parts = [
      ...eyes(EXPRESSIONS[expression](), (eye) => ({ h: eye.h * swell, w: eye.w * (2 - swell) })),
      ...[0, 1, 2, 3, 4].map((i) =>
        part(`voice${i}`, {
          dx: (i - 2) * 0.08,
          dy: 0.35,
          w: 0.05,
          h: between(random, 0.05, i === 2 ? 0.16 : 0.12),
          radius: 0.5,
        }),
      ),
    ];
    return frame(at(parts, x, 0.45, [0.9, 0.86]), 170);
  });
}

export function problem(): Frame[] {
  const slits = (x: number, opacity: number) =>
    at(
      [
        ...pair({ h: 0.07, w: 0.26, radius: 0.5 }, { tilt: 10 }, { tilt: -10 }),
        part('mark', { shape: 'text', text: '!', tone: 'red', dy: -0.2, w: 0.14, h: 0.19, opacity }),
      ],
      x,
      0.5,
    );
  return [frame(slits(0.45, 1), 900), frame(slits(0.55, 0.4), 900)];
}

const MOODS: Expression[] = ['happy', 'curious', 'surprised', 'skeptical', 'playful', 'bored'];

/** Looks somewhere, anywhere up to the borders, and sometimes blinks or pulls a face. */
export function lookAround(random: Random): Frame[] {
  const edge = () => (random() < 0.3 ? pick(random, [0, 1]) : random());
  const x = edge();
  const y = edge();
  const near = (side: number) => ({
    w: 0.27 * (1 + (x - 0.5) * side * 0.3),
    h: 0.34 * (1 + (x - 0.5) * side * 0.3),
  });
  const chance = random();
  const parts = chance < 0.12 ? EXPRESSIONS[pick(random, MOODS)]() : pair({}, near(-1), near(1));
  const rest = between(random, 700, 2600);
  const frames = [frame(at(parts, x, y), between(random, 220, 500) + rest)];
  if (chance > 0.55) frames.push(...blink(parts, x, y));
  if (chance > 0.9) frames.push(...blink(parts, x, y));
  return frames;
}

export function expressing(expression: Expression, random: Random): Frame[] {
  const parts = EXPRESSIONS[expression]();
  const x = between(random, 0.35, 0.65);
  const y = between(random, 0.4, 0.6);
  if (expression === 'scared') {
    return [1, -1, 1, -1, 1, -1].map((side) => frame(at(parts, x + side * 0.03, y), 70));
  }
  const lively = expression === 'laughing' || expression === 'excited';
  if (lively) {
    return [1, -1, 1, -1].map((side) => frame(at(parts, x, y + side * 0.07), 160));
  }
  return [frame(at(parts, x, y), 900), frame(at(parts, x, y + 0.04), 900), ...blink(parts, x, y)];
}

const BOX: [number, number] = [0.9, 0.8];
const shut = () => pair({ h: 0.04, w: 0.26, radius: 0.5 });

export function yawn(): Frame[] {
  const gape = (size: number, lid: number, y: number, h = 0.24): Pose =>
    at(
      [
        ...pair({ h, lidTop: lid, lidBottom: lid / 3 }),
        part('yawn', { shape: 'ring', dy: 0.27, w: size, h: size * 1.2, radius: 0.5 }),
      ],
      0.5,
      y,
      BOX,
    );
  return [
    frame(gape(0.04, 0.4, 0.5), 700),
    frame(gape(0.2, 0.55, 0.3), 1200),
    frame(gape(0.21, 0, 0.3, 0.04), 700),
    frame(gape(0.02, 0.6, 0.6), 700),
    frame(at(pair({ h: 0.2, lidTop: 0.5 }), 0.5, 0.6, BOX), 900),
    frame(at(shut(), 0.5, 0.65, BOX), 800),
  ];
}

/** One slow breath. Each `beat` starts a new "z", which drifts up and fades. */
export function breathe(beat: number): Frame[] {
  const inhale = beat % 2 === 0;
  const snores: Item[] = [0, 1, 2, 3].flatMap((age) =>
    age > beat
      ? []
      : at(
          [
            part(`z${beat - age}`, {
              shape: 'text',
              text: 'z',
              dx: 0.08 + age * 0.09,
              dy: -0.12 - age * 0.09,
              w: 0.1 + age * 0.035,
              h: 0.12 + age * 0.04,
              opacity: [0, 0.9, 0.6, 0][age],
            }),
          ],
          0.5,
          0.65,
          BOX,
        ),
  );
  const body = at(eyes(shut(), () => ({ h: inhale ? 0.055 : 0.035 })), 0.5, inhale ? 0.62 : 0.66, BOX);
  return [frame([...body, ...snores], 2200, true)];
}
