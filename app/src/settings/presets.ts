import type { Provider } from '../brain/types';

export type KeyGuide = { kind: 'key'; keyUrl: string; keyFormat: RegExp; steps: string[] };

/** How the app leads the user through connecting. Without it, the form is shown. */
export type Guide = KeyGuide | { kind: 'openrouter' };

export type Preset = Omit<Provider, 'id'> & {
  label: string;
  note: string;
  info?: string;
  guide?: Guide;
};

const BILLING = 'An API key is billed separately from a ChatGPT or Claude subscription.';

const keyGuide = (
  keyUrl: string,
  keyFormat: RegExp,
  create: string,
  copy = 'Copy the key, then close the page.',
): KeyGuide => ({
  kind: 'key',
  keyUrl,
  keyFormat,
  steps: ['Open the key page and sign in.', create, copy],
});

export const PRESETS: Preset[] = [
  {
    label: 'OpenRouter',
    name: 'OpenRouter',
    schema: 'openai',
    baseUrl: 'https://openrouter.ai/api/v1',
    note: 'Language model and speech to text. Text to speech works with models that return WAV.',
    info: 'One account for models from many companies.',
    guide: { kind: 'openrouter' },
  },
  {
    label: 'Groq',
    name: 'Groq',
    schema: 'openai',
    baseUrl: 'https://api.groq.com/openai/v1',
    note: 'Language model, speech to text and text to speech.',
    info: 'Groq has a free tier.',
    guide: keyGuide('https://console.groq.com/keys', /^gsk_[\w-]{20,}$/, 'Press "Create API Key".'),
  },
  {
    label: 'OpenAI',
    name: 'OpenAI',
    schema: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    note: 'Language model, speech to text and text to speech.',
    info: BILLING,
    guide: keyGuide(
      'https://platform.openai.com/api-keys',
      /^sk-(?!ant-|or-)[\w-]{20,}$/,
      'Press "Create new secret key".',
    ),
  },
  {
    label: 'Anthropic',
    name: 'Anthropic',
    schema: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
    note: 'Language model only.',
    info: BILLING,
    guide: keyGuide('https://platform.claude.com/keys/api-keys', /^sk-ant-[\w-]{20,}$/, 'Press "Create Key".'),
  },
  {
    label: 'Google Gemini',
    name: 'Gemini',
    schema: 'openai',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    note: 'Language model only.',
    guide: keyGuide(
      'https://aistudio.google.com/apikey',
      /^(AIza[\w-]{30,}|AQ\.[\w.-]{20,})$/,
      'Press "Create API key".',
    ),
  },
  {
    label: 'ElevenLabs',
    name: 'ElevenLabs',
    schema: 'elevenlabs',
    baseUrl: 'https://api.elevenlabs.io',
    note: 'Text to speech only.',
    info: 'ElevenLabs has a free plan. It cannot use voices from the Voice Library.',
    guide: keyGuide(
      'https://elevenlabs.io/app/developers/api-keys',
      /^sk_\w{20,}$/,
      'Press "Create Key" and allow Text to Speech, Voices and Models.',
    ),
  },
  {
    label: 'Deepgram',
    name: 'Deepgram',
    schema: 'deepgram',
    baseUrl: 'https://api.deepgram.com',
    note: 'Text to speech only.',
    info: 'New accounts get free credit without a card.',
    guide: keyGuide(
      'https://console.deepgram.com/signup?jump=keys',
      /^[0-9a-z]{32,64}$/,
      'Press "Create a New API Key", enter a name and press "Create Key".',
      'Copy the key, which is shown only once. Press "Got it", then close the page.',
    ),
  },
  {
    label: 'Home server (Ollama)',
    name: 'Home server',
    schema: 'openai',
    baseUrl: 'http://192.168.1.10:11434/v1',
    note: 'Change the address to your computer. Ollama needs OLLAMA_HOST=0.0.0.0 and no key.',
  },
  {
    label: 'Custom gateway',
    name: 'Gateway',
    schema: 'openai',
    baseUrl: '',
    note: 'OpenAI schema: include the version path, such as /v1. Other schemas: the host only.',
  },
];

export const ANTHROPIC_MODEL = 'claude-opus-5-6';
export const ANTHROPIC_HINT =
  'Suggested: claude-opus-5-6 with effort low. claude-haiku-5-5 is cheaper.';
