import { historySize, IDLE_RESET_MS, MAX_HISTORY_CHARS, MAX_ROUNDS, PHOTO_CHARS } from '../brain';
import { MAX_RESULT_CHARS } from '../tools';
import type { HttpTool } from '../types';
import { claude, claudeReply, config, json, openaiReply, setup, sse, stream } from '../testFakes';

afterEach(() => jest.restoreAllMocks());

const messages = (s: ReturnType<typeof setup>, i: number) => s.chats()[i].body.messages;

test('openai: transcribes, runs the model and speaks', async () => {
  const s = setup();
  s.replies.push(openaiReply('**Hello** there. How are you?'));
  await s.hear('Hey robot, say hello');

  expect(s.log).toEqual(['heard say hello', 'speak Hello there.', 'speak How are you?']);
  const [stt, chat] = s.requests;
  expect(stt.url).toBe('https://groq.test/openai/v1/audio/transcriptions');
  expect(stt.headers.Authorization).toBe('Bearer secret-key-o');
  expect(stt.headers['content-type']).toMatch(/^multipart\/form-data; boundary=/);
  expect(stt.body).toContain('name="model"\r\n\r\nstt');
  expect(stt.body).toContain('Content-Type: audio/wav\r\n\r\nWAV\r\n');
  expect(chat.body).toMatchObject({ model: 'llm', max_tokens: 500, stream: true });
  expect(chat.body).not.toHaveProperty('reasoning_effort');
  expect(chat.body.messages[0].content).toContain('Never say "hey robot"');
  expect(chat.body.messages[0].content).toContain('Be cheerful.');
  expect(chat.body.messages[1]).toEqual({ role: 'user', content: 'say hello' });
  expect(s.states).toEqual(['transcribing', 'thinking', 'speaking', 'idle']);
});

test('openai: chunks split mid-line and mid-character, and parallel tool calls in pieces', async () => {
  const s = setup();
  const part = (index: number, id: string | undefined, name: string | undefined, args: string) => ({
    choices: [{ delta: { tool_calls: [{ index, id, function: { name, arguments: args } }] } }],
  });
  const bytes = new TextEncoder().encode(
    ': ping\r\n' +
      sse([
        { choices: [{ delta: { content: '<think>hm</thi' } }] },
        { choices: [{ delta: { content: 'nk>Très bién 👋. ' } }] },
        part(0, 'x', 'move', '{"centi'),
        part(1, 'y', 'turn', ''),
        part(0, undefined, undefined, 'meters": 500}'),
        part(1, undefined, undefined, '{"degrees": "-90"}'),
        { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
        '[DONE]',
      ]),
  );
  const pieces: Uint8Array[] = [];
  for (let i = 0; i < bytes.length; i += 3) pieces.push(bytes.slice(i, i + 3));
  s.replies.push(() => stream(pieces), openaiReply('Done.'));
  await s.say('go');

  expect(s.log).toEqual(['heard go', 'speak Très bién 👋.', 'move 200', 'turn -90', 'speak Done.']);
  expect(messages(s, 1).slice(2)).toMatchObject([
    { role: 'assistant', content: 'Très bién 👋. ', tool_calls: [{ id: 'x' }, { id: 'y' }] },
    { role: 'tool', tool_call_id: 'x', content: 'Moved 200 cm (limited to 200 cm)' },
    { role: 'tool', tool_call_id: 'y', content: 'Turned -90 degrees' },
  ]);
});

test('anthropic: tools, thinking blocks and caching', async () => {
  const s = setup(claude());
  const thinking = { type: 'thinking', thinking: 'plan', signature: 'sig' };
  s.replies.push(
    claudeReply(
      [
        thinking,
        { type: 'tool_use', id: 't1', name: 'move', input: { centimeters: -30 } },
        { type: 'tool_use', id: 't2', name: 'set_expression', input: { expression: 'happy' } },
        { type: 'tool_use', id: 't3', name: 'turn', input: { degrees: 'left' } },
        { type: 'tool_use', id: 't4', name: 'look', input: {} },
      ],
      'tool_use',
    ),
    claudeReply([{ type: 'text', text: 'I see a cat.' }]),
    claudeReply([{ type: 'text', text: 'Yes.' }]),
  );
  await s.say('look around');
  await s.say('sure?');

  expect(s.log).toContain('face happy');
  const [first, second, third] = s.chats();
  expect(first.url).toBe('https://api.anthropic.com/v1/messages');
  expect(first.headers).toMatchObject({ 'x-api-key': 'secret-key-a', 'anthropic-version': '2026-10-21' });
  expect(first.headers['anthropic-beta']).toBe('server-side-fallback-2026-07-01');
  expect(first.body).toMatchObject({ fallbacks: 'default', system: [{ cache_control: { type: 'ephemeral' } }] });
  expect(first.body).not.toHaveProperty('thinking');
  expect(first.body).not.toHaveProperty('output_config');
  expect(first.body.tools[0]).toMatchObject({ name: 'move', input_schema: { type: 'object' } });

  expect(second.body.messages[1].content[0]).toEqual(thinking);
  expect(second.body.messages[2].content).toMatchObject([
    { tool_use_id: 't1', content: 'Moved -30 cm' },
    { tool_use_id: 't2', content: 'Done.' },
    { tool_use_id: 't3', content: 'degrees must be a number.', is_error: true },
    {
      tool_use_id: 't4',
      content: [{ type: 'text' }, { type: 'image', source: { data: 'PHOTO', media_type: 'image/jpeg' } }],
    },
  ]);
  // Append-only: the cache marker is not kept in the history.
  const plain = (list: unknown) => JSON.stringify(list).replace(/,"cache_control":\{"type":"ephemeral"\}/g, '');
  expect(plain(third.body.messages).startsWith(plain(second.body.messages).slice(0, -1))).toBe(true);
  expect(JSON.stringify(third.body.messages).match(/cache_control/g)).toHaveLength(1);
});

test('anthropic: a gateway gets no beta, and effort only when configured', async () => {
  const s = setup(
    claude({
      providers: [{ id: 'a', name: 'Proxy', schema: 'anthropic', baseUrl: 'http://proxy.local' }],
      llm: { providerId: 'a', model: 'claude-sonnet-5-6', maxTokens: 9, effort: 'low' },
    }),
  );
  s.replies.push(claudeReply([{ type: 'text', text: 'Hi.' }]));
  await s.say('hi');
  expect(s.chats()[0].body.output_config).toEqual({ effort: 'low' });
  expect(s.chats()[0].body).not.toHaveProperty('fallbacks');
  expect(s.chats()[0].headers).not.toHaveProperty('anthropic-beta');
});

test('openai: a photo follows the tool result as a user message', async () => {
  const s = setup();
  s.replies.push(openaiReply('', [['look', {}]]), openaiReply('A wall.'));
  await s.say('what do you see');
  expect(messages(s, 1).slice(3)).toEqual([
    { role: 'tool', tool_call_id: 'c0', content: 'Photo taken.' },
    {
      role: 'user',
      content: [
        { type: 'text', text: 'Photo from your camera.' },
        { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,PHOTO' } },
      ],
    },
  ]);
  expect(s.states).toContain('looking');
});

test('openai: sends back what the server attached to a tool call', async () => {
  const s = setup();
  const extra_content = { google: { thought_signature: 'sig' } };
  const call = { index: 0, id: 'x', extra_content, function: { name: 'turn', arguments: '{"degrees":9}' } };
  s.replies.push(
    sse([{ choices: [{ delta: { tool_calls: [call] }, finish_reason: 'tool_calls' }] }, '[DONE]']),
    openaiReply('Ok.'),
  );
  await s.say('turn');
  expect(messages(s, 1)[2].tool_calls[0]).toMatchObject({ id: 'x', extra_content });
});

test('tells the user when the model cannot take pictures', async () => {
  const s = setup();
  s.replies.push(openaiReply('', [['look', {}]]), () =>
    json({ error: 'this model does not support image input' }, 500),
  );
  await s.say('look');
  expect(s.errors).toEqual(['The model "llm" cannot look at pictures. Choose a vision model in settings.']);
});

test('runs only enabled tools and reports bad arguments to the model', async () => {
  const s = setup(config({ enabledTools: ['turn'] }));
  const bad = { choices: [{ delta: { tool_calls: [{ function: { name: 'turn', arguments: '{oops' } }] } }] };
  s.replies.push(openaiReply('', [['move', { centimeters: 10 }]]), sse([bad, '[DONE]']), openaiReply('Sorry.'));
  await s.say('move');
  expect(s.deps.body.move).not.toHaveBeenCalled();
  expect(s.deps.body.turn).not.toHaveBeenCalled();
  expect(messages(s, 2).map((m: any) => m.content)).toEqual(
    expect.arrayContaining([
      'Failed: There is no tool called move.',
      'Failed: The arguments were not a JSON object.',
    ]),
  );
});

test('limits the rounds in one turn and keeps every call answered', async () => {
  const s = setup();
  for (let i = 0; i <= MAX_ROUNDS; i++) s.replies.push(openaiReply('', [['turn', { degrees: 1 }]]));
  s.replies.push(openaiReply('Ok.'));
  await s.say('spin');
  expect(s.deps.body.turn).toHaveBeenCalledTimes(MAX_ROUNDS);
  expect(s.log.at(-1)).toBe('speak That took too many steps, so I stopped.');
  await s.say('again');
  const history = messages(s, MAX_ROUNDS + 1);
  expect(history.filter((m: any) => m.role === 'tool')).toHaveLength(MAX_ROUNDS + 1);
});

const httpTool: HttpTool = {
  id: '1',
  name: 'the weather',
  description: 'Weather',
  parameters: { type: 'object', properties: { city: { type: 'string' } }, required: ['city'] },
  method: 'GET',
  url: 'http://home.test/w?x=1',
  headers: { Authorization: 'Bearer hush' },
};

test.each(['GET', 'POST'] as const)('runs an HTTP tool with %s, capping the result', async (method) => {
  const s = setup(config({ httpTools: [{ ...httpTool, method }] }));
  s.replies.push(
    openaiReply('', [['the_weather', { city: 'A b' }]]),
    () => stream(['x'.repeat(MAX_RESULT_CHARS + 50)]),
    openaiReply('Sunny.'),
  );
  await s.say('weather');
  const request = s.requests[1];
  expect(request.url).toBe(method === 'GET' ? 'http://home.test/w?x=1&city=A%20b' : 'http://home.test/w?x=1');
  expect(request.body).toEqual(method === 'GET' ? undefined : { city: 'A b' });
  expect(messages(s, 1)[3].content).toBe(`${'x'.repeat(MAX_RESULT_CHARS)} [cut]`);
});

test('a failed or incomplete HTTP tool call is a failed result without header values', async () => {
  const s = setup(config({ httpTools: [httpTool] }));
  s.replies.push(
    openaiReply('', [['the_weather', {}], ['the_weather', { city: 'x' }]]),
    () => new Response('bad Bearer hush', { status: 500 }),
    openaiReply('No.'),
  );
  await s.say('weather');
  expect(messages(s, 1).slice(3).map((m: any) => m.content)).toEqual([
    'Failed: Missing arguments: city.',
    'Failed: HTTP 500: bad ***',
  ]);
});

test('anthropic: retries once when overloaded', async () => {
  const s = setup(claude());
  s.replies.push(
    () => json({ type: 'error', error: { type: 'overloaded_error' } }, 529),
    claudeReply([{ type: 'text', text: 'Hi.' }]),
  );
  s.brain.sendText('hi');
  await new Promise((done) => setTimeout(done, 1200));
  expect(s.log).toContain('speak Hi.');
  expect(s.errors).toEqual([]);
});

test('anthropic: a refusal is spoken plainly and removed from the history', async () => {
  const s = setup(claude());
  s.replies.push(claudeReply([], 'refusal'), claudeReply([{ type: 'text', text: 'Hi.' }]));
  await s.say('bad thing');
  await s.say('hi');
  expect(s.log).toContain("speak Sorry, I can't help with that.");
  expect(messages(s, 1)).toHaveLength(1);
});

test('anthropic: max_tokens does not run a cut off tool call', async () => {
  const s = setup(claude());
  s.replies.push(
    claudeReply([{ type: 'tool_use', id: 't', name: 'move', input: { centimeters: 5 } }], 'max_tokens'),
    claudeReply([{ type: 'text', text: 'Hi.' }]),
  );
  await s.say('move');
  await s.say('hi');
  expect(s.deps.body.move).not.toHaveBeenCalled();
  expect(s.errors).toEqual(['The reply was cut off. Raise the token limit in settings.']);
  expect(messages(s, 1)[2].content[0]).toMatchObject({ tool_use_id: 't', is_error: true });
});

test('anthropic: after a fallback, the declined tool call is not run or sent back', async () => {
  const s = setup(claude());
  s.replies.push(
    claudeReply([
      { type: 'tool_use', id: 't', name: 'move', input: { centimeters: 5 } },
      { type: 'fallback', from: { model: 'a' }, to: { model: 'b' } },
      { type: 'text', text: 'Hi.' },
    ]),
    claudeReply([{ type: 'text', text: 'Hi.' }]),
  );
  await s.say('hi');
  await s.say('hi');
  expect(s.deps.body.move).not.toHaveBeenCalled();
  expect(messages(s, 1)[1].content.map((b: any) => b.type)).toEqual(['fallback', 'text']);
});

test('keeps the conversation until it is idle, large, reconfigured or forgotten', async () => {
  let now = 1_000_000;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  const s = setup();
  const turn = async (text = 'hi', reply = 'Ok.') => {
    s.replies.push(openaiReply(reply));
    await s.say(text);
    return s.chats().at(-1)!.body.messages.length - 1;
  };
  expect(await turn()).toBe(1);
  expect(await turn()).toBe(3);
  now += IDLE_RESET_MS + 1;
  expect(await turn()).toBe(1);
  expect(await turn('x'.repeat(MAX_HISTORY_CHARS.openai))).toBe(3);
  expect(await turn()).toBe(1);
  s.brain.configure(config({ personality: 'Grumpy.' }), 'hey robot');
  expect(await turn()).toBe(1);
  s.brain.forget();
  expect(await turn()).toBe(1);
});

test('photos count towards the history limit', () => {
  const photo = { type: 'image', source: { type: 'base64', data: 'x'.repeat(50_000) } };
  const url = { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${'x'.repeat(50_000)}` } };
  expect(historySize([photo, url])).toBeGreaterThan(2 * PHOTO_CHARS);
  expect(historySize([photo, url])).toBeLessThan(3 * PHOTO_CHARS);
});
