/** What the robot does by itself when nothing happens for a while. */

import { EXPRESSIONS, pair, SPREAD } from './faces';
import { at, Frame, Part, part, Pose } from './pose';
import { between, blink, closed, frame, pick, Random } from './scenes';

const ball = (id: string, size = 0.08, changes: Partial<Part> = {}) =>
  part(id, { w: size, h: size, radius: 0.5, tone: 'white', ...changes });

const star = (id: string, dx: number, dy: number, size = 0.08) =>
  part(id, { shape: 'spark', tone: 'white', dx, dy, w: size, h: size });

const face = (parts: Part[], x = 0.5, y = 0.5) => at(parts, x, y);

/** Plays against itself, with its eyes as the two bats. */
function pong(random: Random): Frame[] {
  const bat = (id: string, x: number, y: number, changes: Partial<Part> = {}) =>
    at([part(id, { w: 0.1, h: 0.34, radius: 0.5, ...changes })], x, y);
  const court = (x: number, y: number, left: number, right: number): Pose => [
    // The ball turns at the face of a bat, so its box is wider than the ball.
    ...bat('left', 0, left),
    ...bat('right', 1, right),
    ...at([ball('ball')], x, y, [0.28, 0.08]),
  ];
  let left = 0.5;
  let right = 0.5;
  const frames = [frame(court(0.5, 0.5, left, right), 700)];
  let wall = random() < 0.5 ? 0 : 1;
  for (let turn = 0; turn < 6; turn++) {
    const toLeft = turn % 2 === 0;
    const y = between(random, 0.1, 0.9);
    frames.push(frame(court(0.5, wall, left, right), 420, true));
    if (toLeft) left = y;
    else right = y;
    frames.push(frame(court(toLeft ? 0 : 1, y, left, right), 420, true));
    wall = 1 - wall;
  }
  left = 0;
  frames.push(frame(court(0.5, wall, left, right), 420, true));
  const past = [...bat('left', 0, left), ...bat('right', 1, right), ...at([ball('ball')], 0, 0.9)];
  frames.push(frame(past, 420, true));
  frames.push(frame(face(EXPRESSIONS.annoyed()), 1600));
  return frames;
}

function fly(random: Random): Frame[] {
  const bug = (x: number, y: number) =>
    at([part('fly', { shape: 'fly', tone: 'white', w: 0.12, h: 0.095 })], x, y);
  const watching = () => pair({ w: 0.24, h: 0.3 });
  const frames: Frame[] = [];
  let x = 1.3;
  let y = between(random, 0, 0.4);
  frames.push(frame([...face(watching()), ...bug(x, y)], 300));
  for (let i = 0; i < 11; i++) {
    x = random();
    y = random();
    frames.push(frame([...face(watching(), 0.5, 0.5), ...bug(x, y)], 260, true));
    // Towards the fly, but not onto it.
    const towards = (at: number) => 0.5 + (at - 0.5) * 0.45;
    frames.push(frame([...face(watching(), towards(x), towards(y)), ...bug(x, y)], 240));
  }
  const nose = (crossed: number, lid: number) =>
    face([
      ...pair({ w: 0.22, h: 0.3, lidTop: lid }, { dx: -SPREAD + crossed }, { dx: SPREAD - crossed }),
      part('fly', { shape: 'fly', tone: 'white', w: 0.12, h: 0.095, dy: 0.08 }),
    ]);
  frames.push(frame(nose(0, 0), 700));
  frames.push(frame(nose(0.07, 0), 500), frame(nose(0.07, 0), 900), frame(nose(0.07, 0.3), 600));
  frames.push(frame([...face(closed(watching())), ...bug(0.5, 0.45)], 90));
  frames.push(frame([...face(EXPRESSIONS.surprised()), ...bug(0.8, 0)], 250));
  frames.push(frame([...face(EXPRESSIONS.annoyed(), 0.7, 0.3), ...bug(1.4, -0.3)], 700));
  frames.push(frame(face(EXPRESSIONS.annoyed()), 1200));
  return frames;
}

/** Leaves the area and looks back in over the borders. */
function peek(random: Random): Frame[] {
  const calm = pair({ w: 0.24, h: 0.3 });
  const side = random() < 0.5 ? -1 : 1;
  const near = side < 0 ? 0 : 1;
  const y = between(random, 0.1, 0.9);
  // `outX` and `outY` are how far past the border the face is, as a share of its own size.
  const out = (x: number, atY: number, outX: number, outY = 0, parts = calm): Pose =>
    at(parts, x, atY).map((item) => ({
      ...item,
      dx: item.dx + outX * item.bw,
      dy: item.dy + outY * item.bh,
    }));
  return [
    frame(out(near, 0.5, side * 1.1), 700),
    frame(out(near, y, side * 1.1), 500),
    frame(out(near, y, side * 0.55), 600),
    frame(out(near, y, side * 0.55), 700),
    frame(out(near, y, side * 1.1), 150),
    frame(out(1 - near, 1 - y, -side * 1.1), 500),
    frame(out(1 - near, 1 - y, -side * 0.45), 800),
    ...blink(calm, 0.5, 0.5).map((f, i) =>
      frame(out(1 - near, 1 - y, -side * 0.45, 0, i ? calm : closed(calm)), f.ms),
    ),
    frame(out(1 - near, 1 - y, -side * 1.1), 150),
    frame(out(0.5, 0, 0, -1.2), 600),
    frame(out(0.5, 0, 0, -0.45), 700),
    frame(out(0.5, 0, 0, -0.45), 600),
    frame(out(0.5, 1, 0, 1.2), 250),
    frame(out(0.5, 1, 0, 0.45), 600),
    frame(face(EXPRESSIONS.excited()), 220),
    frame(face(EXPRESSIONS.laughing(), 0.5, 0.45), 300),
    frame(face(EXPRESSIONS.laughing(), 0.5, 0.55), 200),
    frame(face(EXPRESSIONS.laughing(), 0.5, 0.45), 200),
    frame(face(EXPRESSIONS.happy()), 900),
  ];
}

/** One eye chases the other around the borders. */
function chase(): Frame[] {
  const corners = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  const one = (id: string, corner: number, changes: Partial<Part>) =>
    at([part(id, { w: 0.2, h: 0.2, radius: 0.5, ...changes })], ...(corners[corner % 4] as [number, number]));
  const hunter = { w: 0.24, h: 0.24, lidTop: 0.4, angleTop: 26 };
  const frames = [frame(face(pair({ w: 0.22, h: 0.22, radius: 0.5 })), 500)];
  for (let step = 0; step < 9; step++) {
    frames.push(
      frame([...one('left', step, hunter), ...one('right', step + 1, {})], 430 - step * 20, true),
    );
  }
  // The hunted one turns around, and now the hunter runs.
  for (let step = 8; step > 3; step--) {
    frames.push(
      frame(
        [...one('left', step, { w: 0.16, h: 0.16 }), ...one('right', step + 1, { ...hunter, angleTop: -26 })],
        260,
        true,
      ),
    );
  }
  const bump = pair({ shape: 'cross', w: 0.22, h: 0.22 }, { dx: -0.12 }, { dx: 0.12 });
  frames.push(
    frame(face(pair({ w: 0.2, h: 0.3 }, { dx: -0.1 }, { dx: 0.1 })), 350, true),
    frame(face([...bump, star('star0', 0, -0.2, 0.15)]), 120),
    frame(face([...bump, star('star0', 0, -0.26, 0.1)]), 1100),
    frame(face(EXPRESSIONS.confused()), 1200),
  );
  return frames;
}

/** Bounces around like an old screen saver, and in the end hits a corner exactly. */
function screensaver(random: Random): Frame[] {
  const small = () => pair({ w: 0.16, h: 0.2, dx: -0.11 }, {}, { dx: 0.11 });
  // Made backwards from the corner, so that the last bounce is in it.
  let x = 0;
  let y = 0;
  let vx = 1;
  let vy = between(random, 0.55, 0.8);
  const path = [[x, y]];
  for (let i = 0; i < 9; i++) {
    const tx = ((vx > 0 ? 1 : 0) - x) / vx;
    const ty = ((vy > 0 ? 1 : 0) - y) / vy;
    const t = Math.min(tx, ty);
    x = Math.min(1, Math.max(0, x + vx * t));
    y = Math.min(1, Math.max(0, y + vy * t));
    if (tx <= ty) vx = -vx;
    if (ty <= tx) vy = -vy;
    path.push([x, y]);
  }
  path.reverse();
  const frames = [frame(face(small(), path[0][0], path[0][1]), 700)];
  for (let i = 1; i < path.length; i++) {
    const length = Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
    frames.push(frame(face(small(), path[i][0], path[i][1]), 150 + length * 850, true));
  }
  const cheer = [...EXPRESSIONS.happy(), star('star0', -0.36, -0.2, 0.13), star('star1', 0.34, -0.24, 0.1)];
  frames.push(
    frame(face(EXPRESSIONS.amazed(), 0, 0), 250),
    frame(face(cheer, 0.5, 0.4), 250),
    frame(face(cheer, 0.5, 0.6), 250),
    frame(face(cheer, 0.5, 0.4), 250),
    frame(face(cheer), 900),
  );
  return frames;
}

function sneeze(): Frame[] {
  const calm = pair();
  const tickle = (lid: number, h: number, tilt: number) =>
    pair({ h, lidBottom: lid, arched: true }, { tilt: -tilt }, { tilt });
  const spray = (reach: number, opacity: number) =>
    [-3, -2, -1, 0, 1, 2, 3].map((i) =>
      ball(`spray${i}`, 0.035, {
        dx: i * 0.04 * reach,
        dy: 0.1 + reach * 0.07 + Math.abs(i % 2) * 0.05,
        tone: 'water',
        opacity,
      }),
    );
  const thrown = pair({ w: 0.11, h: 0.07, dx: -0.09, radius: 0.5 }, { tilt: 25 }, { dx: 0.09, tilt: -25 });
  return [
    frame(face(calm), 500),
    frame(face(tickle(0.15, 0.34, 4)), 500),
    frame(face(tickle(0.3, 0.38, 8), 0.5, 0.4), 600),
    frame(face(calm), 300),
    frame(face(tickle(0.25, 0.4, 10), 0.5, 0.4), 500),
    frame(face(tickle(0.45, 0.46, 14), 0.5, 0.25), 800),
    frame([...face(pair({ h: 0.05, w: 0.34, radius: 0.5 }), 0.5, 0.75), ...face(spray(1, 1), 0.5, 0.75)], 90),
    frame([...face(thrown, 0.5, 0.05), ...face(spray(3.5, 0.6), 0.5, 0.75)], 220),
    frame([...face(thrown, 0.5, 0.05), ...face(spray(5, 0), 0.5, 0.9)], 800),
    frame(face(pair({ h: 0.12, lidTop: 0.3 }, { tilt: -8 }), 0.35, 0.3), 700),
    frame(face(EXPRESSIONS.confused(), 0.6, 0.45), 700),
    ...blink(calm, 0.5, 0.5),
    frame(face(EXPRESSIONS.happy()), 800),
  ];
}

function juggle(): Frame[] {
  const spots = [
    { dx: -0.3, dy: 0.02 },
    { dx: 0, dy: -0.34 },
    { dx: 0.3, dy: 0.02 },
    { dx: 0, dy: -0.1 },
  ];
  const box: [number, number] = [0.8, 0.78];
  const small = (look: number, up = 0.2) =>
    pair({ w: 0.19, h: 0.22, dy: up }, { dx: -0.14 + look }, { dx: 0.14 + look });
  const balls = (beat: number) =>
    [0, 1, 2].map((i) => ball(`ball${i}`, 0.09, spots[(beat + i) % 4]));
  const frames: Frame[] = [];
  for (let beat = 0; beat < 16; beat++) {
    const top = [0, 1, 2].find((i) => (beat + i) % 4 === 1);
    frames.push(
      frame(
        at([...small(top === undefined ? 0.04 : 0, top === undefined ? 0.2 : 0.17), ...balls(beat)], 0.5, 0.5, box),
        270,
      ),
    );
  }
  const dropped = (dy: number, x: number) => [
    ball('ball0', 0.09, { dx: x, dy }),
    ball('ball1', 0.09, { dx: -0.3, dy: 0.34 }),
    ball('ball2', 0.09, { dx: 0.3, dy: 0.34 }),
  ];
  const bonk = [
    part('left', { shape: 'cross', dx: -0.14, dy: 0.2, w: 0.2, h: 0.2 }),
    part('right', { dx: 0.14, dy: 0.2, w: 0.19, h: 0.05, radius: 0.5 }),
  ];
  frames.push(
    frame(at([...small(-0.02), ...dropped(-0.34, -0.14)], 0.5, 0.5, box), 400),
    frame(at([...bonk, ...dropped(0.04, -0.14)], 0.5, 0.5, box), 220, true),
    frame(at([...bonk, ...dropped(-0.12, -0.22)], 0.5, 0.5, box), 250),
    frame(at([...bonk, ...dropped(0.34, -0.3)], 0.5, 0.5, box), 900),
    frame(face(EXPRESSIONS.annoyed()), 1400),
  );
  return frames;
}

function dizzy(random: Random): Frame[] {
  const calm = pair({ w: 0.22, h: 0.26 });
  const turn = random() < 0.5 ? -1 : 1;
  const frames = [frame(face(calm), 400)];
  const steps = 24;
  for (let i = 1; i <= steps; i++) {
    const angle = turn * (i / 8) * Math.PI * 2;
    frames.push(
      frame(
        face(calm, 0.5 + 0.5 * Math.sin(angle), 0.5 - 0.5 * Math.cos(angle)),
        i > 16 ? 90 : 190 - i * 6,
        true,
      ),
    );
  }
  const seeing = (i: number, x: number) =>
    at(
      [
        ...pair({ shape: 'cross', w: 0.25, h: 0.25, tilt: turn * i * 90 }),
        ...[0, 1, 2].map((s) => {
          const angle = turn * (i / 4 + s / 3) * Math.PI * 2;
          return star(`star${s}`, Math.cos(angle) * 0.3, -0.24 + Math.sin(angle) * 0.07);
        }),
      ],
      x,
      0.5,
      [0.8, 0.64],
    );
  for (let i = 0; i < 10; i++) frames.push(frame(seeing(i, 0.5 + (i % 2 ? 0.18 : -0.18)), 330));
  for (const x of [0.2, 0.8, 0.3, 0.7]) frames.push(frame(face(pair({ h: 0.08, radius: 0.5 }), x), 90));
  frames.push(...blink(pair(), 0.5, 0.5), frame(face(EXPRESSIONS.happy()), 800));
  return frames;
}

/** Stares at the person, and blinks first. */
function staring(random: Random): Frame[] {
  const stare = (size: number, lid = 0, shake = 0, sweat?: number) =>
    face(
      [
        ...pair({ w: size, h: size * 1.2, radius: 0.45, lidTop: lid }),
        ...(sweat === undefined
          ? []
          : [part('sweat', { shape: 'drop', tone: 'water', dx: 0.42, dy: sweat, w: 0.07, h: 0.07 })]),
      ],
      0.5 + shake,
    );
  const frames = [
    frame(stare(0.24), 500),
    frame(stare(0.24, 0.3), 700),
    frame(stare(0.3), 400),
    frame(stare(0.32), 2500),
    frame(stare(0.32, 0, 0, -0.18), 500),
    frame(stare(0.33, 0, 0, 0.1), 1800),
    frame(stare(0.32, 0.4, 0, 0.16), 300),
    frame(stare(0.34, 0, 0, 0.2), 200),
  ];
  for (let i = 0; i < 16; i++) {
    frames.push(frame(stare(0.34, i > 10 ? 0.15 : 0, (i % 2 ? 0.02 : -0.02) * (1 + i / 8), 0.2), 70));
  }
  const shut = pair({ h: 0.05, w: 0.3, radius: 0.5 }, { tilt: 12 }, { tilt: -12 });
  frames.push(
    frame(face(shut), 90),
    frame(face(shut), 1300),
    frame(face(EXPRESSIONS[pick(random, ['sad', 'annoyed', 'shy'] as const)]()), 1800),
    ...blink(pair(), 0.5, 0.5),
  );
  return frames;
}

export const ACTS = {
  pong,
  fly,
  peek,
  chase,
  screensaver,
  sneeze,
  juggle,
  dizzy,
  staring,
};

export type ActName = keyof typeof ACTS;

/** The acts that leave the area on purpose. */
export const HIDING: ActName[] = ['peek'];
