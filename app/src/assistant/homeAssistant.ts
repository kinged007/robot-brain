import * as SecureStore from 'expo-secure-store';
import { fetch } from 'expo/fetch';

import { createHomeAssistant } from '../brain/homeAssistant';

const KEY = 'homeAssistant';

export const homeAssistant = createHomeAssistant(
  {
    read: () => SecureStore.getItemAsync(KEY),
    write: (text) => SecureStore.setItemAsync(KEY, text),
    delete: () => SecureStore.deleteItemAsync(KEY),
  },
  fetch as unknown as typeof globalThis.fetch,
);
