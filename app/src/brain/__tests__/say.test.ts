import { config, openaiReply, settle, setup } from '../testFakes';

const signal = () => new AbortController().signal;

async function say(brain: ReturnType<typeof setup>['brain'], cancel = signal()) {
  brain.say('What was that?', cancel);
  await settle();
}

test('says the line with the configured voice, without a request and without a turn end', async () => {
  const { brain, requests, log, states, ends } = setup();
  await say(brain);
  expect(log).toEqual(['remark What was that?', 'speak What was that?']);
  expect(states).toEqual(['speaking', 'idle']);
  expect(requests).toEqual([]);
  expect(ends).toEqual([]);
});

test('uses the speech server', async () => {
  const { brain, speech, requests, log } = setup(
    config({ tts: { kind: 'server', providerId: 'o', model: 'tts', voice: 'v' } }),
  );
  speech.push(() => new Response('AUDIO'));
  await say(brain);
  expect(requests.map((r) => r.body.input)).toEqual(['What was that?']);
  expect(log).toContain('play AUDIO');
});

test('the next command tells the model what was said, once', async () => {
  const { brain, replies, chats, say: type } = setup();
  await say(brain);
  replies.push(openaiReply('Oh, the door.'), openaiReply('Yes.'));
  await type('that was the door');
  await type('did you hear it?');
  const users = chats()[1].body.messages.filter((m: any) => m.role === 'user');
  expect(users[0].content).toBe(
    '[Before this you heard a noise and said "What was that?" on your own.]\nthat was the door',
  );
  expect(users[1].content).toBe('did you hear it?');
});

test.each([
  ['a wake', (brain: ReturnType<typeof setup>['brain']) => brain.wake(2)],
  ['a tap', (brain: ReturnType<typeof setup>['brain']) => brain.cancel()],
])('%s stops it', async (_, stop) => {
  const { brain, deps, states } = setup();
  let aborted: AbortSignal | undefined;
  jest.mocked(deps.audioOut.speak).mockImplementation((_text, _voice, abort) => {
    aborted = abort;
    return new Promise(() => {});
  });
  await say(brain);
  stop(brain);
  await settle();
  expect(aborted!.aborted).toBe(true);
  expect(states).toEqual(['speaking', 'idle']);
});

test('speech before it starts drops it, and it is not mentioned later', async () => {
  const { brain, log, replies, chats, say: type } = setup();
  const cancel = new AbortController();
  brain.say('What was that?', cancel.signal);
  cancel.abort();
  await settle();
  replies.push(openaiReply('Hi.'));
  await type('hello');
  expect(log).not.toContain('speak What was that?');
  expect(chats()[0].body.messages.at(-1).content).toBe('hello');
});

test('says nothing while busy', async () => {
  const { brain, replies, log, say: type } = setup();
  replies.push(() => new Promise<Response>(() => {}));
  await type('hello');
  await say(brain);
  expect(log).not.toContain('speak What was that?');
});

test('a command typed while it is said takes over the state', async () => {
  const { brain, deps, replies, states, say: type } = setup();
  jest.mocked(deps.audioOut.speak).mockImplementationOnce(() => new Promise(() => {}));
  await say(brain);
  replies.push(() => new Promise<Response>(() => {}));
  await type('hello');
  await settle();
  expect(states.at(-1)).toBe('thinking');
});

test('the microphone stopping while it is said ends the speaking state', async () => {
  const { brain, deps, states } = setup();
  jest.mocked(deps.audioOut.speak).mockImplementation(() => new Promise(() => {}));
  const cancel = new AbortController();
  await say(brain, cancel.signal);
  cancel.abort();
  await settle();
  expect(states).toEqual(['speaking', 'idle']);
});

test('tells the model that a timer rang, and reports when it cannot speak', async () => {
  const s = setup();
  expect(s.brain.say('Your timer is up.', new AbortController().signal, 'timer')).toBe(true);
  await settle();
  s.replies.push(openaiReply('Sure.'));
  await s.say('ten more minutes');
  expect(JSON.stringify(s.chats()[0].body.messages)).toContain('a timer or reminder rang and said');
});
