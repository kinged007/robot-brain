/**
 * Turns shots into targets for values that live as long as their part, so that every movement goes
 * on from where the last one is. The renderer supplies the values.
 */

import type { Shot } from './director';
import { pair } from './faces';
import { DRIFT, Part } from './pose';
import { createStore } from '../createStore';

export const BLINK = { close: 90, open: 160 };
export const SLOW_BLINK = { close: 180, open: 280 };
const FADE_MS = 200;
/** Faded eyes show at this much of their brightness. */
export const FADED = 0.6;
export const IDLE_FADE = { out: 8000, back: 150 };
/** A larger change of the corners needs new views. */
const RADIUS_STEP = 0.13;

export type Value = {
  set(to: number): void;
  /** Starts at the present value. `linear` is at one speed, otherwise it eases in and out. */
  to(to: number, ms: number, linear?: boolean, done?: () => void): void;
};

const CHANNELS = [
  'x',
  'y',
  'px',
  'py',
  'sx',
  'sy',
  'tilt',
  'opacity',
  'lidTop',
  'lidBottom',
  'angleTop',
  'angleBottom',
] as const;

export type Channel = (typeof CHANNELS)[number];

export type Node<V extends Value> = {
  key: string;
  /** What the views are built from. `sx` and `sy` are relative to its size. */
  spec: Part;
  values: Record<Channel, V>;
};

type Held<V extends Value> = {
  /** Replaced only when the views have to be built again. */
  node: Node<V>;
  /** The last one asked for. */
  part: Part;
  targets: Record<Channel, number>;
  present: boolean;
};

/** `px` and `py` are scaled by half the area, and `x` and `y` by its shorter side. */
const targetsOf = (part: Part, spec: Part): Record<Channel, number> => ({
  // Keeps the group inside the borders, also while the face drifts.
  x: part.dx - part.px * (part.bw / 2 + DRIFT.limit),
  y: part.dy - part.py * (part.bh / 2 + DRIFT.limit),
  px: part.px,
  py: part.py,
  sx: part.w / spec.w,
  sy: part.h / spec.h,
  tilt: part.tilt,
  opacity: part.opacity,
  lidTop: part.lidTop,
  lidBottom: part.lidBottom,
  angleTop: part.angleTop,
  angleBottom: part.angleBottom,
});

const isEye = (part: Part) => part.id === 'left' || part.id === 'right';
const EYE = pair()[0];
/** Eye blocks are built at one size, so that their corners do not depend on the shape they had then. */
const specOf = (part: Part): Part =>
  isEye(part) && part.shape === 'block' ? { ...part, w: EYE.w, h: EYE.h } : part;
const keyOf = (part: Part) =>
  isEye(part) ? part.id : `${part.id} ${part.shape} ${part.tone} ${part.text ?? ''}`;

/** Whether the views of an eye can be moved into the shape, or have to be built again. */
export function canMorph(spec: Part, lidBottom: number, part: Part): boolean {
  return (
    spec.shape === part.shape &&
    Math.abs(spec.radius - part.radius) <= RADIUS_STEP &&
    Math.abs(spec.radiusBottom - part.radiusBottom) <= RADIUS_STEP &&
    (spec.arched === part.arched || lidBottom === 0 || part.lidBottom === 0)
  );
}

export function createRig<V extends Value>(make: (initial: number) => V) {
  const gaze = { x: make(0), y: make(0) };
  /** 0 is open and 1 is shut. */
  const shut = make(0);
  /** A cover in the background color, for the fade of idle eyes. */
  const veil = make(0);
  let faded = false;
  const held = new Map<string, Held<V>>();
  const nodes = createStore<Node<V>[]>([]);
  let looking = { x: 0, y: 0 };
  let blinks = 0;
  let wasUrgent = false;
  /** The shot that waits for the eyes to close. */
  let pending: Shot | null = null;

  function add(part: Part, opacity: number): Held<V> {
    const spec = specOf(part);
    const targets = { ...targetsOf(part, spec), opacity };
    const values = Object.fromEntries(
      CHANNELS.map((channel) => [channel, make(targets[channel])]),
    ) as Record<Channel, V>;
    const item = { node: { key: keyOf(part), spec, values }, part, targets, present: true };
    held.set(item.node.key, item);
    return item;
  }

  const publish = () => nodes.set([...held.values()].map((item) => item.node));

  function move(item: Held<V>, channel: Channel, to: number, ms: number, linear?: boolean) {
    if (item.targets[channel] === to) return;
    item.targets[channel] = to;
    if (ms) item.node.values[channel].to(to, ms, linear);
    else item.node.values[channel].set(to);
  }

  const needsBuild = (part: Part) => {
    const item = isEye(part) ? held.get(part.id) : undefined;
    return Boolean(item && !canMorph(item.node.spec, item.targets.lidBottom, part));
  };

  function commit(shot: Shot) {
    let changed = false;
    const seen = new Set<string>();
    for (const part of shot.face) {
      const key = keyOf(part);
      seen.add(key);
      let item = held.get(key);
      if (!item) {
        item = add(part, 0);
        move(item, 'opacity', part.opacity, FADE_MS);
        changed = true;
        continue;
      }
      // Built again while the eyes are shut, or at once for something urgent.
      const rebuild = needsBuild(part);
      const { spec } = item.node;
      const arch = part.lidBottom > 0 && item.targets.lidBottom === 0 && spec.arched !== part.arched;
      if (rebuild || arch) {
        item.node = { ...item.node, spec: rebuild ? specOf(part) : { ...spec, arched: part.arched } };
        changed = true;
      }
      const targets = targetsOf(part, item.node.spec);
      for (const channel of CHANNELS) {
        const fading = channel === 'opacity';
        const placed = channel === 'x' || channel === 'y' || channel === 'px' || channel === 'py';
        // A part that was away appears where it belongs, and new views have their shape at once.
        const ms = !item.present ? (fading ? FADE_MS : 0) : rebuild && !placed ? 0 : shot.move;
        move(item, channel, targets[channel], ms, shot.linear);
      }
      item.present = true;
      item.part = part;
    }
    for (const [key, item] of held) {
      if (seen.has(key) || !item.present) continue;
      item.present = false;
      move(item, 'opacity', 0, FADE_MS);
    }
    if (changed) publish();
  }

  /** A morph keeps the corners, so they are made exact while the eyes are shut. */
  function sharpen() {
    let changed = false;
    for (const item of held.values()) {
      const { spec } = item.node;
      const { radius, radiusBottom } = item.part;
      if (!isEye(item.part) || (spec.radius === radius && spec.radiusBottom === radiusBottom)) continue;
      item.node = { ...item.node, spec: { ...spec, radius, radiusBottom } };
      changed = true;
    }
    if (changed) publish();
  }

  function blink(times: typeof BLINK, closed?: () => void) {
    shut.to(1, times.close, false, () => {
      closed?.();
      sharpen();
      shut.to(0, times.open);
    });
  }

  for (const part of pair()) add(part, 1);
  publish();

  return {
    gaze,
    shut,
    veil,
    subscribe: nodes.subscribe,
    nodes: nodes.get,
    apply(shot: Shot) {
      const blinking = shot.blink !== blinks;
      blinks = shot.blink;
      const becameUrgent = Boolean(shot.urgent) && !wasUrgent;
      wasUrgent = Boolean(shot.urgent);
      if (shot.faded !== faded) {
        faded = shot.faded;
        veil.to(faded ? 1 - FADED : 0, faded ? IDLE_FADE.out : IDLE_FADE.back, true);
      }
      if (shot.gaze.x !== looking.x || shot.gaze.y !== looking.y) {
        looking = shot.gaze;
        gaze.x.to(looking.x, shot.move, shot.linear);
        gaze.y.to(looking.y, shot.move, shot.linear);
      }
      if (shot.urgent) {
        // Open now, also in the middle of a blink.
        if (!blinking && (becameUrgent || pending)) shut.to(0, BLINK.close);
        pending = null;
        commit(shot);
      } else if (pending) {
        pending = shot;
        return;
      } else if (shot.face.some(needsBuild)) {
        pending = shot;
        blink(BLINK, () => {
          const waiting = pending;
          pending = null;
          if (waiting) commit(waiting);
        });
        return;
      } else commit(shot);
      if (blinking) blink(shot.slowBlink ? SLOW_BLINK : BLINK);
    },
  };
}
