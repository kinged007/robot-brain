/** The voices of Groq's speech models. No endpoint lists them. */
const VOICES = new Map([
  ['canopylabs/orpheus-v1-english', ['autumn', 'diana', 'hannah', 'austin', 'daniel', 'troy']],
  ['canopylabs/orpheus-arabic-saudi', ['abdullah', 'fahad', 'sultan', 'lulwa', 'noura', 'aisha']],
]);

export const groqVoices = (model: string) =>
  VOICES.get(model)?.map((value) => ({ value, label: value.charAt(0).toUpperCase() + value.slice(1) }));

/** Replaces a voice that the model is known not to have. */
export function fitVoice(model: string, voice: string): string {
  const voices = VOICES.get(model);
  return !voices || voices.includes(voice) ? voice : voices[0];
}
