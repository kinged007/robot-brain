import { sentenceSplitter, stripMarkdown } from '../speech';
import { config, json, openaiReply, setup, settle, sse, stream } from '../testFakes';

const server = config({ tts: { kind: 'server', providerId: 'o', model: 'tts', voice: 'austin' } });
const audio = (text: string) => () => new Response(text, { headers: { 'content-type': 'audio/wav' } });

test('splits sentences as they arrive', () => {
  const out: string[] = [];
  const splitter = sentenceSplitter((s) => out.push(s));
  for (const char of 'It is 3.5 m. Really!\n1. One') splitter.push(char);
  expect(out).toEqual(['It is 3.5 m.', 'Really!']);
  splitter.flush();
  expect(out).toEqual(['It is 3.5 m.', 'Really!', '1. One']);
});

test('cuts long text into pieces a speech server accepts', () => {
  const out: string[] = [];
  const splitter = sentenceSplitter((s) => out.push(s));
  splitter.push('word, '.repeat(100));
  splitter.flush();
  expect(out.every((s) => s.length <= 200)).toBe(true);
  expect(out.join(' ')).toBe('word, '.repeat(100).trim());
});

test('strips markdown', () => {
  expect(stripMarkdown('## Title\n- **bold** and `code` [link](http://x) my_name _it_')).toBe(
    'Title bold and code link my_name it',
  );
  expect(stripMarkdown('---')).toBe('');
  expect(stripMarkdown('42. That is it.')).toBe('42. That is it.');
});

test('starts before the reply is complete, prepares the next sentence and keeps the order', async () => {
  const s = setup(server);
  const chunk = `data: ${JSON.stringify({ choices: [{ delta: { content: 'One. Two. Three. ' } }] })}\n\n`;
  let finishPlaying = () => {};
  jest.mocked(s.deps.audioOut.play).mockImplementation(
    (bytes) =>
      new Promise<void>((done) => {
        s.log.push(`play ${new TextDecoder().decode(bytes)}`);
        finishPlaying = done;
      }),
  );
  s.replies.push(() => stream([chunk], true));
  s.speech.push(audio('1'), audio('2'), audio('3'));
  await s.say('count');

  const synthesised = () => s.requests.filter((r) => r.url.endsWith('/audio/speech'));
  expect(s.log).toEqual(['heard count', 'play 1']);
  expect(synthesised().map((r) => r.body.input)).toEqual(['One.', 'Two.']);
  expect(synthesised()[0].body).toMatchObject({ model: 'tts', voice: 'austin', response_format: 'wav' });
  finishPlaying();
  await settle();
  finishPlaying();
  await settle();
  expect(s.log).toEqual(['heard count', 'play 1', 'play 2', 'play 3']);
});

test('falls back to the device voice and reports it once', async () => {
  const s = setup(server);
  s.replies.push(openaiReply('One. Two. Three.'));
  s.speech.push(
    () => json({ error: { message: 'no' } }, 429, { 'retry-after': '7' }),
    () => json({}, 429),
  );
  await s.say('count');
  expect(s.log).toEqual(['heard count', 'speak One.', 'speak Two.', 'speak Three.']);
  expect(s.errors).toEqual(['Speech failed, using the device voice. Groq rate limit reached. Try again in 7 s.']);
});

test('a failed reply stays active until its speech has ended', async () => {
  const s = setup();
  let finish = () => {};
  jest.mocked(s.deps.audioOut.speak).mockImplementationOnce(() => new Promise<void>((done) => (finish = done)));
  s.replies.push(sse([{ choices: [{ delta: { content: 'One. ' } }] }]));
  await s.say('hi');
  expect(s.states.at(-1)).toBe('speaking');
  finish();
  await settle();
  expect(s.states.at(-1)).toBe('idle');
  expect(s.errors).toEqual(['The reply from Groq was cut off. Try again.']);
});

test('uses the device voice settings', async () => {
  const s = setup(config({ tts: { kind: 'device', voice: 'v' } }));
  s.replies.push(sse([{ choices: [{ delta: { content: 'Hi' }, finish_reason: 'stop' }] }]));
  await s.say('hi');
  expect(s.deps.audioOut.speak).toHaveBeenCalledWith('Hi', 'v', expect.anything());
});
