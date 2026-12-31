/** Every shape as rounded rectangles, so that any renderer draws it the same way. */

import type { Shape, Tone } from './pose';

export type Box = {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Top left, top right, bottom right, bottom left. */
  radii: [number, number, number, number];
  rotate: number;
  /** Width of the outline. Zero fills the box. */
  border: number;
  opacity: number;
};

export const LISTENING = '#2dff7a';
const LISTENING_OVER_GREEN = '#ffe14d';

/** The color of an open capture, which must differ clearly from the chosen one. */
export const listeningColor = (eyeColor: string) =>
  eyeColor === '#35c759' ? LISTENING_OVER_GREEN : LISTENING;

/**
 * The border around the area: outlines drawn over each other, and a pulse that lowers the opacity
 * of all of them to `low` and back, taking `ms` each way.
 */
export const BORDERS = {
  strong: {
    layers: [
      { width: 40, opacity: 0.14 },
      { width: 22, opacity: 0.3 },
      { width: 10, opacity: 1 },
    ],
    low: 0.55,
    ms: 600,
  },
  thin: {
    layers: [
      { width: 20, opacity: 0.08 },
      { width: 12, opacity: 0.2 },
      { width: 6, opacity: 0.9 },
    ],
    low: 0.68,
    ms: 2000,
  },
};

/**
 * The drawn form of a color, less saturated and less bright to spare the screen. The brighter a
 * color is, the more it is dimmed.
 */
export function softColor(hex: string): string {
  const channels = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
  const grey = 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  const dim = 0.9 - (0.2 * grey) / 255;
  return `#${channels
    .map((c) => Math.round((grey + (c - grey) * 0.8) * dim).toString(16).padStart(2, '0'))
    .join('')}`;
}

const TONES: Record<Exclude<Tone, 'eye'>, string> = {
  white: softColor('#f2f2f5'),
  red: softColor('#ff5a4a'),
  water: softColor('#7fdcff'),
  pink: softColor('#ff6f9c'),
};

export const toneColor = (tone: Tone, eyeColor: string) =>
  tone === 'eye' ? eyeColor : TONES[tone];

function box(x: number, y: number, w: number, h: number, changes: Partial<Box> = {}): Box {
  return { x, y, w, h, radii: [0, 0, 0, 0], rotate: 0, border: 0, opacity: 1, ...changes };
}

const round = (radius: number): Box['radii'] => [radius, radius, radius, radius];

/** A rounded bar given by its centre. */
const bar = (cx: number, cy: number, length: number, thickness: number, rotate: number) =>
  box(cx - length / 2, cy - thickness / 2, length, thickness, { radii: round(thickness / 2), rotate });

const oval = (x: number, y: number, w: number, h: number, opacity = 1) =>
  box(x, y, w, h, { radii: round(Math.min(w, h) / 2), opacity });

/** The parts of a shape inside `w` by `h`. `block` and `text` are drawn from the pose itself. */
export function shapeBoxes(shape: Shape, w: number, h: number): Box[] {
  switch (shape) {
    case 'ring':
      return [box(0, 0, w, h, { radii: round(Math.min(w, h) / 2), border: Math.min(w, h) * 0.2 })];
    case 'heart': {
      // Two bars with one round end each, whose square ends meet in the point.
      const size = Math.min(w, h / 0.896);
      const radius = 0.28 * size;
      const length = 0.871 * size;
      const top = (h - 0.896 * size) / 2;
      const slide = ((length - 2 * radius) / 2) * Math.SQRT1_2;
      return [-1, 1].map((side) =>
        box(
          w / 2 + side * (0.22 * size - slide) - radius,
          top + radius + slide - length / 2,
          2 * radius,
          length,
          { radii: [radius, radius, 0, 0], rotate: side * 45 },
        ),
      );
    }
    case 'cross':
      return [bar(w / 2, h / 2, w * 1.2, w * 0.24, 45), bar(w / 2, h / 2, w * 1.2, w * 0.24, -45)];
    case 'chevron': {
      const thickness = h * 0.22;
      const run = w - thickness;
      const length = Math.hypot(run, h / 2 - thickness / 2) + thickness;
      const angle = (Math.atan2(h / 2 - thickness / 2, run) * 180) / Math.PI;
      return [
        bar(w / 2, h / 4 + thickness / 4, length, thickness, angle),
        bar(w / 2, (h * 3) / 4 - thickness / 4, length, thickness, -angle),
      ];
    }
    case 'drop':
      return [box(0, 0, w, h, { radii: [0, w / 2, w / 2, w / 2], rotate: 45 })];
    case 'spark':
      return [
        bar(w / 2, h / 2, w, w * 0.16, 0),
        bar(w / 2, h / 2, h, w * 0.16, 90),
        box(w * 0.32, h * 0.32, w * 0.36, h * 0.36, { rotate: 45 }),
      ];
    case 'fly':
      return [
        oval(w * 0.02, 0, w * 0.46, h * 0.62, 0.55),
        oval(w * 0.52, 0, w * 0.46, h * 0.62, 0.55),
        oval(w * 0.3, h * 0.3, w * 0.4, h * 0.7),
      ];
    case 'block':
    case 'text':
      return [];
  }
}
