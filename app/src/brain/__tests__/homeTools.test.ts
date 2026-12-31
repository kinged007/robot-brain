import { alarmLine, CHIMES, createAlarms } from '../alarms';
import { DEFAULT_HOME } from '../homeConfig';
import { homeSpecs, randomPick, runHomeTool } from '../homeTools';
import { claude, claudeReply, config, json, openaiReply, setup, stream } from '../testFakes';
import { createTimers, parseTime, runTimer } from '../timers';
import { searchPlaces, weather } from '../weather';
import { lookUp } from '../wikipedia';

const signal = new AbortController().signal;
const fetcher = (...responses: (Response | Error)[]) =>
  jest.fn(async (_url: string, _init?: RequestInit) => {
    const next = responses.shift()!;
    if (next instanceof Error) throw next;
    return next;
  });
const as = (f: ReturnType<typeof fetcher>) => f as unknown as typeof fetch;

const paris = { name: 'Paris', latitude: 48.85, longitude: 2.35, country: 'FR' };
const geocode = () =>
  json({
    results: [
      { name: 'Paris', latitude: 48.85, longitude: 2.35, country_code: 'FR', admin1: 'Ile-de-France', country: 'France' },
      { name: 'Paris', latitude: 33.66, longitude: -95.55, country_code: 'US', admin1: 'Texas', country: 'United States' },
    ],
  });
const forecast = () =>
  json({
    current: { temperature_2m: 3.4, apparent_temperature: 0.6, weather_code: 61, wind_speed_10m: 12.2 },
    daily: {
      time: ['2026-12-31', '2027-01-01', '2027-01-02'],
      weather_code: [61, 0, 999],
      temperature_2m_max: [5, 6, 7],
      temperature_2m_min: [1, -1, 2],
      precipitation_probability_max: [80, 0, null],
    },
  });

describe('weather', () => {
  test('describes the home place in words and metric units', async () => {
    const f = fetcher(forecast());
    await expect(weather(as(f), { ...DEFAULT_HOME, place: paris }, undefined, signal)).resolves.toBe(
      'Weather in Paris. Now: light rain, 3 °C, feels like 1 °C, wind 12 km/h. ' +
        'Today: light rain, 1 °C to 5 °C, rain chance 80%. Tomorrow: clear sky, -1 °C to 6 °C, rain chance 0%. ' +
        'Sat: unknown conditions, 2 °C to 7 °C.',
    );
    expect(f.mock.calls[0][0]).toContain('latitude=48.85&longitude=2.35');
    expect(f.mock.calls[0][0]).not.toContain('fahrenheit');
  });

  test('uses the units of the home country, or the chosen ones', async () => {
    const units = async (home: typeof DEFAULT_HOME) => {
      const f = fetcher(forecast());
      await weather(as(f), home, undefined, signal);
      return f.mock.calls[0][0].includes('fahrenheit');
    };
    await expect(units({ ...DEFAULT_HOME, place: { ...paris, country: 'US' } })).resolves.toBe(true);
    await expect(units({ ...DEFAULT_HOME, place: paris, units: 'imperial' })).resolves.toBe(true);
  });

  test('finds a named place, with a region after a comma', async () => {
    const places = await searchPlaces(as(fetcher(geocode())), 'Paris, Texas', signal);
    expect(places.map((p) => p.country)).toEqual(['US']);
    const f = fetcher(json({}));
    await expect(weather(as(f), DEFAULT_HOME, 'Nowhere', signal)).resolves.toContain('No place called "Nowhere"');
  });

  test('says when there is no home place, and when the service fails', async () => {
    await expect(weather(as(fetcher()), DEFAULT_HOME, undefined, signal)).resolves.toContain('No home place');
    const home = { ...DEFAULT_HOME, place: paris };
    await expect(weather(as(fetcher(new Error('offline'))), home, undefined, signal)).rejects.toThrow('may be offline');
    await expect(weather(as(fetcher(json({}, 500))), home, undefined, signal)).rejects.toThrow('error 500');
    await expect(weather(as(fetcher(new Response('<html>'))), home, undefined, signal)).rejects.toThrow('could not be read');
  });
});

describe('look up', () => {
  const page = (extract: string) => json({ query: { pages: [{ title: 'Moon', extract }] } });

  test('asks the Wikipedia of the language under a generic client name, and cuts the text', async () => {
    const f = fetcher(page('x'.repeat(2000)));
    const content = await lookUp(as(f), 'Mond', 'de-DE', signal);
    expect(content.length).toBeLessThan(960);
    expect(content).toContain('[cut]');
    const [url, init] = f.mock.calls[0];
    expect(url).toContain('https://de.wikipedia.org/');
    expect(init?.headers).toMatchObject({ 'User-Agent': 'RobotBrain/1.0' });
  });

  test('uses English for a code that is not one, and says when nothing is found', async () => {
    const f = fetcher(json({}));
    await expect(lookUp(as(f), 'zzz', 'evil.test/', signal)).resolves.toBe('Wikipedia has nothing about "zzz".');
    expect(f.mock.calls[0][0]).toContain('https://en.wikipedia.org/');
  });
});

test('rolls within the range and picks from a list', () => {
  expect(randomPick({}, () => 0)).toBe('Rolled: 1');
  expect(randomPick({}, () => 0.999)).toBe('Rolled: 6');
  expect(randomPick({ min: 10, max: 20 }, () => 0.5)).toBe('Rolled: 15');
  expect(randomPick({ choices: ['heads', 'tails'] }, () => 0.7)).toBe('Picked: tails');
  expect(() => randomPick({ min: 5, max: 1 })).toThrow('whole numbers');
});

function store(start = new Date(2026, 11, 31, 14, 0).getTime()) {
  const clock = { now: start, file: null as string | null };
  const open = () =>
    createTimers({ read: async () => clock.file, write: (text) => (clock.file = text) }, () => clock.now);
  return { clock, open };
}

describe('timers', () => {
  test('are set after a duration or at a time, listed and cancelled', async () => {
    const { clock, open } = store();
    const timers = open();
    await timers.load();
    expect(runTimer(timers, { action: 'set', minutes: 10 }, clock.now)).toContain('for 14:10. It rings only while');
    expect(runTimer(timers, { action: 'set', at: '13:00', text: 'water' }, clock.now)).toContain('for 2027-01-01 13:00');
    expect(runTimer(timers, { action: 'list' }, clock.now)).toBe('Timers: 1: 14:10; 2: 2027-01-01 13:00 "water".');
    expect(runTimer(timers, { action: 'cancel' }, clock.now)).toContain('Say which one');
    expect(runTimer(timers, { action: 'cancel', text: 'WAT' }, clock.now)).toContain('Cancelled: 2');
    expect(runTimer(timers, { action: 'cancel', id: null }, clock.now)).toContain('Cancelled: 1');
    expect(runTimer(timers, { action: 'list' }, clock.now)).toBe('No timers are set.');
    expect(() => runTimer(timers, { action: 'set' }, clock.now)).toThrow('Give minutes');
    expect(() => runTimer(timers, { action: 'set', at: '2020-01-01 10:00' }, clock.now)).toThrow('next year');
    expect(parseTime('25:00', clock.now)).toBeNull();
  });

  test('survive a restart, and a missed one is said with its time', async () => {
    const { clock, open } = store();
    const first = open();
    await first.load();
    first.add(clock.now + 60_000, 'call back');
    clock.now += 3_600_000;
    const second = open();
    await second.load();
    expect(second.due()).toHaveLength(1);
    expect(alarmLine(second.due(), clock.now)).toBe('Reminder, from 14:01: call back.');
  });

  async function alarm() {
    jest.useFakeTimers();
    const { clock, open } = store();
    const timers = open();
    await timers.load();
    timers.add(clock.now + 1000, '');
    clock.now += 1000;
    const robot = { ready: false, speaks: true, chimes: 0, noisy: false, said: [] as string[], shown: [] as string[] };
    const alarms = createAlarms({
      timers,
      ready: () => robot.ready,
      chime: async () => void robot.chimes++,
      ringing: (on) => (robot.noisy = on),
      say: (line) => robot.speaks && robot.said.push(line) > 0,
      show: (line) => robot.shown.push(line),
      now: () => clock.now,
    });
    return { alarms, robot, timers };
  }

  afterEach(() => jest.useRealTimers());

  test('wait while the robot is busy, then ring a few times and speak once', async () => {
    const { alarms, robot, timers } = await alarm();
    await alarms.check();
    expect([robot.chimes, timers.list().length]).toEqual([0, 1]);
    robot.ready = true;
    const ringing = alarms.check();
    await jest.advanceTimersByTimeAsync(5000);
    await ringing;
    await alarms.check();
    expect(robot.chimes).toBe(CHIMES);
    expect(robot.said).toEqual(['Your timer is up.']);
  });

  test('stop ringing on a tap or the wake word', async () => {
    const { alarms, robot, timers } = await alarm();
    robot.ready = true;
    const ringing = alarms.check();
    await jest.advanceTimersByTimeAsync(10);
    alarms.stop();
    await ringing;
    expect([robot.chimes, robot.said, timers.list(), robot.noisy]).toEqual([1, [], [], false]);
  });

  test('try again when the robot refuses for a moment', async () => {
    const { alarms, robot, timers } = await alarm();
    robot.ready = true;
    robot.speaks = false;
    const ringing = alarms.check();
    await jest.advanceTimersByTimeAsync(5000);
    expect(robot.said).toEqual([]);
    robot.speaks = true;
    await jest.advanceTimersByTimeAsync(2000);
    await ringing;
    expect([robot.said, robot.chimes, robot.shown, timers.list()]).toEqual([['Your timer is up.'], CHIMES, [], []]);
  });

  test('show a line that cannot be spoken, ring no more and keep the timer', async () => {
    const { alarms, robot, timers } = await alarm();
    robot.ready = true;
    robot.speaks = false;
    for (let second = 0; second < 300; second++) {
      void alarms.check();
      await jest.advanceTimersByTimeAsync(1000);
    }
    expect([robot.chimes, robot.shown]).toEqual([CHIMES, ['Your timer is up.']]);
    expect(timers.list()).toHaveLength(1);
    expect(robot.noisy).toBe(false);
  });

  test('keep a timer that rang while the app went away', async () => {
    const { alarms, robot, timers } = await alarm();
    robot.ready = true;
    const ringing = alarms.check();
    await jest.advanceTimersByTimeAsync(10);
    expect(robot.noisy).toBe(true);
    alarms.stop(false);
    await ringing;
    expect(timers.list()).toHaveLength(1);
  });
});

const all = { ...DEFAULT_HOME };

test('each switch adds one short tool, and all of them stay small', () => {
  expect(homeSpecs(all).map((s) => s.name)).toEqual(['weather', 'timer', 'look_up', 'random']);
  expect(homeSpecs({ ...all, timers: false, dice: false }).map((s) => s.name)).toEqual(['weather', 'look_up']);
  // About 4 characters are one token.
  expect(JSON.stringify(homeSpecs(all)).length).toBeLessThan(1600);
});

test('an unavailable timer file is reported', async () => {
  const context = { fetch: as(fetcher()), home: all, signal, actions: [], readOutside: false };
  await expect(runHomeTool('timer', { action: 'list' }, context)).rejects.toThrow('not available');
});

test.each([
  ['openai', config, openaiReply('', [['random', { choices: ['yes'] }]]), openaiReply('Yes.')],
  [
    'anthropic',
    claude,
    claudeReply([{ type: 'tool_use', id: 't', name: 'random', input: { choices: ['yes'] } }], 'tool_use'),
    claudeReply([{ type: 'text', text: 'Yes.' }]),
  ],
])('%s: the model gets the tools and the result', async (_, make, first, second) => {
  const s = setup(make({ home: all }));
  s.replies.push(() => stream([first]), () => stream([second]));
  await s.say('decide');
  expect(JSON.stringify(s.chats()[0].body.tools)).toContain('look_up');
  expect(JSON.stringify(s.chats()[1].body.messages)).toContain('Picked: yes');
});
