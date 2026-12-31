import { claude, claudeReply, config, json, openaiReply, setup, settle, stream } from '../testFakes';

const sent = (request: { body: unknown }) => String(request.body);

test('a follow-up needs no wake phrase and is sent without a prompt', async () => {
  const s = setup();
  s.brain.wake(2, true);
  s.replies.push(openaiReply('Yes.'));
  await s.hear('and now turn', 2);
  expect(s.log).toEqual(['heard and now turn', 'speak Yes.']);
  expect(sent(s.requests[0])).not.toContain('name="prompt"');
  expect(s.ends).toEqual([false]);
});

test('the wake phrase is still removed from a follow-up', async () => {
  const s = setup();
  s.brain.wake(2, true);
  s.replies.push(openaiReply('Yes.'));
  await s.hear('Hey robot, turn.', 2);
  expect(s.log).toContain('heard turn.');
});

test.each(['', ' . . . '])('a follow-up with the transcript "%s" starts no turn', async (text) => {
  const s = setup();
  s.brain.wake(2, true);
  await s.hear(text, 2);
  expect(s.chats()).toHaveLength(0);
  expect(s.ends).toEqual([false]);
});

test('typed text, errors and a cancelled turn report no end', async () => {
  const s = setup();
  s.replies.push(openaiReply('Yes.'));
  await s.say('hello');
  s.replies.push(() => new Response('no', { status: 401 }));
  s.brain.wake(1);
  await s.hear('hey robot go', 1);
  s.replies.push(() => new Promise<never>(() => {}));
  s.brain.wake(2);
  await s.hear('hey robot go', 2);
  s.brain.cancel();
  await settle();
  expect(s.errors).toHaveLength(1);
  expect(s.ends).toEqual([]);
});

test.each([
  ['openai', config(), openaiReply('Okay then.', [['move', { centimeters: 10 }], ['end_conversation', {}]])],
  [
    'anthropic',
    claude(),
    claudeReply(
      [
        { type: 'text', text: 'Okay then.' },
        { type: 'tool_use', id: 'm', name: 'move', input: { centimeters: 10 } },
        { type: 'tool_use', id: 'e', name: 'end_conversation', input: {} },
      ],
      'tool_use',
    ),
  ],
])('end_conversation stops everything and leaves a valid %s history', async (schema, settings, reply) => {
  const s = setup(settings);
  let spoken: AbortSignal | undefined;
  s.deps.audioOut.speak = (_text, _voice, signal) => {
    spoken = signal;
    return new Promise<void>((done) => signal.addEventListener('abort', () => done()));
  };
  s.replies.push(reply);
  await s.hear('hey robot shut up');

  expect(s.chats()).toHaveLength(1);
  expect(spoken?.aborted ?? true).toBe(true);
  expect(s.deps.body.stop).toHaveBeenCalled();
  expect(s.deps.body.move).not.toHaveBeenCalled();
  expect(s.ends).toEqual([true]);
  expect(s.states.at(-1)).toBe('idle');

  s.deps.audioOut.speak = async () => {};
  s.replies.push(schema === 'openai' ? openaiReply('Hi.') : claudeReply([{ type: 'text', text: 'Hi.' }]));
  s.brain.wake(2);
  await s.hear('hey robot hello', 2);

  const messages = s.chats()[1].body.messages.filter((m: { role: string }) => m.role !== 'system');
  const roles = messages.map((m: { role: string }) => m.role);
  if (schema === 'openai') {
    expect(roles).toEqual(['user', 'assistant', 'tool', 'tool', 'assistant', 'user']);
    expect(messages.slice(2, 4).map((m: { tool_call_id: string }) => m.tool_call_id)).toEqual(['c0', 'c1']);
  } else {
    expect(roles).toEqual(['user', 'assistant', 'user', 'assistant', 'user']);
    expect(messages[2].content.map((b: { tool_use_id: string }) => b.tool_use_id)).toEqual(['m', 'e']);
  }
  expect(s.errors).toEqual([]);
  expect(s.ends).toEqual([true, false]);
});

test('end_conversation is sent when every tool is switched off', async () => {
  const s = setup(config({ enabledTools: [] }));
  s.replies.push(() => stream([openaiReply('Yes.')]));
  await s.say('hello');
  expect(s.chats()[0].body.tools.map((t: { function: { name: string } }) => t.function.name)).toEqual([
    'end_conversation',
  ]);
});

test('a turn that ends while a longer capture is transcribed reports its end later', async () => {
  const s = setup();
  s.replies.push(openaiReply('Yes.'));
  let speak = () => {};
  s.deps.audioOut.speak = () => new Promise<void>((done) => (speak = done));
  await s.hear('hey robot go');
  let transcribed = (_: Response) => {};
  s.transcripts.push(() => new Promise<Response>((done) => (transcribed = done)));
  await s.capture(1);
  speak();
  await settle();
  expect(s.ends).toEqual([]);
  transcribed(json({ text: 'Hey robot, go.' }));
  await settle();
  expect(s.ends).toEqual([false]);
});

test('a long follow-up that mentions the phrase is kept whole', async () => {
  const s = setup();
  const text = 'I was telling my sister about the things we built last week. Robot arms are hard.';
  s.brain.wake(2, true);
  s.replies.push(openaiReply('Yes.'));
  await s.hear(text, 2);
  expect(s.log).toContain(`heard ${text}`);
});
