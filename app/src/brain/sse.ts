import { abortable, Exchange } from './http';

/** Calls `onData` with the payload of each `data:` line of a server-sent event stream. */
export async function readEvents({ response, signal, touch }: Exchange, onData: (data: string) => void) {
  const decoder = new TextDecoder();
  const line = (bytes: Uint8Array) => {
    const text = decoder.decode(bytes).replace(/\r$/, '');
    if (text.startsWith('data:')) onData(text.slice(5).trim());
  };
  const reader = response.body?.getReader();
  if (!reader) {
    const text = await abortable(response.text(), signal);
    for (const part of text.split('\n')) line(new TextEncoder().encode(part));
    return;
  }
  // Lines are split as bytes, so a character cut between two chunks is decoded whole.
  let pending = new Uint8Array(0);
  try {
    for (;;) {
      const { done, value } = await abortable(reader.read(), signal);
      if (done) break;
      touch();
      const bytes = new Uint8Array(pending.length + value.length);
      bytes.set(pending);
      bytes.set(value, pending.length);
      let start = 0;
      for (let end = bytes.indexOf(10); end >= 0; end = bytes.indexOf(10, start)) {
        line(bytes.subarray(start, end));
        start = end + 1;
      }
      pending = bytes.slice(start);
    }
    if (pending.length) line(pending);
  } finally {
    reader.cancel().catch(() => {});
  }
}
