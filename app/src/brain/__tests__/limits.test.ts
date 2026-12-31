import { MAX_HISTORY_CHARS } from '../brain';
import { OLD_PHOTO } from '../openai';
import { claude, claudeReply, Handler, json, openaiReply, setup } from '../testFakes';

const reject =
  (status: number, message = 'Request too large'): Handler =>
  () =>
    json({ error: { message } }, status);

const RATE = 'Rate limit reached for model `llm` in organization `org_0123456789012345678901234567` service tier `on_demand` on ';

const messages = (s: ReturnType<typeof setup>, i: number) => s.chats()[i].body.messages.slice(1);

async function withHistory() {
  const s = setup();
  s.replies.push(openaiReply('Hi.'));
  await s.say('hi');
  return s;
}

test.each([
  [400, 'Please reduce the length of the messages'],
  [413, 'Request too large'],
  [422, 'Request too large'],
  [429, `${RATE}tokens per minute (TPM): Limit 8000, Used 0, Requested 9000.`],
])('runs the command again with only the latest exchange after status %i: %s', async (status, message) => {
  const s = await withHistory();
  s.replies.push(reject(status, message), openaiReply('Ok.'));
  await s.say('wave');
  expect(messages(s, 1)).toHaveLength(3);
  expect(messages(s, 2).map((m: any) => m.content)).toEqual(['hi', 'Hi.', 'wave']);
  expect(s.errors).toEqual([]);
  expect(s.log).toContain('speak Ok.');
});

test.each([
  'requests per minute (RPM): Limit 30',
  'requests per day (RPD): Limit 1000',
  'tokens per day (TPD): Limit 200000, Used 199000, Requested 2000.',
])(
  'does not retry a limit on %s, and keeps the history',
  async (limit) => {
    const s = await withHistory();
    s.replies.push(reject(429, RATE + limit), openaiReply('Ok.'));
    await s.say('wave');
    expect(s.chats()).toHaveLength(2);
    expect(s.errors).toEqual(['Groq rate limit reached. Try again shortly.']);
    await s.say('again');
    expect(messages(s, 2).map((m: any) => m.content)).toEqual(['hi', 'Hi.', 'again']);
  },
);

test('drops the older history when a per-minute token limit cannot be waited out', async () => {
  const s = await withHistory();
  s.replies.push(reject(429, `${RATE}tokens per minute (TPM): Limit 8000, Used 7000, Requested 2000.`), openaiReply('Ok.'));
  await s.say('wave');
  expect(messages(s, 2).map((m: any) => m.content)).toEqual(['hi', 'Hi.', 'wave']);
  expect(s.errors).toEqual([]);
});

test('retries without the older history and then without the latest exchange, and not without history', async () => {
  const s = setup();
  s.replies.push(reject(413));
  await s.say('wave');
  expect(s.chats()).toHaveLength(1);

  s.replies.push(openaiReply('Hi.'), reject(413), reject(413), reject(413));
  await s.say('hi');
  await s.say('wave');
  expect(s.chats()).toHaveLength(5);
  expect(s.errors).toHaveLength(2);
});

test('a movement done before the retry stays in the messages and is not repeated', async () => {
  const s = await withHistory();
  s.replies.push(openaiReply('', [['move', { centimeters: 30 }]]), reject(413), openaiReply('Done.'));
  await s.say('come here');
  expect(s.deps.body.move).toHaveBeenCalledTimes(1);
  expect(messages(s, 3)).toMatchObject([
    { role: 'user', content: 'hi' },
    { role: 'assistant', content: 'Hi.' },
    { role: 'user', content: 'come here' },
    { role: 'assistant', tool_calls: [{ id: 'c0' }] },
    { role: 'tool', content: 'Moved 30 cm' },
  ]);
  expect(s.errors).toEqual([]);
});

test('each schema has its own history limit', async () => {
  const long = 'x'.repeat(MAX_HISTORY_CHARS.openai);
  const s = setup(claude());
  s.replies.push(claudeReply([{ type: 'text', text: 'Ok.' }]), claudeReply([{ type: 'text', text: 'Ok.' }]));
  await s.say(long);
  await s.say('hi');
  expect(s.chats()[1].body.messages).toHaveLength(3);
});

const images = (body: any) => JSON.stringify(body).match(/"type":"image(_url)?"/g)?.length ?? 0;

test('openai: sends only the two newest photos, and they alone count towards the limit', async () => {
  const s = setup();
  jest.mocked(s.deps.camera.takePhoto).mockResolvedValue({ base64: 'P'.repeat(40_000), mediaType: 'image/jpeg' });
  for (let i = 0; i < 6; i++) s.replies.push(openaiReply('', [['look', {}]]), openaiReply('A wall.'));
  for (let i = 0; i < 6; i++) await s.say('look');

  expect(s.errors).toEqual([]);
  expect(Math.max(...s.chats().map((r) => images(r.body)))).toBe(2);
  const last = s.chats().at(-1)!.body;
  expect(JSON.stringify(last).split(OLD_PHOTO)).toHaveLength(5);
  // The conversation is still there.
  expect(last.messages.filter((m: any) => m.content === 'look')).toHaveLength(6);
});

test('anthropic: the history keeps every photo', async () => {
  const s = setup(claude());
  for (let i = 0; i < 3; i++) {
    s.replies.push(
      claudeReply([{ type: 'tool_use', id: `t${i}`, name: 'look', input: {} }], 'tool_use'),
      claudeReply([{ type: 'text', text: 'A wall.' }]),
    );
  }
  for (let i = 0; i < 3; i++) await s.say('look');
  expect(images(s.chats().at(-1)!.body)).toBe(3);
});

test.each([
  'Too many images provided. This model supports at most 3 images',
  'More than 3 images are not supported',
  'Image is too large',
])('does not blame the model for "%s"', async (message) => {
  const s = setup();
  s.replies.push(openaiReply('', [['look', {}]]), reject(400, message));
  await s.say('look');
  expect(s.errors).toEqual([`Groq rejected the request (400): ${message}`]);
});

test('does not blame the camera when this turn took no photo', async () => {
  const s = setup();
  s.replies.push(reject(400, 'this model does not support image input'));
  await s.say('hi');
  expect(s.errors).toEqual(['Groq rejected the request (400): this model does not support image input']);
});

test.each([400, 422])('transcribes without the prompt after status %i, and remembers that', async (status) => {
  const s = setup();
  s.transcripts.push(reject(status, 'unknown field prompt'));
  s.replies.push(openaiReply('Ok.'), openaiReply('Ok.'));
  await s.hear('hey robot go');
  await s.hear('hey robot stop', 2);

  const sent = s.requests.filter((r) => r.url.endsWith('/audio/transcriptions'));
  expect(sent.map((r) => r.body.includes('name="prompt"\r\n\r\nhey robot'))).toEqual([true, false, false]);
  expect(s.errors).toEqual([]);
});

test('keeps sending the prompt when the request fails without it too', async () => {
  const s = setup();
  s.transcripts.push(reject(400, 'bad audio'), reject(400, 'bad audio'));
  s.replies.push(openaiReply('Ok.'));
  await s.capture(1);
  await s.hear('hey robot go', 2);
  expect(s.requests[2].body).toContain('name="prompt"');
  expect(s.errors).toEqual(['Groq rejected the request (400): bad audio']);
});
