import { INITIAL_VIEW, reduce, ViewEvent } from '../view';

const run = (...events: ViewEvent[]) => events.reduce(reduce, INITIAL_VIEW);
const texts = (view: typeof INITIAL_VIEW) => view.messages.map((m) => [m.role, m.text]);

test('later transcripts and replies of a turn replace the earlier text', () => {
  const view = run(
    { type: 'wake' },
    { type: 'transcript', text: 'hey robot' },
    // The brain goes idle while it replaces the turn of the shorter capture.
    { type: 'state', state: 'idle' },
    { type: 'transcript', text: 'hey robot turn left' },
    { type: 'reply', text: 'Turn' },
    { type: 'reply', text: 'Turning left.' },
    { type: 'state', state: 'idle' },
    { type: 'wake' },
    { type: 'transcript', text: 'hey robot stop' },
  );
  expect(texts(view)).toEqual([
    ['user', 'hey robot turn left'],
    ['assistant', 'Turning left.'],
    ['user', 'hey robot stop'],
  ]);
  expect(view.reply).toBe('');
});

test('a new transcript clears the previous reply caption', () => {
  const view = run(
    { type: 'transcript', text: 'turn left' },
    { type: 'reply', text: 'Turning left.' },
    { type: 'transcript', text: 'turn left and then right' },
  );
  expect(view.reply).toBe('');
});

test('typed text is listed once', () => {
  const view = run({ type: 'sent', text: 'hello' }, { type: 'transcript', text: 'hello' });
  expect(texts(view)).toEqual([['user', 'hello']]);
});

test('a wake clears the running state, error and captions', () => {
  const view = run(
    { type: 'state', state: 'speaking' },
    { type: 'expression', expression: 'happy' },
    { type: 'error', message: 'No connection' },
    { type: 'wake' },
  );
  expect(view).toMatchObject({ state: 'idle', expression: 'neutral', error: null, transcript: '' });
});

test('saved exchanges are shown after a restart, and do not replace newer messages', () => {
  const restore: ViewEvent = { type: 'restore', exchanges: [{ user: 'hi', reply: 'Hello.' }, { user: 'bye', reply: '' }] };
  expect(texts(run(restore))).toEqual([['user', 'hi'], ['assistant', 'Hello.'], ['user', 'bye']]);
  expect(texts(run({ type: 'sent', text: 'now' }, restore))).toEqual([['user', 'now']]);
});

test('a remark has its own face and caption, and is not listed in Chat', () => {
  const after = run(
    { type: 'transcript', text: 'tell me a joke' },
    { type: 'expression', expression: 'happy' },
    { type: 'reply', text: 'Here is one!' },
  );
  const view = reduce(after, { type: 'remark', text: 'What was that?' });
  expect(view).toMatchObject({ expression: 'curious', transcript: '', reply: 'What was that?' });
  expect(view.messages).toBe(after.messages);
});
