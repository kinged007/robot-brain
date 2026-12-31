import type { BrainState, Expression } from '../brain/types';

export type Eye = {
  width: number;
  height: number;
  color: string;
  topRadius: number;
  bottomRadius: number;
  /** Degrees, clockwise. */
  tilt: number;
  /** Ring width. Zero fills the eye. */
  ring: number;
};

export type Motion = 'blink' | 'scan' | 'pulse' | 'sway' | 'none';

export type Face = { eyes: [Eye, Eye]; motion: Motion };

export type FaceInput = {
  healthy: boolean;
  capturing: boolean;
  followUp: boolean;
  takingPhoto: boolean;
  state: BrainState;
  expression: Expression;
};

function eye(width: number, height: number, color: string, changes: Partial<Eye> = {}): Eye {
  const radius = Math.min(width, height) / 2;
  return {
    width,
    height,
    color,
    topRadius: radius,
    bottomRadius: radius,
    tilt: 0,
    ring: 0,
    ...changes,
  };
}

const pair = (both: Eye, motion: Motion): Face => ({ eyes: [both, both], motion });

function expressive(color: string, expression: Expression, motion: Motion): Face {
  switch (expression) {
    case 'happy':
      return pair(eye(110, 70, color, { topRadius: 55, bottomRadius: 8 }), motion);
    case 'sad': {
      const sad = eye(90, 75, color, { topRadius: 8, bottomRadius: 40 });
      return { eyes: [{ ...sad, tilt: -18 }, { ...sad, tilt: 18 }], motion };
    }
    case 'surprised':
      return pair(eye(130, 130, color), motion);
    case 'curious':
      return { eyes: [eye(80, 90, color), eye(110, 140, color)], motion };
    case 'neutral':
      return pair(eye(90, 110, color), motion);
  }
}

export function face({ healthy, capturing, followUp, takingPhoto, state, expression }: FaceInput): Face {
  if (takingPhoto || state === 'looking') {
    return pair(eye(130, 130, '#ffffff', { ring: 22 }), 'none');
  }
  if (state === 'moving') return pair(eye(120, 70, '#3ad5d5'), 'sway');
  // A capture stays open while its first part is transcribed, and speech waits until the user has
  // finished, so it goes before those states.
  if (capturing && healthy) return pair(eye(130, 170, '#4dffb0'), 'none');
  if (state === 'speaking') return expressive('#c58bff', expression, 'pulse');
  if (state === 'transcribing') return pair(eye(110, 44, '#ffd166'), 'scan');
  if (state === 'thinking') return pair(eye(56, 56, '#ffd166'), 'scan');
  if (!healthy) return pair(eye(100, 18, '#d5533a'), 'none');
  if (followUp) return pair(eye(110, 130, '#4dffb0', { ring: 12 }), 'blink');
  return expressive('#3a7bd5', expression, 'blink');
}

/** The size of the eyes for the area they have, which holds the widest pair and its movement at 1. */
export function eyeScale(width: number, height: number): number {
  return Math.min(width / 360, height / 240, 1.5);
}
