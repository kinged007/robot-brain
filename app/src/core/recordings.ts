/** Names of the capture and speech files that the app writes to its cache. */
export const isRecording = (name: string): boolean =>
  /^(capture-\d+-\d+\.wav|speech-\d+-\d+\.[a-z0-9]+)$/.test(name);
