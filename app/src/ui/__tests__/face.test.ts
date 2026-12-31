import type { BrainState } from '../../brain/types';
import { eyeScale, face, FaceInput } from '../face';

const input: FaceInput = {
  healthy: true,
  capturing: false,
  followUp: false,
  takingPhoto: false,
  state: 'idle',
  expression: 'neutral',
};

test('listening, thinking, speaking and idle all differ', () => {
  const faces = [
    face(input),
    face({ ...input, capturing: true }),
    face({ ...input, followUp: true }),
    face({ ...input, state: 'thinking' }),
    face({ ...input, state: 'speaking' }),
  ].map((f) => JSON.stringify(f.eyes));
  expect(new Set(faces).size).toBe(faces.length);
});

test.each<BrainState>(['idle', 'transcribing', 'thinking', 'speaking'])(
  'an open capture shows listening while %s',
  (state) => {
    expect(face({ ...input, state, capturing: true })).toEqual(face({ ...input, capturing: true }));
  },
);

test('a photo is always shown', () => {
  const looking = face({ ...input, state: 'looking' });
  expect(face({ ...input, state: 'speaking', takingPhoto: true })).toEqual(looking);
  expect(looking.eyes[0].ring).toBeGreaterThan(0);
});

test('each expression has its own idle eyes', () => {
  const expressions = ['neutral', 'happy', 'sad', 'surprised', 'curious'] as const;
  const faces = expressions.map((expression) => JSON.stringify(face({ ...input, expression })));
  expect(new Set(faces).size).toBe(expressions.length);
});

test('the eyes fit the area in both orientations', () => {
  expect(eyeScale(360, 500)).toBe(1);
  expect(eyeScale(640, 168)).toBeCloseTo(0.7);
  expect(eyeScale(1200, 900)).toBe(1.5);
});
