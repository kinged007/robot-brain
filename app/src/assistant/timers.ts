import { File, Paths } from 'expo-file-system';

import { createTimers } from '../brain/timers';

const file = new File(Paths.document, 'timers.json');

export const timers = createTimers({
  read: async () => (file.exists ? file.text() : null),
  write: (text) => file.writeSync(text),
});
