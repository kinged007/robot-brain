import type { Provider } from '../brain/types';

export type Preset = Omit<Provider, 'id'> & { label: string; note: string };

export const PRESETS: Preset[] = [
  {
    label: 'Anthropic',
    name: 'Anthropic',
    schema: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
    note: 'Language model only.',
  },
  {
    label: 'OpenAI',
    name: 'OpenAI',
    schema: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    note: 'Language model, speech to text and text to speech.',
  },
  {
    label: 'Groq',
    name: 'Groq',
    schema: 'openai',
    baseUrl: 'https://api.groq.com/openai/v1',
    note: 'Language model, speech to text and text to speech.',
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
    note: 'OpenAI schema: include the version path, such as /v1. Anthropic schema: the host only.',
  },
];

export const ANTHROPIC_MODEL = 'claude-opus-5-6';
export const ANTHROPIC_HINT =
  'Suggested: claude-opus-5-6 with effort low. claude-haiku-5-5 is cheaper.';
