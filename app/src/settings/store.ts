import { File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';

import type { BrainConfig, HttpTool, Provider } from '../brain/types';
import { createStore } from '../ui/createStore';
import {
  AppSettings,
  DEFAULT_SETTINGS,
  DeviceSettings,
  fitToSchema,
  parseSettings,
  removeProvider,
  serializeSettings,
} from './model';

const file = new File(Paths.document, 'config.json');
const keyName = (providerId: string) => `key.${providerId}`;
const headersName = (toolId: string) => `headers.${toolId}`;

const store = createStore<AppSettings & { loaded: boolean }>({ ...DEFAULT_SETTINGS, loaded: false });

export const useSettings = () => useSyncExternalStore(store.subscribe, store.get);
export const getSettings = store.get;

async function readHeaders(tool: HttpTool): Promise<HttpTool> {
  try {
    const saved = await SecureStore.getItemAsync(headersName(tool.id));
    return saved ? { ...tool, headers: JSON.parse(saved) } : tool;
  } catch {
    console.warn('Could not read the headers of a tool');
    return tool;
  }
}

async function read(): Promise<AppSettings> {
  if (!file.exists) return DEFAULT_SETTINGS;
  const content = await file.text();
  let value: unknown;
  try {
    value = JSON.parse(content);
  } catch {
    // Keeps the unreadable file, because the next change overwrites the settings.
    new File(Paths.document, 'config.invalid.json').writeSync(content);
    console.warn('The settings file is unreadable, using defaults');
  }
  return parseSettings(value);
}

let loading: Promise<void> | null = null;

export function loadSettings(): Promise<void> {
  loading ??= (async () => {
    const settings = await read();
    const httpTools = await Promise.all(settings.brain.httpTools.map(readHeaders));
    store.set({ ...settings, brain: { ...settings.brain, httpTools }, loaded: true });
  })();
  return loading;
}

function save(settings: AppSettings): void {
  // Nothing is written before loading, which would replace the saved settings with defaults.
  if (!store.get().loaded) return;
  store.set({ ...settings, loaded: true });
  try {
    file.writeSync(serializeSettings(settings));
  } catch {
    console.warn('Could not save the settings');
  }
}

export function updateBrain(changes: Partial<BrainConfig>): void {
  const { brain, device } = store.get();
  save({ brain: { ...brain, ...changes }, device });
}

export function updateDevice(changes: Partial<DeviceSettings>): void {
  const { brain, device } = store.get();
  save({ brain, device: { ...device, ...changes } });
}

export function getApiKey(providerId: string): Promise<string | null> {
  return SecureStore.getItemAsync(keyName(providerId));
}

/** `key`: undefined keeps the stored key, an empty string removes it. */
export async function saveProvider(provider: Provider, key?: string): Promise<void> {
  if (key) await SecureStore.setItemAsync(keyName(provider.id), key);
  else if (key === '') await SecureStore.deleteItemAsync(keyName(provider.id));
  const { brain } = store.get();
  const { providers } = brain;
  const exists = providers.some((p) => p.id === provider.id);
  updateBrain({
    ...fitToSchema(brain, provider),
    providers: exists
      ? providers.map((p) => (p.id === provider.id ? provider : p))
      : [...providers, provider],
  });
}

export async function deleteProvider(providerId: string): Promise<void> {
  const { brain, device } = store.get();
  save({ brain: removeProvider(brain, providerId), device });
  await SecureStore.deleteItemAsync(keyName(providerId));
}

export async function saveHttpTool(tool: HttpTool): Promise<void> {
  if (Object.keys(tool.headers).length) {
    await SecureStore.setItemAsync(headersName(tool.id), JSON.stringify(tool.headers));
  } else await SecureStore.deleteItemAsync(headersName(tool.id));
  const { httpTools } = store.get().brain;
  const exists = httpTools.some((t) => t.id === tool.id);
  updateBrain({
    httpTools: exists ? httpTools.map((t) => (t.id === tool.id ? tool : t)) : [...httpTools, tool],
  });
}

export async function deleteHttpTool(toolId: string): Promise<void> {
  updateBrain({ httpTools: store.get().brain.httpTools.filter((t) => t.id !== toolId) });
  await SecureStore.deleteItemAsync(headersName(toolId));
}
