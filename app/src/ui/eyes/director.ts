import type { BrainState, Expression } from '../../brain/types';
import { ActName, ACTS } from './acts';
import { Frame } from './pose';
import * as scenes from './scenes';
import { between, pick, Random } from './scenes';

export const BORED_MS = 40000;
export const LINGER_MS = 8000;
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
  /** Zero is never. */
  sleepAfterMs: number;
};

type Scene = 'listening' | 'photo' | 'moving' | 'speaking' | 'transcribing' | 'thinking' | 'problem' | 'idle';

type Queued = Frame & {
  act?: ActName;
  /** The screen is dimmed for sleep. */
  dim?: boolean;
};

export type Memory = {
  scene: Scene;
  expression: Expression;
  expressionUntil: number;
  messageId: number;
  idleSince: number;
  queue: Queued[];
  lastAct: ActName | null;
  nextActAt: number;
  asleep: boolean;
  breaths: number;
};

export type Shot = Queued & {
  /** `strong` while a capture is open, `thin` while speech is heard without the wake word. */
  border: 'strong' | 'thin' | null;
  asleep: boolean;
  settled: boolean;
};

export const initialMemory = (now: number): Memory => ({
  scene: 'idle',
  expression: 'neutral',
  expressionUntil: 0,
  messageId: 0,
  idleSince: now,
  queue: [],
  lastAct: null,
  nextActAt: 0,
  asleep: false,
  breaths: 0,
});

/** Something happened, such as a touch: ends sleep and any act. */
export const stir = (memory: Memory, now: number): Memory => ({
  ...memory,
  idleSince: now,
  queue: [],
  asleep: false,
});

function sceneOf({ healthy, capturing, takingPhoto, state }: Input): Scene {
  // A capture stays open while its first part is transcribed, and speech waits until the user has
  // finished, so it goes before those states.
  if (capturing && healthy) return 'listening';
  if (takingPhoto || state === 'looking') return 'photo';
  if (state === 'moving' || state === 'speaking' || state === 'transcribing' || state === 'thinking') {
    return state;
  }
  return healthy ? 'idle' : 'problem';
}

const BUSY = {
  listening: scenes.listening,
  photo: scenes.photo,
  moving: scenes.moving,
  transcribing: scenes.transcribing,
  thinking: scenes.thinking,
  problem: scenes.problem,
};

function busyFrames(scene: Exclude<Scene, 'idle'>, expression: Expression, random: Random): Frame[] {
  if (scene === 'speaking') return scenes.speaking(expression, random);
  return BUSY[scene]();
}

function idleFrames(memory: Memory, input: Input, now: number, random: Random): Memory {
  const idleFor = now - memory.idleSince;
  if (memory.asleep) {
    const queue = scenes.breathe(memory.breaths).map((f) => ({ ...f, dim: true }));
    return { ...memory, queue, breaths: memory.breaths + 1 };
  }
  if (memory.expressionUntil > now) {
    return { ...memory, queue: scenes.expressing(input.expression, random) };
  }
  if (!input.followUp && idleFor >= BORED_MS && now >= memory.nextActAt) {
    const names = (Object.keys(ACTS) as ActName[]).filter((name) => name !== memory.lastAct);
    const act = pick(random, names);
    const queue = ACTS[act](random).map((f) => ({ ...f, act }));
    const length = queue.reduce((sum, f) => sum + f.ms, 0);
    return { ...memory, queue, lastAct: act, nextActAt: now + length + between(random, 4000, 10000) };
  }
  return { ...memory, queue: scenes.lookAround(random) };
}

/**
 * The next pose and how long it takes. Called when that time is over, and at once when the input
 * changes.
 */
export function direct(
  previous: Memory,
  input: Input,
  now: number,
  random: Random,
): { memory: Memory; shot: Shot } {
  const scene = sceneOf(input);
  const sameExpression = input.expression === previous.expression;
  const newMessage = input.messageId !== previous.messageId;
  let memory = { ...previous, scene, expression: input.expression, messageId: input.messageId };

  if (scene !== previous.scene || !sameExpression || newMessage) memory.queue = [];
  const active =
    scene !== 'idle' || previous.scene !== 'idle' || input.followUp || newMessage || !sameExpression;
  if (active) memory = { ...memory, idleSince: now, asleep: false };
  if (input.followUp) memory.queue = memory.queue.filter((f) => !f.act && !f.dim);

  const replied = ['speaking', 'thinking', 'moving', 'photo'].includes(previous.scene);
  if (scene === 'idle' && (replied || !sameExpression)) {
    memory.expressionUntil = input.expression === 'neutral' ? 0 : now + LINGER_MS;
  } else if (scene !== 'idle') memory.expressionUntil = 0;

  const tired = input.sleepAfterMs > 0 && now - memory.idleSince >= input.sleepAfterMs;
  if (scene === 'idle' && tired && !memory.asleep) {
    memory = { ...memory, asleep: true, breaths: 0 };
    memory.queue = scenes.yawn().map((f, i, all) => ({ ...f, dim: i === all.length - 1 }));
  } else if (memory.asleep && !input.sleepAfterMs) {
    memory = { ...memory, asleep: false, queue: [] };
  }

  if (!memory.queue.length) {
    if (scene === 'idle') memory = idleFrames(memory, input, now, random);
    else memory.queue = busyFrames(scene, input.expression, random);
  }

  const [next, ...queue] = memory.queue;
  const border = scene === 'listening' ? 'strong' : input.followUp ? 'thin' : null;
  const settled = now - memory.idleSince >= SETTLE_MS;
  return { memory: { ...memory, queue }, shot: { ...next, border, asleep: memory.asleep, settled } };
}
