/**
 * What the robot does by itself when it has been alone for a while. Each starts and ends in the
 * neutral look, and stays around the middle.
 */

import { EXPRESSIONS, pair, SPREAD } from './faces';
import { Frame, Gaze, Part, part } from './pose';
import { between, closed, eyes, Random } from './scenes';

const calm = (ms: number): Frame => ({ face: pair(), ms });

const ball = (id: string, dx: number, dy: number) =>
  part(id, { w: 0.08, h: 0.08, radius: 0.5, tone: 'white', dx, dy, loose: true });

const star = (id: string, dx: number, dy: number) =>
  part(id, { shape: 'spark', tone: 'white', dx, dy, w: 0.08, h: 0.08, loose: true });

function fly(random: Random): Frame[] {
  const bug = (dx: number, dy: number, opacity = 1) =>
    part('fly', { shape: 'fly', tone: 'white', w: 0.11, h: 0.09, dx, dy, opacity, loose: true });
  const watching = pair();
  const follow = (dx: number, dy: number): Gaze => ({ x: dx * 0.25, y: dy * 0.18 });
  const side = random() < 0.5 ? -1 : 1;
  const frames: Frame[] = [{ face: [...watching, bug(side * 0.48, -0.3, 0)], ms: 200 }];
  const start = between(random, 0, Math.PI);
  for (let i = 0; i < 9; i++) {
    const angle = start + side * i * 1.3;
    const dx = 0.42 * Math.cos(angle);
    const dy = 0.3 * Math.sin(angle);
    frames.push({ face: [...watching, bug(dx, dy)], gaze: follow(dx, dy), ms: 500, linear: true });
  }
  const crossed = (inwards: number, lid = 0) =>
    pair({ lidTop: lid }, { dx: -SPREAD + inwards }, { dx: SPREAD - inwards });
  frames.push(
    { face: [...crossed(0), bug(0, 0.08)], ms: 600, move: 500 },
    { face: [...crossed(0.06), bug(0, 0.08)], ms: 1100, move: 400 },
    { face: [...closed(crossed(0.06)), bug(0, 0.08)], ms: 110, move: 90 },
    { face: [...watching, bug(side * 0.45, -0.34)], ms: 300, move: 250 },
    { face: [...EXPRESSIONS.annoyed(), bug(side * 0.5, -0.4, 0)], ms: 1200 },
    calm(600),
  );
  return frames;
}

function sneeze(): Frame[] {
  const tickle = (lid: number, h: number, tilt: number) =>
    pair({ h, lidBottom: lid, arched: true }, { tilt: -tilt }, { tilt });
  const spray = (reach: number, opacity: number) =>
    [-3, -2, -1, 0, 1, 2, 3].map((i) =>
      part(`spray${i}`, {
        dx: i * 0.035 * reach,
        dy: 0.12 + reach * 0.05 + Math.abs(i % 2) * 0.05,
        w: 0.035,
        h: 0.035,
        radius: 0.5,
        tone: 'water',
        opacity,
        loose: true,
      }),
    );
  const up = (y: number): Gaze => ({ x: 0, y });
  const squeezed = pair({ w: 0.3, h: 0.05 });
  return [
    calm(500),
    { face: tickle(0.15, 0.34, 4), gaze: up(-0.02), ms: 600 },
    { face: tickle(0.3, 0.37, 8), gaze: up(-0.04), ms: 700, move: 500 },
    calm(500),
    { face: tickle(0.45, 0.42, 14), gaze: up(-0.08), ms: 900, move: 700 },
    { face: [...squeezed, ...spray(1, 0)], gaze: up(0.06), ms: 160, move: 150 },
    { face: [...squeezed, ...spray(3, 1)], gaze: up(0.06), ms: 250 },
    { face: [...squeezed, ...spray(5, 0)], gaze: up(0.02), ms: 600, move: 500 },
    { face: pair({ h: 0.12, lidTop: 0.3 }), ms: 900 },
    { face: EXPRESSIONS.happy(), ms: 1200 },
    calm(500),
  ];
}

function juggle(): Frame[] {
  const spots = [
    [-0.3, 0],
    [0, -0.34],
    [0.3, 0],
    [0, -0.12],
  ];
  const small = pair({ w: 0.19, h: 0.22, dy: 0.14 }, { dx: -0.14 }, { dx: 0.14 });
  const balls = (beat: number) =>
    [0, 1, 2].map((i) => {
      const [dx, dy] = spots[(beat + i) % 4];
      return ball(`ball${i}`, dx, dy);
    });
  const watch = (beat: number): Gaze => ({ x: beat % 2 ? 0.03 : -0.03, y: -0.02 });
  const frames: Frame[] = [calm(200), { face: [...small, ...balls(0)], ms: 400 }];
  for (let beat = 1; beat <= 15; beat++) {
    frames.push({ face: [...small, ...balls(beat)], gaze: watch(beat), ms: 320, linear: true });
  }
  const dropped = [ball('ball0', -0.13, 0.12), ball('ball1', -0.3, 0.34), ball('ball2', 0.3, 0.34)];
  const bonk = [
    part('left', { shape: 'cross', dx: -0.14, dy: 0.14, w: 0.2, h: 0.2 }),
    part('right', { dx: 0.14, dy: 0.14, w: 0.19, h: 0.05 }),
  ];
  frames.push(
    { face: [...bonk, ...dropped], ms: 1300, move: 250 },
    { face: EXPRESSIONS.annoyed(), ms: 1400 },
    calm(500),
  );
  return frames;
}

function dizzy(random: Random): Frame[] {
  const turn = random() < 0.5 ? -1 : 1;
  const frames: Frame[] = [calm(400)];
  for (let i = 1; i <= 24; i++) {
    const angle = turn * (i / 8) * Math.PI * 2;
    frames.push({
      face: pair(),
      gaze: { x: 0.12 * Math.sin(angle), y: -0.08 * Math.cos(angle) },
      ms: i > 16 ? 110 : 210 - i * 6,
      linear: true,
    });
  }
  for (let i = 0; i < 12; i++) {
    const stars: Part[] = [0, 1, 2].map((s) => {
      const angle = turn * (i / 6 + s / 3) * Math.PI * 2;
      return star(`star${s}`, Math.cos(angle) * 0.3, -0.24 + Math.sin(angle) * 0.07);
    });
    frames.push({
      face: [...pair({ shape: 'cross', w: 0.25, h: 0.25, tilt: turn * i * 45 }), ...stars],
      gaze: { x: i % 4 < 2 ? 0.05 : -0.05, y: 0 },
      ms: 270,
      linear: true,
    });
  }
  frames.push({ face: EXPRESSIONS.happy(), ms: 1000 }, calm(500));
  return frames;
}

/** Stares at the person, and blinks first. */
function staring(random: Random): Frame[] {
  const stare = (size: number, lid = 0, sweat?: number): Part[] => [
    ...pair({ w: size, h: size * 1.2, radius: 0.36, lidTop: lid }),
    ...(sweat === undefined
      ? []
      : [part('sweat', { shape: 'drop', tone: 'water', dx: 0.42, dy: sweat, w: 0.07, h: 0.07, loose: true })]),
  ];
  const frames: Frame[] = [
    calm(500),
    { face: stare(0.26, 0.3), ms: 700 },
    { face: stare(0.3), ms: 2200, move: 600 },
    { face: stare(0.32, 0, -0.18), ms: 700 },
    { face: stare(0.32, 0, 0.1), ms: 1600, move: 1500, linear: true },
  ];
  for (let i = 0; i < 12; i++) {
    frames.push({
      face: stare(0.33, i > 7 ? 0.15 : 0, 0.14),
      gaze: { x: (i % 2 ? 0.012 : -0.012) * (1 + i / 8), y: 0 },
      ms: 80,
      linear: true,
    });
  }
  const shut = eyes(pair({ w: 0.3 }, { tilt: 12 }, { tilt: -12 }), () => ({ h: 0.05 }));
  frames.push(
    { face: shut, ms: between(random, 900, 1300), move: 90 },
    { face: EXPRESSIONS.sad(), ms: 1200 },
    calm(500),
  );
  return frames;
}

export const ACTS = { fly, sneeze, juggle, staring, dizzy };

export type ActName = keyof typeof ACTS;
