// The real listener, capture machine, wake events and assistant, with a fake microphone, keyword
// spotter and speaker, and either a fake brain or the real brain with a fake server.
import { config, json, openaiReply, stream, TIME_NOTE as mockTimeNote } from '../../brain/testFakes';
import type { BrainDeps } from '../../brain/types';

const RATE = 16000;
const CHUNK_MS = 50;
const CHUNK = (RATE * CHUNK_MS) / 1000;

// Each sound has its own level, so that the fake brain can tell what a capture contains.
const QUIET = 0.01;
const PHRASE = 0.1;
const COMMAND = 0.3;
const MORE = 0.4;
const ECHO = 0.6;

const mockWorld = {
  words: [] as [number, string][],
  permission: true,
  wake: false,
  deps: null as unknown as BrainDeps,
  turns: [] as string[],
  replies: [] as string[],
  captures: [] as string[],
  errors: [] as string[],
  speaking: false,
  started: 0,
  spoken: 0,
  realBrain: false,
  /** Every upload to the fake speech-to-text server, as text. */
  uploads: [] as string[],
  /** Calls of `end_conversation` instead of the reply. */
  end: false,
};

jest.mock('expo-audio', () => ({
  getRecordingPermissionsAsync: async () => ({ granted: mockWorld.permission, canAskAgain: false }),
  requestRecordingPermissionsAsync: async () => ({ granted: false }),
  setAudioModeAsync: async () => {},
  createAudioPlayer: jest.fn(),
}));
jest.mock('expo-file-system', () => ({
  Paths: { cache: 'cache', document: 'document' },
  File: class {
    uri = 'file';
    async write() {}
    delete() {}
  },
  Directory: class {
    list() {
      return [];
    }
  },
}));
jest.mock('expo/fetch', () => ({
  fetch: (url: string, init: RequestInit) => mockServer(url, init),
}));
jest.mock('../../../modules/recording-feedback', () => null);
jest.mock('../../listener/feedback', () => ({
  prepareChime: async () => {},
  wakeFeedback: () => {},
}));
jest.mock('../../listener/store', () => ({
  load: async () => ({
    settings: jest.requireActual('../../defaults').DEFAULT_SETTINGS,
    counts: { wakes: 0, missed: 0, falseWakes: 0 },
  }),
  save: () => {},
}));
jest.mock('../../listener/recognizer', () => ({
  loadModels: async () => {},
  initSpotter: async () => {},
  recognizer: {
    spot: async (samples: Float32Array) => {
      if (!samples.length || !mockWorld.wake) return null;
      mockWorld.wake = false;
      return 'HEY_ROBOT';
    },
    isSpeech: async (samples: Float32Array) => samples[0] > 0.05,
    restartSpotter: async () => {},
    reset: async () => {},
  },
}));
jest.mock('../../settings/store', () => ({ getApiKey: async () => null }));
jest.mock('../../device/camera', () => ({ camera: {} }));
jest.mock('../../device/audioOut', () => ({
  createAudioOut: () => ({
    play: async () => {},
    speak: (text: string, _voice: unknown, signal: AbortSignal) =>
      new Promise<void>((resolve) => {
        mockWorld.speaking = true;
        mockWorld.started++;
        const end = () => {
          clearTimeout(timer);
          mockWorld.speaking = false;
          resolve();
        };
        const timer = setTimeout(() => {
          mockWorld.spoken++;
          end();
        }, 1500);
        signal.addEventListener('abort', end);
      }),
  }),
}));

/** Behaves like the brain: a longer capture with a different transcript replaces the turn. */
jest.mock('../../brain', () => ({
  createBrain: (deps: BrainDeps) => {
    mockWorld.deps = deps;
    if (mockWorld.realBrain) {
      const events = { ...deps.events, onError: (e: string) => mockWorld.errors.push(e) };
      return jest.requireActual('../../brain').createBrain({ ...deps, events });
    }
    let turn = new AbortController();
    let command = '';
    let cancelled = false;
    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    const interrupt = () => {
      turn.abort();
      command = '';
    };
    return {
      configure() {},
      forget: interrupt,
      sendText() {},
      wake(_captureId: number, followUp?: boolean) {
        cancelled = false;
        if (!followUp) interrupt();
      },
      cancel() {
        cancelled = true;
        interrupt();
      },
      async capture(_captureId: number, wav: Uint8Array) {
        if (cancelled) return;
        // As the brain does, drop everything up to the last wake phrase.
        const levels = mockLevels(wav);
        const heard = mockSpoken(new Set(levels.slice(levels.lastIndexOf(PHRASE) + 1)));
        mockWorld.captures.push(heard);
        await sleep(500);
        if (!heard) return deps.events.onTurnEnd(false);
        if (heard === command) return;
        deps.events.onTranscript(heard);
        turn.abort();
        const mine = (turn = new AbortController());
        command = heard;
        await sleep(700);
        if (mine.signal.aborted) return;
        mockWorld.turns.push(heard);
        await sleep(700);
        if (mine.signal.aborted) return;
        mockWorld.replies.push(heard);
        await deps.audioOut.speak('Turned left.', undefined, mine.signal);
        if (!mine.signal.aborted) deps.events.onTurnEnd(false);
      },
    };
  },
}));

/** The level of each sample of a WAV file, as `encodeWav` writes it. */
function mockLevels(wav: Uint8Array): number[] {
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  const levels: number[] = [];
  for (let i = 44; i < 44 + view.getUint32(40, true); i += 2) {
    levels.push(Math.round((view.getInt16(i, true) / 0x7fff) * 10) / 10);
  }
  return levels;
}

function mockSpoken(levels: Set<number>): string {
  return mockWorld.words
    .filter(([level]) => levels.has(level))
    .map(([, word]) => word)
    .join(' ');
}

/** Transcribes the levels in the uploaded WAV, and answers every command with the same sentence. */
async function mockServer(url: string, init: RequestInit) {
  const transcription = url.endsWith('/audio/transcriptions');
  await new Promise((resolve) => setTimeout(resolve, transcription ? 500 : 700));
  if (!transcription) {
    mockWorld.turns.push(JSON.parse((init.body as string).replace(mockTimeNote, '')).messages.at(-1).content);
    mockWorld.replies.push('Turned left.');
    return stream([mockWorld.end ? openaiReply('', [['end_conversation', {}]]) : openaiReply('Turned left.')]);
  }
  const body = init.body as Uint8Array;
  mockWorld.uploads.push(String.fromCharCode(...body.subarray(0, 400)));
  // The multipart header holds the word "data" too, so the file is found by its own first bytes.
  const wav = body.findIndex((_, i) => String.fromCharCode(...body.subarray(i, i + 4)) === 'RIFF');
  const levels = new Set(mockLevels(body.subarray(wav)));
  const text = `${levels.has(PHRASE) ? 'Hey robot, ' : ''}${mockSpoken(levels)}`;
  mockWorld.captures.push(text);
  return json({ text });
}

type Script = (ms: number) => number;

async function start(followUpSeconds = 10) {
  jest.resetModules();
  // Required after the reset, so that each test has a new listener.
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { listener } = require('../../listener/listener') as typeof import('../../listener/listener');
  const { assistant } = require('../assistant') as typeof import('../assistant');
  /* eslint-enable @typescript-eslint/no-require-imports */
  assistant.configure(config(), 'hey robot', followUpSeconds);
  const stream = { start: async () => {}, stop: () => {} };
  const detach = listener.attach(stream as never);
  listener.listen({ onWake: assistant.wake, onCapture: assistant.capture });
  await jest.advanceTimersByTimeAsync(500);

  let now = 0;
  /** Feeds the microphone until `until`. The reply is audible to it, but quieter than the user. */
  async function run(until: number, script: Script = () => QUIET, wakes: number[] = []) {
    for (; now < until; now += CHUNK_MS) {
      if (wakes.includes(now)) mockWorld.wake = true;
      const user = script(now);
      const level = user === QUIET && mockWorld.speaking ? ECHO : user;
      listener.onBuffer({
        data: new Float32Array(CHUNK).fill(level).buffer,
        channels: 1,
        sampleRate: RATE,
        timestamp: now,
      } as never);
      await jest.advanceTimersByTimeAsync(CHUNK_MS);
    }
  }
  return { listener, assistant, run, detach };
}

/** "hey robot" from 500 to 1100 ms, then the command without a gap. */
const spoken =
  (commandMs: number, more?: [number, number]): Script =>
  (ms) => {
    if (ms >= 500 && ms < 1100) return PHRASE;
    if (ms >= 1100 && ms < 1100 + commandMs) return COMMAND;
    if (more && ms >= more[0] && ms < more[1]) return MORE;
    return QUIET;
  };

beforeEach(() => {
  jest.useFakeTimers();
  Object.assign(mockWorld, {
    words: [
      [COMMAND, 'turn'],
      [MORE, 'more'],
      [ECHO, 'echo'],
    ],
    permission: true,
    wake: false,
    turns: [],
    replies: [],
    captures: [],
    errors: [],
    speaking: false,
    started: 0,
    spoken: 0,
    realBrain: false,
    uploads: [],
    end: false,
  });
});

let app: Awaited<ReturnType<typeof start>>;
afterEach(() => app.detach());

const cases = [350, 500, 900].flatMap((command) => [100, 300, 700].map((delay) => [command, delay]));

test.each(cases)(
  'a %i ms command detected after %i ms gives one turn and one reply, despite the echo',
  async (commandMs, delay) => {
    app = await start();
    await app.run(12000, spoken(commandMs), [1100 + delay]);
    expect(mockWorld.turns).toEqual(['turn']);
    expect(mockWorld.replies).toEqual(['turn']);
    expect(mockWorld.spoken).toBe(1);
    expect(app.listener.getSnapshot().capturing).toBe(false);
  },
);

test.each(cases)(
  'with the real brain, a %i ms command detected after %i ms gives one turn and one reply',
  async (commandMs, delay) => {
    mockWorld.realBrain = true;
    mockWorld.words = [
      [COMMAND, 'turn left'],
      [ECHO, 'Turned left.'],
    ];
    app = await start();
    await app.run(12000, spoken(commandMs), [1100 + delay]);
    expect(mockWorld.errors).toEqual([]);
    expect(mockWorld.turns).toEqual(['turn left']);
    expect(mockWorld.replies).toHaveLength(1);
    expect(mockWorld.spoken).toBe(1);
    expect(mockWorld.captures.join()).not.toContain('Turned');
    expect(app.listener.getSnapshot().capturing).toBe(false);
  },
);

test('speech waits while the user talks again, and nothing the user says is lost', async () => {
  app = await start();
  // The first reply is ready at about 4700 ms, while the user speaks.
  const script = spoken(500, [3400, 6000]);
  await app.run(6000, script, [1200]);
  expect(mockWorld.replies).toEqual(['turn']);
  expect(mockWorld.started).toBe(0);
  expect(app.listener.getSnapshot().capturing).toBe(true);

  await app.run(14000, script);
  expect(mockWorld.turns).toEqual(['turn', 'turn more']);
  expect(mockWorld.replies).toEqual(['turn', 'turn more']);
  expect(mockWorld.spoken).toBe(1);
  expect(mockWorld.captures).not.toContain('turn echo');
  expect(mockWorld.captures).not.toContain('turn more echo');
});

test('a wake during playback stops it and starts the next turn', async () => {
  app = await start();
  await app.run(5000, spoken(500), [1200]);
  expect(mockWorld.speaking).toBe(true);
  const again: Script = (ms) => {
    if (ms >= 5000 && ms < 5400) return PHRASE;
    return ms >= 5600 && ms < 6100 ? MORE : QUIET;
  };
  await app.run(5450, again, [5350]);
  expect(mockWorld.speaking).toBe(false);
  expect(app.listener.getSnapshot().capturing).toBe(true);

  await app.run(14000, again);
  expect(mockWorld.turns).toEqual(['turn', 'more']);
  expect(mockWorld.spoken).toBe(1);
});

test('cancel closes the open capture without handing it over', async () => {
  app = await start();
  const script = spoken(500, [2000, 2500]);
  await app.run(1500, script, [1200]);
  expect(app.listener.getSnapshot().capturing).toBe(true);
  app.assistant.cancel();
  expect(app.listener.getSnapshot().capturing).toBe(false);
  await app.run(9000, script);
  expect(mockWorld.captures).toEqual([]);
});

test('abort ends the wait at once', async () => {
  app = await start();
  await app.run(1500, spoken(500), [1200]);
  const controller = new AbortController();
  let done = false;
  void mockWorld.deps.audioOut.speak('Later', undefined, controller.signal).then(() => (done = true));
  await jest.advanceTimersByTimeAsync(0);
  expect(done).toBe(false);
  controller.abort();
  await jest.advanceTimersByTimeAsync(0);
  expect(done).toBe(true);
  expect(mockWorld.started).toBe(0);
});

test('the wait ends if the listener is stopped', async () => {
  app = await start();
  await app.run(1500, spoken(500), [1200]);
  void mockWorld.deps.audioOut.speak('Later', undefined, new AbortController().signal);
  await jest.advanceTimersByTimeAsync(0);
  expect(mockWorld.started).toBe(0);
  app.listener.setWanted(false);
  await jest.advanceTimersByTimeAsync(10);
  expect(mockWorld.started).toBe(1);
});

test('speech starts at once without microphone permission', async () => {
  mockWorld.permission = false;
  app = await start();
  app.assistant.wake(1);
  void mockWorld.deps.audioOut.speak('Hello', undefined, new AbortController().signal);
  await jest.advanceTimersByTimeAsync(0);
  expect(mockWorld.started).toBe(1);
});

// The reply to "turn" is spoken from about 3200 to 4700 ms in `replied`, and the window is then open.
const replied =
  (...sounds: [number, number, number][]): Script =>
  (ms) => {
    const sound = sounds.find(([from, to]) => ms >= from && ms < to);
    return sound ? sound[2] : spoken(500)(ms);
  };

/** Runs the first turn, and returns the time at which the reply has just finished. */
async function afterReply(script: Script): Promise<number> {
  let at = 1500;
  await app.run(at, script, [1200]);
  while (!mockWorld.spoken) await app.run((at += 50), script);
  return at;
}

const followUps = [false, true].map((real) => [real ? 'real' : 'fake', real] as const);

describe.each(followUps)('follow-up with the %s brain', (_name, real) => {
  beforeEach(() => {
    mockWorld.realBrain = real;
  });

  const setUp = async () => {
    app = await start();
    return afterReply(replied());
  };

  test('speech after the reply starts a turn without the wake word', async () => {
    const end = await setUp();
    expect(app.listener.getSnapshot().followUp).toBe(true);
    await app.run(end + 6000, replied([end + 2000, end + 2600, MORE]));
    expect(mockWorld.turns).toEqual(['turn', 'more']);
    expect(mockWorld.captures.join('|')).not.toContain('echo');
  });

  test('speech that starts inside the guard is kept whole', async () => {
    const end = await setUp();
    // Only the first 100 ms have the second word.
    await app.run(end + 5000, replied([end + 100, end + 200, MORE], [end + 200, end + 900, COMMAND]));
    expect(mockWorld.turns).toEqual(['turn', 'turn more']);
  });

  test('a sound that ends inside the guard starts nothing', async () => {
    const end = await setUp();
    const captures = mockWorld.captures.length;
    await app.run(end + 3000, replied([end, end + 300, ECHO]));
    expect(mockWorld.captures).toHaveLength(captures);
    expect(app.listener.getSnapshot()).toMatchObject({ capturing: false, followUp: true });
  });

  test('silence closes the window', async () => {
    const end = await setUp();
    await app.run(end + 9500);
    expect(app.listener.getSnapshot().followUp).toBe(true);
    await app.run(end + 10500);
    expect(app.listener.getSnapshot().followUp).toBe(false);
    const captures = mockWorld.captures.length;
    await app.run(end + 14000, replied([end + 11000, end + 11600, MORE]));
    expect(mockWorld.captures).toHaveLength(captures);
  });

  test('captures without words do not extend the window', async () => {
    const end = await setUp();
    // A level that has no word in the fake server.
    const noise = [1000, 4000, 7000].map(
      (at): [number, number, number] => [end + at, end + at + 500, 0.2],
    );
    await app.run(end + 9500, replied(...noise));
    expect(app.listener.getSnapshot().followUp).toBe(true);
    await app.run(end + 10500, replied(...noise));
    expect(app.listener.getSnapshot().followUp).toBe(false);
    expect(mockWorld.turns).toEqual(['turn']);
  });

  test('the wake word works inside the window', async () => {
    const end = await setUp();
    const captures = mockWorld.captures.length;
    // Later than the pre-roll, so that the fake server does not hear the reply before the phrase.
    const again = replied([end + 2000, end + 2600, PHRASE], [end + 2600, end + 3200, MORE]);
    await app.run(end + 7000, again, [end + 2700]);
    expect(mockWorld.turns).toEqual(['turn', 'more']);
    expect(mockWorld.captures.length).toBeGreaterThan(captures);
    expect(app.listener.getSnapshot().capturing).toBe(false);
  });

  test.each([
    ['cancel', (a: typeof app.assistant) => a.cancel()],
    ['typed text', (a: typeof app.assistant) => a.sendText('hello')],
  ])('%s closes the window', async (_what, act) => {
    const end = await setUp();
    act(app.assistant);
    expect(app.listener.getSnapshot().followUp).toBe(false);
    await app.run(end + 12000, replied([end + 4000, end + 4600, MORE]));
    expect(mockWorld.captures.join('|')).not.toContain('more');
    expect(app.listener.getSnapshot().followUp).toBe(false);
  });
});

test('no window opens when the setting is off', async () => {
  app = await start(0);
  await afterReply(replied());
  await app.run(8000);
  expect(app.listener.getSnapshot().followUp).toBe(false);
});

test('end_conversation leaves the window closed', async () => {
  mockWorld.realBrain = true;
  mockWorld.end = true;
  app = await start();
  await app.run(4500, spoken(500), [1200]);
  expect(mockWorld.turns).toEqual(['turn']);
  expect(mockWorld.started).toBe(0);
  // The capture does not wait for its own time limit.
  expect(app.listener.getSnapshot()).toMatchObject({ capturing: false, followUp: false });
});

test('a follow-up is sent without the wake phrase as its prompt', async () => {
  mockWorld.realBrain = true;
  app = await start();
  const end = await afterReply(replied());
  await app.run(end + 5000, replied([end + 1000, end + 1600, MORE]));
  expect(mockWorld.uploads[0]).toContain('name="prompt"');
  expect(mockWorld.uploads.at(-1)).not.toContain('name="prompt"');
});

test('a remark shows its own face and caption, and leaves Chat as it was', async () => {
  mockWorld.realBrain = true;
  // Makes the one chance in three certain.
  jest.spyOn(Math, 'random').mockReturnValue(0);
  jest.setSystemTime(new Date(2026, 5, 1, 12));
  jest.resetModules();
  const stores = jest.requireActual('../../ui/createStore') as typeof import('../../ui/createStore');
  let view!: () => import('../view').View;
  jest.doMock('../../ui/createStore', () => ({
    createStore: (initial: object) => {
      const store = stores.createStore(initial);
      if ('messages' in initial) view = store.get as typeof view;
      return store;
    },
  }));
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { assistant } = require('../assistant') as typeof import('../assistant');
  assistant.configure(config(), 'hey robot', 0);
  app = { detach: () => {} } as typeof app;
  assistant.sendText('tell me a joke');
  await jest.advanceTimersByTimeAsync(5000);
  const messages = view().messages;
  expect(view().reply).toBe('Turned left.');

  assistant.remark(new AbortController().signal);
  await jest.advanceTimersByTimeAsync(500);
  expect(view()).toMatchObject({
    state: 'speaking',
    expression: 'curious',
    transcript: '',
    reply: 'What was that?',
  });
  await jest.advanceTimersByTimeAsync(3000);
  expect(view()).toMatchObject({ state: 'idle', transcript: '', reply: 'What was that?' });
  expect(view().messages).toBe(messages);
});
