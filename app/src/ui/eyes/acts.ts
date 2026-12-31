/**
 * What the robot does by itself when it has been alone for a while. Each starts and ends in the
 * neutral look in the middle.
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
  const frames: Frame[] = [{ face: [...watching, bug(side * 0.4, -0.3, 0)], ms: 200 }];
  const start = between(random, 0, Math.PI);
  for (let i = 0; i < 9; i++) {
    const angle = start + side * i * 1.3;
    const dx = 0.4 * Math.cos(angle);
    const dy = 0.3 * Math.sin(angle);
    frames.push({ face: [...watching, bug(dx, dy)], gaze: follow(dx, dy), ms: 500, linear: true });
  }
  const crossed = (inwards: number, lid = 0) =>
    pair({ lidTop: lid }, { dx: -SPREAD + inwards }, { dx: SPREAD - inwards });
  frames.push(
    { face: [...crossed(0), bug(0, 0.08)], ms: 600, move: 500 },
    { face: [...crossed(0.06), bug(0, 0.08)], ms: 1100, move: 400 },
    { face: [...closed(crossed(0.06)), bug(0, 0.08)], ms: 110, move: 90 },
    { face: [...watching, bug(side * 0.4, -0.34)], ms: 300, move: 250 },
    { face: [...EXPRESSIONS.annoyed(), bug(side * 0.42, -0.4, 0)], ms: 1200 },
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

/** Makes one group of the parts and puts it at a place between the borders, see `Part`. */
function at(parts: Part[], px: number, py: number): Part[] {
  const bw = 2 * Math.max(...parts.map((p) => Math.abs(p.dx) + p.w / 2));
  const bh = 2 * Math.max(...parts.map((p) => Math.abs(p.dy) + p.h / 2));
  return parts.map((p) => ({ ...p, px, py, bw, bh }));
}

/** Gets there in all of its time, so that paths have no stops. */
const travel = (face: Part[], ms: number): Frame => ({ face, ms, move: ms });
/** Like `travel`, at one speed. */
const run = (face: Part[], ms: number): Frame => ({ face, ms, linear: true });

/** Plays against itself, with its eyes as the two bats. */
function pong(random: Random): Frame[] {
  const bat = (id: string, side: number, y: number) =>
    at([part(id, { w: 0.1, h: 0.34, radius: 0.36 })], side, y);
  // The ball turns at the face of a bat, so its box is wider than the ball.
  const puck = (x: number, y: number) =>
    at([part('ball', { w: 0.08, h: 0.08, radius: 0.5, tone: 'white', loose: true })], x, y).map(
      (p) => ({ ...p, bw: 0.28 }),
    );
  const court = (x: number, y: number, left: number, right: number) => [
    ...bat('left', -1, left),
    ...bat('right', 1, right),
    ...puck(x, y),
  ];
  let left = 0;
  let right = 0;
  const frames = [calm(300), travel(court(0, 0, left, right), 900)];
  let wall = random() < 0.5 ? -1 : 1;
  for (let turn = 0; turn < 7; turn++) {
    const toLeft = turn % 2 === 0;
    const y = between(random, -0.8, 0.8);
    frames.push(run(court(0, wall, left, right), 550));
    if (toLeft) left = y;
    else right = y;
    frames.push(run(court(toLeft ? -1 : 1, y, left, right), 550));
    wall = -wall;
  }
  frames.push(run(court(0, wall, left, right), 550));
  // The right bat goes the wrong way.
  frames.push(run(court(1, 0.8, left, -1), 550));
  frames.push({ face: EXPRESSIONS.annoyed(), ms: 1400, move: 700 }, calm(600));
  return frames;
}

/** Leaves the screen and looks back in over the borders. */
function peek(random: Random): Frame[] {
  const small = pair({ w: 0.24, h: 0.3 });
  const side = random() < 0.5 ? -1 : 1;
  const y = between(random, -0.7, 0.7);
  /** `outX` and `outY` are how far past the border the face is, as a share of its own size. */
  const out = (px: number, py: number, outX: number, outY = 0, face = small) =>
    at(face, px, py).map((p) => ({
      ...p,
      dx: p.dx + outX * (p.bw + 0.1),
      dy: p.dy + outY * (p.bh + 0.1),
    }));
  /** Where nobody sees it, it can go anywhere at once. */
  const hide = (face: Part[]): Frame => ({ face, ms: 350, move: 0 });
  return [
    calm(300),
    travel(out(side, y, side), 900),
    hide(out(side, -y, side)),
    travel(out(side, -y, side * 0.5), 600),
    { face: out(side, -y, side * 0.5), ms: 900 },
    travel(out(side, -y, side), 300),
    hide(out(-side, y, -side)),
    travel(out(-side, y, -side * 0.4), 700),
    { face: out(-side, y, -side * 0.4, 0, closed(small)), ms: 110, move: 90 },
    { face: out(-side, y, -side * 0.4), ms: 700, move: 160 },
    travel(out(-side, y, -side), 250),
    hide(out(0, -1, 0, -1)),
    travel(out(0, -1, 0, -0.45), 700),
    { face: out(0, -1, 0, -0.45), ms: 800 },
    travel(out(0, -1, 0, -1), 300),
    hide(out(0, 1, 0, 1)),
    travel(out(0, 1, 0, 0.45), 700),
    { face: out(0, 1, 0, 0.45), ms: 600 },
    travel(EXPRESSIONS.laughing(), 500),
    travel(at(EXPRESSIONS.laughing(), 0, -0.12), 250),
    travel(at(EXPRESSIONS.laughing(), 0, 0.12), 300),
    travel(EXPRESSIONS.laughing(), 250),
    { face: EXPRESSIONS.happy(), ms: 900 },
    calm(600),
  ];
}

/** One eye chases the other along the borders, then the other way round. */
function chase(_: Random, aspect: number): Frame[] {
  const size = 0.22;
  // The free way along a horizontal and a vertical border, in units of the shorter side.
  const across = Math.max(aspect, 1) - size;
  const down = Math.max(1 / aspect, 1) - size;
  const lap = 2 * (across + down);
  const corners = [0, across, across + down, 2 * across + down];
  const point = (distance: number): [number, number] => {
    const s = ((distance % lap) + lap) % lap;
    if (s < corners[1]) return [(s / across) * 2 - 1, -1];
    if (s < corners[2]) return [1, ((s - corners[1]) / down) * 2 - 1];
    if (s < corners[3]) return [1 - ((s - corners[2]) / across) * 2, 1];
    return [-1, 1 - ((s - corners[3]) / down) * 2];
  };
  const gap = 0.6;
  const hunter = { lidTop: 0.4, angleTop: 26 };
  const eye = (id: string, distance: number, changes: Partial<Part>) =>
    at([part(id, { w: size, h: size, radius: 0.36, ...changes })], ...point(distance));
  const both = (s: number, first: Partial<Part>, second: Partial<Part>) => [
    ...eye('left', s, first),
    ...eye('right', s + gap, second),
  ];
  /** A frame ends wherever one of the two reaches a corner, so that neither cuts across. */
  const along = (from: number, to: number, speed: number, first: Partial<Part>, second: Partial<Part>) => {
    const low = Math.min(from, to);
    const high = Math.max(from, to);
    const turns = [-1, 0, 1, 2]
      .flatMap((n) => corners.flatMap((corner) => [corner + n * lap, corner + n * lap - gap]))
      .filter((s) => s > low + 0.01 && s < high - 0.01);
    const stops = [...turns, high, low].sort((a, b) => (to > from ? a - b : b - a));
    return stops
      .slice(1)
      .map((s, i) => run(both(s, first, second), (Math.abs(s - stops[i]) / speed) * 1000));
  };
  const turn = lap;
  const end = turn - lap / 2;
  const bump = pair({ shape: 'cross', w: 0.22, h: 0.22 }, { dx: -0.12 }, { dx: 0.12 });
  return [
    calm(300),
    travel(both(0, hunter, {}), 900),
    ...along(0, turn, 1.5, hunter, {}),
    { face: both(turn, {}, { ...hunter, angleTop: -26 }), ms: 450, move: 250 },
    ...along(turn, end, 1.8, { w: 0.17, h: 0.17 }, { ...hunter, angleTop: -26 }),
    travel(pair({ w: 0.2, h: 0.3 }, { dx: -0.1 }, { dx: 0.1 }), 700),
    { face: [...bump, star('star0', 0, -0.24)], ms: 1100 },
    { face: EXPRESSIONS.confused(), ms: 1200 },
    calm(600),
  ];
}

/** Bounces around like an old screen saver, and in the end hits a corner exactly. */
function screensaver(random: Random): Frame[] {
  const small = pair({ w: 0.16, h: 0.2 }, { dx: -0.11 }, { dx: 0.11 });
  // Made backwards from the corner, so that the last bounce is in it. All lengths are shares of
  // the free way, so the speed is the same on every leg.
  let x = -1;
  let y = -1;
  let vx = 1;
  let vy = between(random, 0.6, 0.85);
  const path = [{ x, y, t: 0 }];
  for (let i = 0; i < 7; i++) {
    const tx = (Math.sign(vx) - x) / vx;
    const ty = (Math.sign(vy) - y) / vy;
    const t = Math.min(tx, ty);
    x = Math.min(1, Math.max(-1, x + vx * t));
    y = Math.min(1, Math.max(-1, y + vy * t));
    if (tx <= ty) vx = -vx;
    if (ty <= tx) vy = -vy;
    path.push({ x, y, t });
  }
  const frames = [calm(300), travel(at(small, path[7].x, path[7].y), 900)];
  for (let i = 7; i > 0; i--) {
    frames.push(run(at(small, path[i - 1].x, path[i - 1].y), path[i].t * 750));
  }
  const cheer = [...EXPRESSIONS.happy(), star('star0', -0.36, -0.2), star('star1', 0.34, -0.24)];
  frames.push(
    { face: at(small, -1, -1), ms: 500 },
    travel(cheer, 800),
    travel(at(cheer, 0, -0.15), 250),
    travel(at(cheer, 0, 0.15), 300),
    travel(cheer, 250),
    { face: cheer, ms: 700 },
    calm(600),
  );
  return frames;
}

export const ACTS = { pong, fly, peek, chase, screensaver, sneeze, juggle, staring, dizzy };

export type ActName = keyof typeof ACTS;

/** The type of every act. `aspect` is the width of the area divided by its height. */
export type Act = (random: Random, aspect: number) => Frame[];
