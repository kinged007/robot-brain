import { claude, claudeReply, config, json, openaiReply, setup, settle, stream } from '../testFakes';

const pending = () => new Promise<never>(() => {});

test('discards a capture without the wake phrase only when asked to', async () => {
  const s = setup();
  await s.hear('nice weather');
  expect(s.log).toEqual(['discard nice weather']);
  expect(s.chats()).toHaveLength(0);

  s.brain.configure(config({ discardWithoutPhrase: false }), 'hey robot');
  s.replies.push(openaiReply('Yes.'));
  await s.hear('nice weather', 2);
  expect(s.log).toContain('heard nice weather');
});

test('waits for the longer capture after one that holds only the wake phrase', async () => {
  const s = setup();
  await s.hear('Hey robot.');
  expect(s.chats()).toHaveLength(0);
  s.replies.push(openaiReply('Yes.'));
  // The phrase was already heard, so a worse transcript of the same audio is kept.
  await s.hear('They wrote what, turn');
  expect(s.log).toEqual(['heard They wrote what, turn', 'speak Yes.']);
});

test('ignores a longer capture with nothing more in it', async () => {
  const s = setup();
  s.replies.push(openaiReply('Yes.'));
  await s.hear('hey robot wave');
  await s.hear('Hey robot, wave.');
  expect(s.chats()).toHaveLength(1);
});

test('the longer capture replaces a finished turn and tells the model what was done', async () => {
  const s = setup(claude());
  s.replies.push(
    claudeReply([{ type: 'tool_use', id: 't', name: 'move', input: { centimeters: 30 } }], 'tool_use'),
    claudeReply([{ type: 'text', text: 'Done.' }]),
    claudeReply([{ type: 'text', text: 'Turned.' }]),
  );
  await s.hear('hey robot move forward');
  await s.hear('hey robot move forward and then turn');

  const { messages } = s.chats()[2].body;
  expect(messages).toHaveLength(1);
  expect(messages[0].content[0].text).toBe(
    '[You already did this: move 30 cm (Moved 30 cm). Do not repeat movements or changes unless asked.]\nmove forward and then turn',
  );
});

test('the longer capture aborts a running turn', async () => {
  const s = setup();
  let signal: AbortSignal | undefined;
  s.replies.push((request) => ((signal = request.signal), pending()), openaiReply('Ok.'));
  await s.hear('hey robot go');
  await s.hear('hey robot go home');
  expect(signal!.aborted).toBe(true);
  expect(s.deps.body.stop).toHaveBeenCalled();
  expect(s.chats()[1].body.messages.slice(1)).toEqual([{ role: 'user', content: 'go home' }]);
  expect(s.errors).toEqual([]);
});

test('a later capture that arrives during transcription replaces the earlier one', async () => {
  const s = setup();
  s.transcripts.push(pending);
  await s.capture(1);
  s.replies.push(openaiReply('Ok.'));
  await s.hear('hey robot go home');
  expect(s.log).toEqual(['heard go home', 'speak Ok.']);
});

test('wake during transcription drops the capture, and old ids are ignored', async () => {
  const s = setup();
  let signal: AbortSignal | undefined;
  s.brain.wake(1);
  s.transcripts.push((request) => ((signal = request.signal), pending()));
  await s.capture(1);
  s.brain.wake(2);
  await s.capture(1);
  expect(signal!.aborted).toBe(true);
  expect(s.requests).toHaveLength(1);
  expect(s.states.at(-1)).toBe('idle');
});

test('cancel during the reply stream stops it, and the history stays valid', async () => {
  const s = setup();
  const first = `data: ${JSON.stringify({ choices: [{ delta: { content: 'One. Two' } }] })}\n\n`;
  s.replies.push(() => stream([first], true), openaiReply('Ok.'));
  await s.say('count');
  s.brain.cancel();
  await s.say('hi');
  expect(s.log).toEqual(['heard count', 'speak One.', 'heard hi', 'speak Ok.']);
  expect(s.chats()[1].body.messages.slice(1)).toEqual([
    { role: 'user', content: 'count' },
    { role: 'assistant', content: '(The user interrupted before you finished.)' },
    { role: 'user', content: 'hi' },
  ]);
  expect(s.errors).toEqual([]);
});

test('wake during a movement stops it and skips the next one', async () => {
  const s = setup();
  jest.mocked(s.deps.body.move).mockImplementationOnce(pending);
  s.replies.push(
    openaiReply('', [
      ['move', { centimeters: 10 }],
      ['turn', { degrees: 10 }],
    ]),
    openaiReply('Ok.'),
  );
  await s.say('go');
  s.brain.wake(1);
  await s.say('hi');
  expect(s.deps.body.stop).toHaveBeenCalled();
  expect(s.deps.body.turn).not.toHaveBeenCalled();
  expect(s.chats()[1].body.messages.slice(3, 6)).toMatchObject([
    { content: 'Failed: Interrupted by the user before it finished.' },
    { content: 'Failed: Not run: the user interrupted.' },
    { role: 'assistant' },
  ]);
});

test('wake aborts speech at once', async () => {
  const s = setup();
  let signal: AbortSignal | undefined;
  jest.mocked(s.deps.audioOut.speak).mockImplementation((_text, _voice, given) => ((signal = given), pending()));
  s.replies.push(openaiReply('One. Two. '));
  await s.say('talk');
  s.brain.wake(1);
  await settle();
  expect(signal!.aborted).toBe(true);
  expect(s.deps.audioOut.speak).toHaveBeenCalledTimes(1);
});

test('wake while the camera is busy', async () => {
  const s = setup();
  jest.mocked(s.deps.camera.takePhoto).mockImplementation(pending);
  s.replies.push(openaiReply('', [['look', {}]]), () => json({}, 500));
  await s.say('look');
  s.brain.wake(1);
  await settle();
  expect(s.chats()).toHaveLength(1);
  expect(s.states.at(-1)).toBe('idle');
});
