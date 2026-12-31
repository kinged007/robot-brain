import { timeNote } from '../clock';
import { createMemory } from '../memory';
import { claude, claudeReply, config, json, openaiReply, setup } from '../testFakes';

beforeEach(() =>
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setTimeout', 'clearTimeout'] }),
);
afterEach(() => jest.useRealTimers());

const at = (iso: string) => jest.setSystemTime(new Date(iso));

/** The text of each message from the person, as it was sent. */
function asked(text: string): string[] {
  const { messages } = JSON.parse(text);
  return messages
    .filter((m: any) => m.role === 'user')
    .map((m: any) => (typeof m.content === 'string' ? m.content : m.content[0].text))
    .filter(Boolean);
}

test.each([
  ['2026-01-15T14:32:00Z', '[Thursday, 15 January 2026, 14:32, Europe/London]'],
  ['2026-07-15T14:32:00Z', '[Wednesday, 15 July 2026, 15:32, Europe/London]'],
  // The clocks go forward at 01:00 UTC, and the hour after 00:59 is 02.
  ['2026-03-29T00:59:00Z', '[Sunday, 29 March 2026, 00:59, Europe/London]'],
  ['2026-03-29T01:00:00Z', '[Sunday, 29 March 2026, 02:00, Europe/London]'],
  ['2026-12-31T23:59:00Z', '[Thursday, 31 December 2026, 23:59, Europe/London]'],
])('%s reads %s', (iso, note) => {
  expect(timeNote(new Date(iso))).toBe(note);
});

test.each([undefined, ''])('without a zone name (%p) the offset is used', (timeZone) => {
  const spy = jest
    .spyOn(Intl, 'DateTimeFormat')
    .mockReturnValue({ resolvedOptions: () => ({ timeZone }) } as unknown as Intl.DateTimeFormat);
  expect(timeNote(new Date('2026-07-15T14:32:00Z'))).toBe('[Wednesday, 15 July 2026, 15:32, UTC+01:00]');
  spy.mockRestore();
});

describe.each([
  ['openai', config(), () => openaiReply('Ok.')],
  ['anthropic', claude(), () => claudeReply([{ type: 'text', text: 'Ok.' }])],
] as const)('%s', (_, settings, reply) => {
  test('typed and spoken messages keep their own times in one conversation', async () => {
    const s = setup(settings);
    s.replies.push(reply(), reply());
    at('2026-07-15T14:32:00Z');
    await s.say('hello');
    at('2026-07-15T14:35:00Z');
    await s.hear('Hey robot, again');
    const [first, second] = s.chats().map((r) => asked(r.text));
    expect(first).toEqual(['[Wednesday, 15 July 2026, 15:32, Europe/London]\nhello']);
    expect(second).toEqual([...first, '[Wednesday, 15 July 2026, 15:35, Europe/London]\nagain']);
    // Only the words go to speech to text, and the system prompt does not change.
    expect(s.requests.find((r) => r.url.endsWith('transcriptions'))!.text).not.toContain('2026');
    const systems = s.chats().map((r) => JSON.stringify(r.body.system ?? r.body.messages[0]));
    expect(systems[1]).toBe(systems[0]);
    expect(systems[0]).not.toContain('2026');
  });
});

test('a model without tools gets the time', async () => {
  const s = setup();
  s.replies.push(() => json({ error: { message: 'llm does not support tools' } }, 400), openaiReply('Ok.'));
  at('2026-01-15T09:05:00Z');
  await s.say('hello');
  expect(asked(s.chats()[1].text)).toEqual(['[Thursday, 15 January 2026, 09:05, Europe/London]\nhello']);
});

test('the time is not shown, and not saved with the exchange', async () => {
  let saved = '';
  const memory = createMemory({ read: async () => null, write: (text) => void (saved = text) });
  const s = setup(config({ memory: true }), memory);
  s.replies.push(openaiReply('Ok.'));
  at('2026-01-15T09:05:00Z');
  await s.say('hello');
  expect(s.log).toContain('heard hello');
  expect(memory.get().exchanges).toEqual([{ user: 'hello', reply: 'Ok.' }]);
  expect(saved).toContain('hello');
  expect(saved).not.toContain('2026');
});

test('a long task that is shortened gets the time of that moment', async () => {
  const s = setup();
  at('2026-01-15T09:05:00Z');
  const move = openaiReply('', [['move', { centimeters: 10 }]]);
  s.replies.push(
    move,
    () => {
      at('2026-01-15T09:09:00Z');
      return json({ error: { message: 'Limit 6000 tokens per minute (TPM)' } }, 429);
    },
    openaiReply('Done.'),
  );
  await s.say('come here');
  const [summary] = asked(s.chats()[2].text);
  expect(summary).toMatch(/^\[Thursday, 15 January 2026, 09:09, Europe\/London\]\n\[You are in the middle/);
  expect(summary).not.toContain('09:05');
});
