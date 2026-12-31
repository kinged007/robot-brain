import { expressionTags } from '../speech';
import { config, openaiReply, setup, sse, stream } from '../testFakes';

function filter(chunks: string[]) {
  let text = '';
  const tags: string[] = [];
  const parser = expressionTags(
    (part) => (text += part),
    (tag) => tags.push(tag),
  );
  chunks.forEach((chunk) => parser.push(chunk));
  parser.end();
  return { text, tags };
}

test('tags are found however the stream is split', () => {
  const reply = '[happy] Hi there. [ Sad ]Oh no. [1] and [maybe] stay, and so does [';
  const expected = { text: ' Hi there. Oh no. [1] and [maybe] stay, and so does [', tags: ['happy', 'sad'] };
  expect(filter([reply])).toEqual(expected);
  expect(filter([...reply])).toEqual(expected);
  for (let at = 1; at < reply.length; at++) expect(filter([reply.slice(0, at), reply.slice(at)])).toEqual(expected);
});

test.each([true, false])('tags are neither spoken nor shown, with tools: %s', async (tools) => {
  const s = setup(config(tools ? {} : { enabledTools: [] }));
  const delta = (content: string) => ({ choices: [{ delta: { content } }] });
  s.replies.push(() =>
    stream([sse([delta('[hap'), delta('py] Hello there, friend. [s'), delta('ad] I must go now.'), '[DONE]'])]),
  );
  await s.say('hi');
  expect(s.log).toEqual([
    'heard hi',
    'face happy',
    'speak Hello there, friend.',
    'face sad',
    'speak I must go now.',
  ]);
  expect(jest.mocked(s.brainEvents.onReply).mock.lastCall).toEqual(['Hello there, friend. I must go now.']);
});

test('a reply that is only a tag changes the face without speech', async () => {
  const s = setup();
  s.replies.push(openaiReply('[love]'));
  await s.say('hi');
  expect(s.log).toEqual(['heard hi', 'face love']);
});
