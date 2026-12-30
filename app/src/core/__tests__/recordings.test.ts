import { isRecording } from '../recordings';

test('matches only the capture and speech files', () => {
  expect(isRecording('capture-1767100000000-0.wav')).toBe(true);
  expect(isRecording('speech-1767100000000-12.mp3')).toBe(true);
  for (const name of ['chime.wav', 'speech.wav', 'capture-notes.txt', 'my-capture-1-0.wav']) {
    expect(isRecording(name)).toBe(false);
  }
});
