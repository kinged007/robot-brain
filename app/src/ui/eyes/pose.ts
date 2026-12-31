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
  /** Offset of the centre from the middle of the area. */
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
  /** Does not move with the gaze. */
  loose?: boolean;
  /**
   * The place of a group of `bw` by `bh` around the part: -1 touches the left or top border and 1
   * the other one, in any orientation. 0 is the middle. `dx` and `dy` come on top.
   */
  px: number;
  py: number;
  bw: number;
  bh: number;
};

export type Gaze = { x: number; y: number };

/**
 * The whole face wanders this far, on top of the gaze and too slowly to notice, so that the same
 * pixels are not lit all the time.
 */
export const DRIFT = { limit: 0.03, ms: 60000 };

export const driftTarget = (random: () => number): Gaze => ({
  x: (random() * 2 - 1) * DRIFT.limit,
  y: (random() * 2 - 1) * DRIFT.limit,
});

/** How far the eyes look from the middle outside acts. */
export const GAZE_LIMIT: Gaze = { x: 0.12, y: 0.08 };

export type Frame = {
  face: Part[];
  /** Straight ahead if not given. */
  gaze?: Gaze;
  /** How long until the next frame. */
  ms: number;
  /** How long the parts take to get there. */
  move?: number;
  /** At one speed. Otherwise they start and end slowly. */
  linear?: boolean;
  /** Comes with a blink. */
  wink?: boolean;
};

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
    px: 0,
    py: 0,
    bw: 0,
    bh: 0,
    ...changes,
  };
}

export type Area = { width: number; height: number };
