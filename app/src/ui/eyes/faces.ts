import type { Expression } from '../../brain/types';
import { Part, part } from './pose';

/** Distance of each eye from the middle of the face. */
export const SPREAD = 0.2;

export function pair(both: Partial<Part> = {}, left: Partial<Part> = {}, right: Partial<Part> = {}): Part[] {
  return [
    part('left', { dx: -SPREAD, ...both, ...left }),
    part('right', { dx: SPREAD, ...both, ...right }),
  ];
}

const round = (size: number): Partial<Part> => ({ w: size, h: size, radius: 0.5 });

const glints = (size: number, dy = 0): Part[] =>
  [-SPREAD, SPREAD].flatMap((x, i) => [
    part(`glint${i}`, { ...round(size * 0.24), dx: x + size * 0.18, dy: dy - size * 0.2, tone: 'white' }),
    part(`dot${i}`, { ...round(size * 0.11), dx: x - size * 0.2, dy: dy + size * 0.18, tone: 'white' }),
  ]);

const mark = (id: string, text: string, changes: Partial<Part>): Part =>
  part(id, { shape: 'text', text, w: 0.12, h: 0.14, ...changes });

/** Wide eyes after a loud noise. */
export const startled = (): Part[] => pair({ w: 0.3, h: 0.44, radius: 0.42 });

export const EXPRESSIONS: Record<Expression, () => Part[]> = {
  neutral: () => pair(),
  happy: () => pair({ h: 0.3, radius: 0.45, radiusBottom: 0.2, lidBottom: 0.5, arched: true }),
  laughing: () => [
    ...pair({ shape: 'chevron', w: 0.25, h: 0.24 }, {}, { tilt: 180 }),
    part('tear0', { shape: 'drop', tone: 'water', dx: -0.37, dy: 0.15, w: 0.06, h: 0.06, tilt: 40 }),
    part('tear1', { shape: 'drop', tone: 'water', dx: 0.37, dy: 0.15, w: 0.06, h: 0.06, tilt: -40 }),
  ],
  excited: () => [
    ...pair({ w: 0.3, h: 0.4, radius: 0.45 }),
    ...glints(0.3),
    part('spark0', { shape: 'spark', tone: 'white', dx: -0.34, dy: -0.25, w: 0.11, h: 0.11 }),
    part('spark1', { shape: 'spark', tone: 'white', dx: 0.36, dy: -0.21, w: 0.08, h: 0.08 }),
    part('spark2', { shape: 'spark', tone: 'white', dx: 0.02, dy: 0.27, w: 0.07, h: 0.07 }),
  ],
  love: () => [
    ...pair({ shape: 'heart', w: 0.32, h: 0.31 }),
    part('heart0', { shape: 'heart', tone: 'pink', dx: 0.3, dy: -0.28, w: 0.1, h: 0.1, tilt: 15 }),
    part('heart1', { shape: 'heart', tone: 'pink', dx: 0.17, dy: -0.34, w: 0.06, h: 0.06, tilt: -10 }),
  ],
  proud: () => [
    ...pair(
      { h: 0.3, dy: -0.03, lidTop: 0.45, lidBottom: 0.18, arched: true },
      { angleTop: -10 },
      { angleTop: 10 },
    ),
    part('spark0', { shape: 'spark', tone: 'white', dx: 0.36, dy: -0.18, w: 0.12, h: 0.12 }),
  ],
  playful: () => [
    ...pair(
      {},
      { h: 0.2, radius: 0.5, lidBottom: 0.62, arched: true, tilt: -8 },
      { w: 0.3, h: 0.36, radius: 0.42 },
    ),
    ...glints(0.3).slice(2),
  ],
  shy: () => [
    ...pair({ w: 0.18, h: 0.22, radius: 0.45, dy: 0.02, lidTop: 0.3 }, { angleTop: -14 }, { angleTop: 14 }),
    part('blush0', { tone: 'pink', radius: 0.5, dx: -0.29, dy: 0.17, w: 0.16, h: 0.06, opacity: 0.75 }),
    part('blush1', { tone: 'pink', radius: 0.5, dx: 0.29, dy: 0.17, w: 0.16, h: 0.06, opacity: 0.75 }),
  ],
  curious: () => pair({}, { w: 0.22, h: 0.26, dy: 0.05 }, { w: 0.31, h: 0.43, dy: -0.04, radius: 0.4 }),
  amazed: () => [...pair({ w: 0.37, h: 0.44, radius: 0.5 }), ...glints(0.4)],
  surprised: () => [
    ...pair({ ...round(0.25), dy: 0.05 }),
    mark('mark', '!', { dy: -0.22, w: 0.14, h: 0.19, tone: 'white' }),
  ],
  confused: () => [
    ...pair({}, { w: 0.24, h: 0.19, dy: 0.08, lidTop: 0.25, angleTop: -12, tilt: -10 }, { ...round(0.31), dy: -0.01, tilt: 8 }),
    mark('mark', '?', { dx: -0.14, dy: -0.22, w: 0.14, h: 0.19, tone: 'white' }),
  ],
  skeptical: () => [
    ...pair({ w: 0.28 }, { h: 0.3, dy: 0.05, lidTop: 0.56, radius: 0.2 }, { h: 0.32, dy: -0.07, lidBottom: 0.1 }),
    part('brow', { dx: SPREAD, dy: -0.29, w: 0.27, h: 0.045, radius: 0.5, tilt: -12 }),
  ],
  suspicious: () => pair({ w: 0.3, h: 0.3, lidTop: 0.34, lidBottom: 0.34 }, { angleTop: 8 }, { angleTop: -8 }),
  worried: () => [
    ...pair({ h: 0.31, radius: 0.4, lidTop: 0.26 }, { angleTop: -22, tilt: -4 }, { angleTop: 22, tilt: 4 }),
    part('sweat', { shape: 'drop', tone: 'water', dx: 0.38, dy: -0.2, w: 0.08, h: 0.08 }),
  ],
  scared: () => [
    ...pair({ ...round(0.16) }, { dx: -0.17 }, { dx: 0.17 }),
    part('sweat0', { shape: 'drop', tone: 'water', dx: -0.33, dy: -0.13, w: 0.07, h: 0.07 }),
    part('sweat1', { shape: 'drop', tone: 'water', dx: 0.33, dy: -0.13, w: 0.07, h: 0.07 }),
    part('mouth', { shape: 'ring', dy: 0.21, w: 0.12, h: 0.07, radius: 0.5 }),
  ],
  sad: () => [
    ...pair({ h: 0.3, radius: 0.35, lidTop: 0.4 }, { angleTop: -28 }, { angleTop: 28 }),
    part('tear', { shape: 'drop', tone: 'water', dx: -0.27, dy: 0.24, w: 0.09, h: 0.09 }),
  ],
  angry: () => [
    ...pair({ h: 0.3, lidTop: 0.42, radius: 0.35 }, { angleTop: 28 }, { angleTop: -28 }),
    // Four corners that point inwards.
    ...[0, 90, 180, 270].map((angle) =>
      part(`vein${angle}`, {
        shape: 'chevron',
        tone: 'red',
        dx: 0.35 - 0.05 * Math.cos((angle * Math.PI) / 180),
        dy: -0.23 - 0.05 * Math.sin((angle * Math.PI) / 180),
        w: 0.045,
        h: 0.08,
        tilt: angle,
      }),
    ),
  ],
  annoyed: () => [
    ...pair({ w: 0.29, h: 0.3, radius: 0.12, radiusBottom: 0.45, lidTop: 0.55 }),
    part('huff0', { dx: 0.38, dy: -0.12, w: 0.1, h: 0.025, radius: 0.5, tilt: -30, tone: 'white' }),
    part('huff1', { dx: 0.4, dy: -0.05, w: 0.08, h: 0.025, radius: 0.5, tilt: -8, tone: 'white' }),
  ],
  bored: () => [
    ...pair({ w: 0.29, h: 0.24, radius: 0.45, lidTop: 0.5 }, { angleTop: -4 }, { angleTop: 4 }),
    part('flat', { dy: 0.2, w: 0.16, h: 0.025, radius: 0.5, opacity: 0.8 }),
  ],
  sleepy: () => [
    ...pair({ h: 0.27, radius: 0.45, lidTop: 0.66, lidBottom: 0.1 }, { angleTop: -12 }, { angleTop: 12 }),
    mark('z', 'z', { dx: 0.32, dy: -0.17, opacity: 0.8 }),
  ],
};
