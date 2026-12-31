import { File, Paths } from 'expo-file-system';

import { createMemory } from '../brain/memory';

const file = new File(Paths.document, 'memory.json');

export const memory = createMemory({
  read: async () => {
    if (!file.exists) return null;
    const text = await file.text();
    try {
      JSON.parse(text);
    } catch (error) {
      // Keeps the unreadable file, because the next change overwrites the memory.
      new File(Paths.document, 'memory.invalid.json').writeSync(text);
      throw error;
    }
    return text;
  },
  write: (text) => file.writeSync(text),
});
