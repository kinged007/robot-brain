import { ChatRequest, ChatSchema, LLM_TIMEOUT_MS, Message, parseArguments, Reply, ToolCall } from './chat';
import { authHeaders, BrainError, endpoint, exchange, pause, serverDetail } from './http';
import { readEvents } from './sse';

type Block = Record<string, any>;

/** Models for which the API reference asks for server-side refusal fallbacks. */
const FALLBACK_MODELS = /^claude-(fable-5-[12]|opus-5(-[56])?|sonnet-5-[56])$/;
const RETRY_DELAY_MS = 1000;

export const anthropic: ChatSchema = {
  user: (text, photo) => ({
    role: 'user',
    content: [
      ...(photo ? [{ type: 'image', source: { type: 'base64', media_type: photo.mediaType, data: photo.base64 } }] : []),
      { type: 'text', text },
    ],
  }),
  assistant: (text) => ({ role: 'assistant', content: [{ type: 'text', text }] }),
  results: (results) => [
    {
      role: 'user',
      content: results.map(({ id, content, isError, photo }) => ({
        type: 'tool_result',
        tool_use_id: id,
        content: photo
          ? [
              { type: 'text', text: content },
              { type: 'image', source: { type: 'base64', media_type: photo.mediaType, data: photo.base64 } },
            ]
          : content,
        ...(isError ? { is_error: true } : {}),
      })),
    },
  ],
  sent: (history) => history,
  async send(request) {
    try {
      return await send(request);
    } catch (error) {
      // Overload is rejected before any output, so the request can be repeated.
      if (!(error instanceof BrainError && error.status === 529)) throw error;
      await pause(RETRY_DELAY_MS, request.signal);
      return send(request);
    }
  },
};

/** The cache marker is added to the sent copy only; the stored history never changes. */
function withCacheMarker(history: Message[]): Message[] {
  const last = history[history.length - 1];
  const content = last.content as Block[];
  return [
    ...history.slice(0, -1),
    { ...last, content: [...content.slice(0, -1), { ...content[content.length - 1], cache_control: { type: 'ephemeral' } }] },
  ];
}

function send({ fetch, server, llm, system, tools, history, signal, onText }: ChatRequest): Promise<Reply> {
  // Gateways often reject the beta, so it is sent to Anthropic itself only.
  const fallbacks = FALLBACK_MODELS.test(llm.model) && /\/\/api\.anthropic\.com(\/|$)/.test(server.provider.baseUrl);
  const body = {
    model: llm.model,
    max_tokens: llm.maxTokens,
    stream: true,
    system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
    ...(tools.length
      ? { tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters })) }
      : {}),
    messages: withCacheMarker(history),
    ...(llm.effort ? { output_config: { effort: llm.effort } } : {}),
    ...(fallbacks ? { fallbacks: 'default' } : {}),
  };
  const headers = {
    'content-type': 'application/json',
    ...authHeaders(server),
    ...(fallbacks ? { 'anthropic-beta': 'server-side-fallback-2026-07-01' } : {}),
  };
  const init = { method: 'POST', headers, body: JSON.stringify(body) };

  return exchange(fetch, server, endpoint(server.provider, '/v1/messages'), init, signal, LLM_TIMEOUT_MS, async (x) => {
    const blocks: Block[] = [];
    const json: string[] = [];
    const invalid = new Set<Block>();
    let stopReason = '';
    let complete = false;
    await readEvents(x, (data) => {
      const event = JSON.parse(data);
      const block = blocks[event.index];
      if (event.type === 'content_block_start') {
        blocks[event.index] = { ...event.content_block };
        if (event.content_block.text) onText(event.content_block.text);
      } else if (event.type === 'content_block_delta' && block) {
        const delta = event.delta;
        if (delta.type === 'text_delta') {
          block.text += delta.text;
          onText(delta.text);
        } else if (delta.type === 'input_json_delta') {
          json[event.index] = (json[event.index] ?? '') + delta.partial_json;
        } else if (delta.type === 'thinking_delta') {
          block.thinking = (block.thinking ?? '') + delta.thinking;
        } else if (delta.type === 'signature_delta') {
          block.signature = (block.signature ?? '') + delta.signature;
        }
      } else if (event.type === 'content_block_stop' && block?.type === 'tool_use' && json[event.index]) {
        const input = parseArguments(json[event.index]);
        if (!input) invalid.add(block);
        block.input = input ?? {};
      } else if (event.type === 'message_delta') {
        stopReason = event.delta?.stop_reason ?? stopReason;
      } else if (event.type === 'message_stop') {
        complete = true;
      } else if (event.type === 'error') {
        if (event.error?.type === 'overloaded_error') {
          throw new BrainError(`${server.provider.name} is overloaded. Try again shortly.`);
        }
        throw new BrainError(`${server.provider.name} failed: ${serverDetail(data, server)}`);
      }
    });
    if (!complete) throw new BrainError(`The reply from ${server.provider.name} was cut off. Try again.`);

    let content = blocks.filter((b) => b && !(b.type === 'text' && !b.text.trim()));
    // After a fallback, the declined model's thinking and tool calls must not be sent back or run.
    const boundary = content.map((b) => b.type).lastIndexOf('fallback');
    content = content.filter(
      (b, i) => i >= boundary || !['thinking', 'redacted_thinking', 'tool_use'].includes(b.type),
    );
    const calls: ToolCall[] = content
      .filter((b) => b.type === 'tool_use')
      .map((b) => ({ id: b.id, name: b.name, input: invalid.has(b) ? undefined : b.input }));
    const stop =
      stopReason === 'refusal'
        ? 'refusal'
        : stopReason === 'max_tokens' || stopReason === 'model_context_window_exceeded'
          ? 'length'
          : calls.length
            ? 'tools'
            : 'done';
    const usable = content.some((b) => b.type === 'text' || b.type === 'tool_use');
    return { message: usable ? { role: 'assistant', content } : null, calls, stop };
  });
}
