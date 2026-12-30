import { isHttpUrl, isInsecureUrl } from '../url';

test.each([
  'https://api.openai.com/v1',
  'http://192.168.1.10:11434/v1',
  'http://10.0.0.5',
  'http://172.20.0.1',
  'http://127.0.0.1:8080',
  'http://100.100.1.2',
  'http://localhost:11434',
  'http://nas:11434',
  'http://mac.local/v1',
  'http://[::1]:11434',
  'http://[fd12::1]',
])('%s is not flagged', (url) => {
  expect(isInsecureUrl(url)).toBe(false);
});

test.each([
  'http://api.example.com/v1',
  'HTTP://8.8.8.8',
  'http://172.32.0.1',
  'http://192.168.1.10.example.com',
  'http://192.168.1.10@example.com',
  'http://[2001:db8::1]:80',
  'http://2130706433.example.com',
  'http://134744072',
])('%s is flagged', (url) => {
  expect(isInsecureUrl(url)).toBe(true);
});

test('accepts only http and https URLs with a host', () => {
  expect(isHttpUrl('https://api.anthropic.com')).toBe(true);
  expect(isHttpUrl('api.anthropic.com')).toBe(false);
  expect(isHttpUrl('ftp://host')).toBe(false);
  expect(isHttpUrl('http://')).toBe(false);
});
