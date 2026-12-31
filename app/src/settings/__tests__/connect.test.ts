import { PRESETS } from '../presets';

const mockLog: string[] = [];
const mock = {
  clipboard: '',
  platform: 'android',
  focus: [] as (() => void)[],
  testFails: false,
  saved: [] as [unknown, string][],
  providers: [] as unknown[],
  callback: (_state: string) => '' as string | null,
  authUrl: '',
  stop: jest.fn(),
};

jest.mock('react-native', () => ({
  AppState: {
    addEventListener: (type: string, listener: () => void) => {
      if (type === 'focus') mock.focus.push(listener);
      return { remove: () => (mock.focus = mock.focus.filter((l) => l !== listener)) };
    },
  },
  Platform: {
    get OS() {
      return mock.platform;
    },
  },
}));
jest.mock('expo-clipboard', () => ({
  getStringAsync: async () => (mockLog.push('read'), mock.clipboard),
  setStringAsync: async (text: string) => {
    mockLog.push('clear');
    mock.clipboard = text;
  },
}));
jest.mock('expo-web-browser', () => ({
  openBrowserAsync: async (url: string) => (mockLog.push(`open ${url}`), { type: 'opened' }),
  openAuthSessionAsync: async (url: string) => {
    mock.authUrl = url;
    return { type: 'dismiss' };
  },
}));
jest.mock('expo-crypto', () => {
  const crypto = jest.requireActual('crypto');
  return {
    CryptoDigestAlgorithm: { SHA256: 'sha256' },
    CryptoEncoding: { BASE64: 'base64' },
    getRandomBytes: (n: number) => new Uint8Array(crypto.randomBytes(n)),
    digestStringAsync: async (algorithm: string, text: string) =>
      crypto.createHash(algorithm).update(text).digest('base64'),
  };
});
// Another change adds this module to the app.
jest.mock(
  '../../../modules/loopback',
  () => ({
    startLoopback: async () => ({
      port: 4321,
      stop: mock.stop,
      callback: new Promise<string>((resolve) =>
        setTimeout(() => {
          const answer = mock.callback(new URL(mock.authUrl).searchParams.get('state')!);
          if (answer !== null) resolve(answer);
        }, 0),
      ),
    }),
  }),
  { virtual: true },
);
const mockFetch = jest.fn();
jest.mock('../../assistant/assistant', () => ({ appFetch: (...args: unknown[]) => mockFetch(...args) }));
jest.mock('../../assistant/listModels', () => ({
  fetchModels: async () => {
    mockLog.push('test');
    if (mock.testFails) throw new Error('Groq refused the API key. Check the key in settings.');
    return ['m'];
  },
}));
jest.mock('../store', () => ({
  getSettings: () => ({ brain: { providers: mock.providers } }),
  saveProvider: async (provider: unknown, key: string) => {
    mockLog.push('save');
    mock.saved.push([provider, key]);
  },
}));

/* eslint-disable @typescript-eslint/no-require-imports */
const { codeChallenge, connectFromKeyPage, connectPasted, signInToOpenRouter } =
  require('../connect') as typeof import('../connect');
/* eslint-enable @typescript-eslint/no-require-imports */

const preset = (label: string) => PRESETS.find((p) => p.label === label)!;
const groq = preset('Groq');
const guide = groq.guide as Extract<typeof groq.guide, { kind: 'key' }>;
const KEY = `gsk_${'a'.repeat(40)}`;
/** Put together here, so that no text in the repository looks like a real key. */
const fake = (...prefix: string[]) => `${prefix.join('-')}-${'a'.repeat(40)}`;
const settle = () => new Promise<void>((done) => setTimeout(done, 0));
const signal = () => new AbortController().signal;

beforeEach(() => {
  mockLog.length = 0;
  Object.assign(mock, { clipboard: '', platform: 'android', focus: [], testFails: false, saved: [], providers: [] });
  mock.stop.mockClear();
  mockFetch.mockReset();
});

/** Opens the key page and returns to the app. */
async function visitKeyPage(clipboard: string) {
  const result = connectFromKeyPage(groq, guide, signal());
  await settle();
  expect(mockLog).toEqual([`open ${guide.keyUrl}`]);
  mock.clipboard = clipboard;
  mock.focus.forEach((focus) => focus());
  return result;
}

test('android: reads the clipboard only when the window has focus again, tests, saves and clears', async () => {
  await expect(visitKeyPage(` ${KEY}\n`)).resolves.toBe(true);
  expect(mockLog).toEqual([`open ${guide.keyUrl}`, 'read', 'test', 'save', 'clear']);
  expect(mock.saved).toEqual([[expect.objectContaining({ name: 'Groq', baseUrl: groq.baseUrl }), KEY]]);
  expect(mock.clipboard).toBe('');
  expect(mock.focus).toEqual([]);
});

test('ios: reads the clipboard when the browser is closed', async () => {
  mock.platform = 'ios';
  mock.clipboard = KEY;
  await expect(connectFromKeyPage(groq, guide, signal())).resolves.toBe(true);
  expect(mockLog).toEqual([`open ${guide.keyUrl}`, 'read', 'test', 'save', 'clear']);
});

test('reads nothing without a page opened, or after the screen is left', async () => {
  expect(mockLog).toEqual([]);
  const controller = new AbortController();
  const result = connectFromKeyPage(groq, guide, controller.signal);
  await settle();
  controller.abort();
  await expect(result).resolves.toBe(false);
  expect(mockLog).toEqual([`open ${guide.keyUrl}`]);
  expect(mock.focus).toEqual([]);
});

test.each(['', 'my password', fake('sk', 'ant'), `${KEY} and more`])(
  'does not use "%s" from the clipboard',
  async (clipboard) => {
    await expect(visitKeyPage(clipboard)).resolves.toBe(false);
    expect(mockLog).toEqual([`open ${guide.keyUrl}`, 'read']);
    expect(mock.saved).toEqual([]);
    expect(mock.clipboard).toBe(clipboard);
  },
);

test('a key that fails the test is not saved, and stays on the clipboard', async () => {
  mock.testFails = true;
  await expect(visitKeyPage(KEY)).rejects.toThrow('refused the API key');
  expect(mockLog).not.toContain('save');
  expect(mock.clipboard).toBe(KEY);
});

test('the paste button takes any text, and replaces the provider with the same address', async () => {
  await expect(connectPasted(groq, signal())).resolves.toBe(false);
  mock.clipboard = 'an-unusual-key';
  mock.providers = [{ id: 'p1', name: 'My Groq', schema: 'openai', baseUrl: groq.baseUrl }];
  await expect(connectPasted(groq, signal())).resolves.toBe(true);
  expect(mock.saved).toEqual([[mock.providers[0], 'an-unusual-key']]);
  expect(mock.clipboard).toBe('');
});

test.each([
  ['Groq', KEY],
  ['OpenAI', `sk-proj-${'a_-'.repeat(20)}`],
  ['Anthropic', fake('sk', 'ant')],
  ['Google Gemini', `AIza${'a'.repeat(35)}`],
  ['Google Gemini', `AQ.${'a'.repeat(40)}`],
  ['ElevenLabs', `sk_${'0a'.repeat(24)}`],
  ['Deepgram', '0a'.repeat(20)],
])('%s accepts its key format only', (label, key) => {
  const formats = PRESETS.flatMap((p) => (p.guide?.kind === 'key' ? [[p.label, p.guide.keyFormat] as const] : []));
  expect(formats.filter(([, format]) => format.test(key)).map(([name]) => name)).toEqual([label]);
});

test('the PKCE challenge matches the example of RFC 7636', async () => {
  await expect(codeChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).resolves.toBe(
    'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
  );
});

const openRouter = preset('OpenRouter');
const answer = (body: unknown, ok = true) => ({ ok, json: async () => body });

test('signs in with PKCE, checks the state and saves the key', async () => {
  mock.callback = (state) => `code=abc&state=${state}`;
  mockFetch.mockResolvedValue(answer({ key: 'sk-or-v1-new' }));
  await expect(signInToOpenRouter(openRouter, signal())).resolves.toBe(true);

  const url = new URL(mock.authUrl);
  expect(url.origin + url.pathname).toBe('https://openrouter.ai/auth');
  expect(Object.fromEntries(url.searchParams)).toMatchObject({
    callback_url: 'http://localhost:4321/callback',
    code_challenge_method: 'S256',
    key_label: 'Robot Brain',
  });
  const [target, init] = mockFetch.mock.calls[0];
  expect(target).toBe('https://openrouter.ai/api/v1/auth/keys');
  const body = JSON.parse(init.body);
  expect(body).toMatchObject({ code: 'abc', code_challenge_method: 'S256' });
  expect(body.code_verifier).toMatch(/^[\w-]{43}$/);
  await expect(codeChallenge(body.code_verifier)).resolves.toBe(url.searchParams.get('code_challenge'));
  expect(mockLog).toEqual(['test', 'save']);
  expect(mock.saved[0][1]).toBe('sk-or-v1-new');
  expect(mock.stop).toHaveBeenCalled();
});

test.each([
  ['another state', () => 'code=abc&state=forged', 'did not match'],
  ['no state', () => 'code=abc', 'did not match'],
  ['a refusal', () => 'error=access_denied', 'did not allow'],
])('saves nothing after %s', async (_, callback, message) => {
  mock.callback = callback;
  await expect(signInToOpenRouter(openRouter, signal())).rejects.toThrow(message);
  expect(mockFetch).not.toHaveBeenCalled();
  expect(mock.saved).toEqual([]);
  expect(mock.stop).toHaveBeenCalled();
});

test('closing the browser without a callback stops the listener and saves nothing', async () => {
  mock.callback = () => null;
  await expect(signInToOpenRouter(openRouter, signal())).resolves.toBe(false);
  expect(mock.stop).toHaveBeenCalled();
  expect(mock.saved).toEqual([]);
});

test('saves nothing when the exchange fails', async () => {
  mock.callback = (state) => `code=abc&state=${state}`;
  mockFetch.mockResolvedValue(answer({}, false));
  await expect(signInToOpenRouter(openRouter, signal())).rejects.toThrow('did not give a key');
  expect(mock.saved).toEqual([]);
});

test('an ElevenLabs key that fails the test is not saved', async () => {
  mock.testFails = true;
  mock.clipboard = `sk_${'0a'.repeat(24)}`;
  await expect(connectPasted(preset('ElevenLabs'), signal())).rejects.toThrow('refused');
  expect(mock.saved).toEqual([]);
});
