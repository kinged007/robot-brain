import { synthesize } from '../audioApi';
import { fitVoice, groqVoices } from '../groq';
import { json, OPENAI } from '../testFakes';

const english = 'canopylabs/orpheus-v1-english';
const arabic = 'canopylabs/orpheus-arabic-saudi';

test('offers the voices of each speech model, and none for another model', () => {
  expect(groqVoices(english)?.map((v) => v.value)).toEqual(['autumn', 'diana', 'hannah', 'austin', 'daniel', 'troy']);
  expect(groqVoices(arabic)?.map((v) => v.value)).toEqual(['abdullah', 'fahad', 'sultan', 'lulwa', 'noura', 'aisha']);
  expect(groqVoices('tts-1')).toBeUndefined();
});

test('replaces only a voice that the model does not have', () => {
  expect(fitVoice(english, 'troy')).toBe('troy');
  expect(fitVoice(arabic, 'troy')).toBe('abdullah');
  expect(fitVoice(english, '')).toBe('autumn');
  expect(fitVoice('tts-1', 'alloy')).toBe('alloy');
});

test('says that the model terms must be accepted', async () => {
  const error = json({ error: { message: 'x', code: 'model_terms_required' } }, 400);
  const server = { provider: OPENAI, apiKey: 'k', model: english };
  const speech = synthesize(async () => error, server, 'troy', 'Hi.', new AbortController().signal);
  await expect(speech).rejects.toThrow('accept the terms of this model once');
});
