import type { BrainState, Expression } from '../../brain/types';
import { ActName, ACTS } from './acts';
import { EXPRESSIONS, pair, startled } from './faces';
import { Frame, Gaze, Part } from './pose';
import * as scenes from './scenes';
import { between, pick, Random } from './scenes';

export const FIRST_ACT_MS = 3 * 60000;
/** An expression stays at least this long. */
export const MIN_EXPRESSION_MS = 1500;
export const LINGER_MS = 2500;
/** A robot woken by a loud noise sleeps again after this long. */
export const NAP_MS = 25000;
/** After this long without activity or a reaction, the eyes fade. */
export const FADE_AFTER_MS = 60000;
/** After this long without activity, the text of the last turn can make room for the eyes. */
export const SETTLE_MS = 15000;

export type Input = {
  healthy: boolean;
  capturing: boolean;
  followUp: boolean;
  takingPhoto: boolean;
  state: BrainState;
  expression: Expression;
  /** Changes with each new message. */
  messageId: number;
  noise: { id: number; loud: boolean } | null;
  voices: boolean;
  /** Zero is never. */
  sleepAfterMs: number;
};

type Scene = 'listening' | 'photo' | 'moving' | 'speaking' | 'thinking' | 'problem' | 'idle';

type Queued = Frame & {
  act?: ActName;
  /** The screen is dimmed for sleep. */
  dim?: boolean;
  /** Applied at once, also where that would otherwise take a blink. */
  urgent?: boolean;
  /** A reaction that a quiet noise does not interrupt. */
  held?: boolean;
  /** Comes with a blink. */
  wink?: boolean;
};

export type Memory = {
  started: boolean;
  scene: Scene;
  frame: Queued;
  /** When the frame is over. */
  until: number;
  queue: Queued[];
  expression: Expression;
  /** A new expression that has not been shown yet. */
  fresh: boolean;
  shown: Expression;
  shownAt: number;
  messageId: number;
  noiseId: number | null;
  voices: boolean;
  /** For acts and the captions. */
  idleSince: number;
  /** For sleep, which a noise can move on its own. */
  sleepSince: number;
  /** For the fade, which a reaction to a sound ends too. */
  brightSince: number;
  asleep: boolean;
  breaths: number;
  glanceAt: number;
  blinkAt: number;
  blinks: number;
  twice: boolean;
  lastAct: ActName | null;
  nextActAt: number;
};

export type Shot = Queued & {
  gaze: Gaze;
  move: number;
  /** A new number is a blink. */
  blink: number;
  slowBlink: boolean;
  /** When to call the director again. */
  wait: number;
  /** `strong` while a capture is open, `thin` while speech is heard without the wake word. */
  border: 'strong' | 'thin' | null;
  asleep: boolean;
  faded: boolean;
  settled: boolean;
};

const WAKE_MS = 700;
const FORWARD: Gaze = { x: 0, y: 0 };
const NEVER = Number.MAX_SAFE_INTEGER;

export const initialMemory = (now: number): Memory => ({
  started: false,
  scene: 'idle',
  frame: { face: pair(), ms: 0 },
  until: now,
  queue: [],
  expression: 'neutral',
  fresh: false,
  shown: 'neutral',
  shownAt: 0,
  messageId: 0,
  noiseId: null,
  voices: false,
  idleSince: now,
  sleepSince: now,
  brightSince: now,
  asleep: false,
  breaths: 0,
  glanceAt: now + 6000,
  blinkAt: now + 2000,
  blinks: 0,
  twice: false,
  lastAct: null,
  nextActAt: 0,
});

/** Something happened, such as a touch: ends sleep and any act. */
export const stir = (memory: Memory, now: number): Memory => ({
  ...memory,
  idleSince: now,
  sleepSince: now,
  brightSince: now,
  glanceAt: now + 8000,
  queue: [],
  until: now,
  asleep: false,
});

function sceneOf({ healthy, capturing, takingPhoto, state }: Input): Scene {
  // A capture stays open while its first part is transcribed, and speech waits until the user has
  // finished, so it goes before those states.
  if (capturing && healthy) return 'listening';
  if (takingPhoto || state === 'looking') return 'photo';
  if (state === 'transcribing') return 'thinking';
  if (state !== 'idle') return state;
  return healthy ? 'idle' : 'problem';
}

const neutral = (ms = 400): Queued => ({ face: pair(), ms });
/** The end of an expression. */
const back = (): Queued => ({ ...neutral(), wink: true });

const show = (face: Part[], ms: number, changes: Partial<Queued> = {}): Queued => ({
  face,
  ms,
  held: true,
  ...changes,
});

function glance(random: Random): Queued[] {
  const side = random() < 0.5 ? -1 : 1;
  const x = side * between(random, 0.06, 0.12);
  const y = between(random, -0.06, 0.05);
  return [{ face: pair(), ms: between(random, 700, 1500), gaze: { x, y }, move: 220 }, neutral()];
}

/** What a sound or a reply that has just ended brings up while nothing else is going on. */
function reactions(memory: Memory, input: Input, now: number, events: Events): Memory {
  const { noise, voicesBegan, replied } = events;
  // No act right after being disturbed.
  const disturbed = {
    nextActAt: Math.max(memory.nextActAt, now + FIRST_ACT_MS),
    glanceAt: now + 8000,
    brightSince: now,
    until: now,
  };
  if (noise?.loud) {
    return {
      ...memory,
      ...disturbed,
      asleep: false,
      sleepSince: memory.asleep ? now - input.sleepAfterMs + NAP_MS : memory.sleepSince,
      queue: [
        show(startled(), 400, { urgent: true, move: 120 }),
        show(EXPRESSIONS.confused(), 2000),
        back(),
      ],
    };
  }
  if (voicesBegan) {
    return {
      ...memory,
      ...disturbed,
      asleep: false,
      sleepSince: memory.asleep ? now : memory.sleepSince,
      queue: [show(EXPRESSIONS.curious(), 2000), back()],
    };
  }
  const young = now - memory.shownAt < MIN_EXPRESSION_MS;
  const expression =
    replied && input.expression === 'neutral' && young ? memory.shown : input.expression;
  if ((replied || memory.fresh) && expression !== 'neutral') {
    // The expression of the reply goes on, and then leaves with a blink.
    const rest = replied
      ? Math.max(LINGER_MS, memory.shownAt + MIN_EXPRESSION_MS - now)
      : LINGER_MS;
    return {
      ...memory,
      fresh: false,
      brightSince: now,
      shown: expression,
      shownAt: replied ? memory.shownAt : now,
      queue: [show(EXPRESSIONS[expression](), rest), back()],
      until: now,
    };
  }
  if (noise && !memory.asleep && !memory.frame.held) {
    const x = noise.id % 2 ? 0.11 : -0.11;
    return {
      ...memory,
      ...disturbed,
      queue: [{ face: pair(), ms: 800, gaze: { x, y: 0 }, move: 180 }, neutral()],
    };
  }
  return memory;
}

type Events = {
  noise: Input['noise'];
  voicesBegan: boolean;
  replied: boolean;
};

const BUSY = {
  listening: scenes.listening,
  photo: scenes.photo,
  moving: scenes.moving,
  problem: scenes.problem,
};

function next(memory: Memory, input: Input, now: number, random: Random): Memory {
  const { scene } = memory;
  if (scene === 'speaking') {
    const held = memory.shown !== 'neutral' && now - memory.shownAt < MIN_EXPRESSION_MS;
    const changes = input.expression !== memory.shown && !held;
    const shown = changes ? input.expression : memory.shown;
    return {
      ...memory,
      shown,
      shownAt: changes ? now : memory.shownAt,
      fresh: false,
      queue: scenes.speaking(shown, random),
    };
  }
  if (scene === 'thinking') return { ...memory, queue: scenes.thinking(memory.frame.ms === 0) };
  if (scene !== 'idle') return { ...memory, queue: BUSY[scene]() };

  if (memory.asleep) {
    const queue = scenes.breathe(memory.breaths).map((f) => ({ ...f, dim: true }));
    return { ...memory, queue, breaths: memory.breaths + 1 };
  }
  const alone = !input.followUp && !input.voices && now - memory.idleSince >= FIRST_ACT_MS;
  if (alone && now >= memory.nextActAt) {
    const names = (Object.keys(ACTS) as ActName[]).filter((name) => name !== memory.lastAct);
    const act = pick(random, names);
    return {
      ...memory,
      queue: ACTS[act](random).map((f) => ({ ...f, act })),
      lastAct: act,
      nextActAt: now + between(random, 4, 8) * 60000,
    };
  }
  if (now >= memory.glanceAt) {
    const gap = input.voices ? between(random, 4000, 8000) : between(random, 6000, 15000);
    return { ...memory, queue: glance(random), glanceAt: now + gap };
  }
  const sleepAt = input.sleepAfterMs ? memory.sleepSince + input.sleepAfterMs : NEVER;
  return { ...memory, queue: [neutral(Math.max(100, Math.min(memory.glanceAt, sleepAt) - now))] };
}

/** What to show now. Called when `wait` is over, and at once when the input changes. */
export function direct(
  previous: Memory,
  input: Input,
  now: number,
  random: Random,
): { memory: Memory; shot: Shot } {
  const scene = sceneOf(input);
  const changedScene = scene !== previous.scene;
  const newMessage = previous.started && input.messageId !== previous.messageId;
  const newExpression = previous.started && input.expression !== previous.expression;
  const newNoise = previous.started && input.noise && input.noise.id !== previous.noiseId;
  let memory: Memory = {
    ...previous,
    started: true,
    scene,
    expression: input.expression,
    fresh: newExpression ? input.expression !== 'neutral' : previous.fresh,
    messageId: input.messageId,
    noiseId: input.noise?.id ?? previous.noiseId,
    voices: input.voices,
  };

  if (changedScene) {
    // A frame without a time marks the start of a scene.
    memory = { ...memory, queue: [], until: now, glanceAt: now + between(random, 6000, 15000) };
    memory.frame = { ...memory.frame, ms: 0, held: false };
  } else if (newMessage && scene === 'idle') memory = { ...memory, queue: [], until: now };
  if (scene !== 'idle' || changedScene || input.followUp || newMessage || newExpression) {
    memory = { ...memory, idleSince: now, sleepSince: now, asleep: false };
  }
  // A problem can last for hours, so only its start counts.
  if ((scene !== 'idle' && scene !== 'problem') || changedScene || input.followUp || newMessage || newExpression) {
    memory = { ...memory, brightSince: now };
  }
  if (input.followUp && (memory.frame.act || memory.frame.dim)) {
    memory = { ...memory, queue: [], until: now };
  }
  if (scene !== 'idle' && scene !== 'speaking') memory.shown = 'neutral';

  if (scene === 'idle') {
    memory = reactions(memory, input, now, {
      noise: newNoise ? input.noise : null,
      voicesBegan: previous.started && input.voices && !previous.voices,
      replied: previous.scene === 'speaking',
    });
  }

  const tired =
    scene === 'idle' && input.sleepAfterMs > 0 && now - memory.sleepSince >= input.sleepAfterMs;
  if (tired && !memory.asleep && now >= memory.until && !memory.queue.length) {
    const yawn = scenes.yawn().map((f, i, all) => ({ ...f, dim: i === all.length - 1 }));
    memory = { ...memory, asleep: true, breaths: 0, queue: yawn };
  } else if (memory.asleep && !input.sleepAfterMs) {
    memory = { ...memory, asleep: false, queue: [], until: now };
  }

  if (now >= memory.until) {
    if (!memory.queue.length) memory = next(memory, input, now, random);
    const [frame, ...queue] = memory.queue;
    memory = { ...memory, frame, queue, until: now + frame.ms };
  }
  const { frame } = memory;

  // Listening starts with open eyes, and acts and sleep close them by themselves.
  const resting = memory.asleep || Boolean(frame.act);
  const startled = frame.urgent && frame !== previous.frame;
  if ((scene === 'listening' && changedScene) || startled) memory = { ...memory, blinkAt: now + 2500 };
  if (frame.wink && frame !== previous.frame) {
    memory = { ...memory, blinks: memory.blinks + 1, blinkAt: now + between(random, 2000, 6000) };
  } else if (!resting && now >= memory.blinkAt) {
    const twice = !memory.twice && scene === 'idle' && random() < 0.2;
    const gap = scene === 'thinking' ? between(random, 3000, 5000) : between(random, 2000, 6000);
    memory = { ...memory, blinks: memory.blinks + 1, twice, blinkAt: now + (twice ? 350 : gap) };
  }

  const urgent = frame.urgent || scene === 'listening';
  // Waking up is gradual, unless something is urgent.
  const waking = previous.frame.dim && !frame.dim && !urgent;
  const move = frame.move ?? (frame.linear ? frame.ms : Math.min(frame.ms || 300, 300));
  const shot: Shot = {
    ...frame,
    gaze: frame.gaze ?? FORWARD,
    move: waking ? WAKE_MS : move,
    urgent,
    blink: memory.blinks,
    slowBlink: scene === 'thinking',
    wait: Math.max(10, Math.min(memory.until, resting ? NEVER : memory.blinkAt) - now),
    border: scene === 'listening' ? 'strong' : input.followUp ? 'thin' : null,
    asleep: memory.asleep,
    faded: now - memory.brightSince >= FADE_AFTER_MS,
    settled: now - memory.idleSince >= SETTLE_MS,
  };
  return { memory, shot };
}
