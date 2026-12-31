import { ChatSchema, LLM_TIMEOUT_MS, parseArguments, ToolCall } from './chat';
import { authHeaders, BrainError, endpoint, exchange, serverDetail } from './http';
import { readEvents } from './sse';
import type { Photo } from './types';

/** `extra` is Gemini's thought signature, which it requires back with the call. */
type Pending = { id: string; name: string; arguments: string; extra?: unknown };

/** Vision servers limit the photos in one request. */
const MAX_PHOTOS = 2;
export const OLD_PHOTO = '(An older photo that is no longer available.)';

/** Drops <think> sections, which some servers put in the reply text. */
function withoutThinking(onText: (delta: string) => void) {
  let buffer = '';
  let thinking = false;
  const push = (delta: string, end = false) => {
    buffer += delta;
    for (;;) {
      const tag = thinking ? '</think>' : '<think>';
      const at = buffer.indexOf(tag);
      if (at < 0) break;
      if (!thinking && at > 0) onText(buffer.slice(0, at));
      buffer = buffer.slice(at + tag.length);
      thinking = !thinking;
    }
    // A tag can be split between two chunks, so its possible start is held back.
    const tag = thinking ? '</think>' : '<think>';
    let keep = end ? 0 : Math.min(tag.length - 1, buffer.length);
    while (keep && !tag.startsWith(buffer.slice(buffer.length - keep))) keep--;
    const ready = buffer.slice(0, buffer.length - keep);
    buffer = buffer.slice(buffer.length - keep);
    if (!thinking && ready) onText(ready);
  };
  return { push, end: () => push('', true) };
}

const imagePart = ({ mediaType, base64 }: Photo) => ({
  type: 'image_url',
  image_url: { url: `data:${mediaType};base64,${base64}` },
});

export const openai: ChatSchema = {
  user: (text, photo) => ({
    role: 'user',
    content: photo ? [{ type: 'text', text }, imagePart(photo)] : text,
  }),
  assistant: (text) => ({ role: 'assistant', content: text }),
  results(results) {
    const messages = results.map(({ id, content, isError }) => ({
      role: 'tool',
      tool_call_id: id,
      content: isError ? `Failed: ${content}` : content,
    }));
    const photos = results.flatMap((r) => (r.photo ? [r.photo] : []));
    if (!photos.length) return messages;
    // Tool messages cannot carry images in this schema.
    return [
      ...messages,
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Photo from your camera.' },
          ...photos.map(imagePart),
        ],
      },
    ];
  },
  sent(history) {
    let photos = 0;
    return history
      .slice()
      .reverse()
      .map((message) => {
        if (!Array.isArray(message.content)) return message;
        const content = message.content
          .slice()
          .reverse()
          .map((part) =>
            part.type === 'image_url' && ++photos > MAX_PHOTOS ? { type: 'text', text: OLD_PHOTO } : part,
          )
          .reverse();
        return { ...message, content };
      })
      .reverse();
  },
  send({ fetch, server, llm, system, tools, history, signal, onText }) {
    const limit = /\/\/api\.openai\.com\//.test(server.provider.baseUrl) ? 'max_completion_tokens' : 'max_tokens';
    const body = {
      model: llm.model,
      [limit]: llm.maxTokens,
      stream: true,
      messages: [{ role: 'system', content: system }, ...openai.sent(history)],
      ...(tools.length ? { tools: tools.map((t) => ({ type: 'function', function: t })) } : {}),
      ...(llm.effort ? { reasoning_effort: llm.effort } : {}),
    };
    const headers = { 'content-type': 'application/json', ...authHeaders(server) };
    const init = { method: 'POST', headers, body: JSON.stringify(body) };
    const url = endpoint(server.provider, '/chat/completions');

    return exchange(fetch, server, url, init, signal, LLM_TIMEOUT_MS, async (x) => {
      const pending: Pending[] = [];
      const byIndex = new Map<number, Pending>();
      let text = '';
      let finish = '';
      let complete = false;
      const spoken = withoutThinking((delta) => {
        text += delta;
        onText(delta);
      });
      await readEvents(x, (data) => {
        if (data === '[DONE]') {
          complete = true;
          return;
        }
        const chunk = JSON.parse(data);
        if (chunk.error) throw new BrainError(`${server.provider.name} failed: ${serverDetail(data, server)}`);
        const choice = chunk.choices?.[0];
        if (!choice) return;
        const delta = choice.delta ?? {};
        if (delta.content) spoken.push(delta.content);
        if (delta.refusal) spoken.push(delta.refusal);
        for (const part of delta.tool_calls ?? []) {
          const index = part.index ?? byIndex.size - (part.id ? 0 : 1);
          let call = byIndex.get(index);
          // Some servers give every call the same index, so a new id also starts a new call.
          if (!call || (part.id && call.id && part.id !== call.id)) {
            call = { id: '', name: '', arguments: '' };
            byIndex.set(index, call);
            pending.push(call);
          }
          call.id ||= part.id ?? '';
          call.extra ??= part.extra_content;
          call.name ||= part.function?.name ?? '';
          const args = part.function?.arguments;
          if (args) call.arguments += typeof args === 'string' ? args : JSON.stringify(args);
        }
        if (choice.finish_reason) finish = choice.finish_reason;
      });
      if (!complete && !finish) throw new BrainError(`The reply from ${server.provider.name} was cut off. Try again.`);
      spoken.end();

      pending.forEach((call, i) => (call.id ||= `call_${history.length}_${i}`));
      const calls: ToolCall[] = pending.map((c) => ({ id: c.id, name: c.name, input: parseArguments(c.arguments) }));
      const toolCalls = pending.map((c) => ({
        id: c.id,
        type: 'function',
        function: { name: c.name, arguments: parseArguments(c.arguments) ? c.arguments || '{}' : '{}' },
        ...(c.extra ? { extra_content: c.extra } : {}),
      }));
      const stop =
        finish === 'content_filter' ? 'refusal' : finish === 'length' ? 'length' : calls.length ? 'tools' : 'done';
      const message =
        text.trim() || calls.length
          ? { role: 'assistant', content: text, ...(calls.length ? { tool_calls: toolCalls } : {}) }
          : null;
      return { message, calls, stop };
    });
  },
};
