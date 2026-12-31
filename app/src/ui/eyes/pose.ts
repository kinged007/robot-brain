/** Poses are plain data, so that another device with a screen can draw the same eyes. */

export type Shape =
  | 'block'
  | 'ring'
  | 'heart'
  | 'cross'
  | 'chevron'
  | 'drop'
  | 'spark'
  | 'fly'
  | 'text';

export type Tone = 'eye' | 'white' | 'red' | 'water' | 'pink';

/** Lengths are in units of the shorter side of the area, angles in degrees clockwise. */
export type Part = {
  id: string;
  shape: Shape;
  /** Offset of the centre from the centre of the group. */
  dx: number;
  dy: number;
  w: number;
  h: number;
  /** Corner radii as a share of the size, up to 0.5. */
  radius: number;
  radiusBottom: number;
  /** Share of the height that each eyelid covers. */
  lidTop: number;
  lidBottom: number;
  angleTop: number;
  angleBottom: number;
  /** The lower eyelid has a round edge. */
  arched: boolean;
  tilt: number;
  opacity: number;
  tone: Tone;
  text?: string;
};

/**
 * A part in a group of `bw` by `bh`. `x` and `y` are the place of the group in the free space of
 * the area: 0 touches the left or top border and 1 the other one, in any orientation. Values
 * outside that range are partly or fully outside the area.
 */
export type Item = Part & { x: number; y: number; bw: number; bh: number };

export type Pose = Item[];

/**
 * `ms` is the time until the next frame. A `linear` frame moves at one speed for all of it, and
 * other frames arrive early and hold.
 */
export type Frame = { pose: Pose; ms: number; linear?: boolean };

export type Area = { width: number; height: number };

export function part(id: string, changes: Partial<Part> = {}): Part {
  return {
    id,
    shape: 'block',
    dx: 0,
    dy: 0,
    w: 0.27,
    h: 0.34,
    radius: 0.3,
    radiusBottom: changes.radius ?? 0.3,
    lidTop: 0,
    lidBottom: 0,
    angleTop: 0,
    angleBottom: 0,
    arched: false,
    tilt: 0,
    opacity: 1,
    tone: 'eye',
    ...changes,
  };
}

/** The group is as large as its parts, unless a size is given. */
export function at(parts: Part[], x: number, y: number, box?: [number, number]): Pose {
  const bw = box?.[0] ?? 2 * Math.max(...parts.map((p) => Math.abs(p.dx) + p.w / 2));
  const bh = box?.[1] ?? 2 * Math.max(...parts.map((p) => Math.abs(p.dy) + p.h / 2));
  return parts.map((p) => ({ ...p, x, y, bw, bh }));
}

/** Centre and size in the units of the area. */
export function place(item: Item, { width, height }: Area) {
  const unit = Math.min(width, height);
  const along = (position: number, size: number, box: number, offset: number) =>
    (box * unit) / 2 + position * (size - box * unit) + offset * unit;
  return {
    cx: along(item.x, width, item.bw, item.dx),
    cy: along(item.y, height, item.bh, item.dy),
    width: item.w * unit,
    height: item.h * unit,
  };
}
