import type { BrainState, Expression } from '../brain/types';

export type Message = {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  /** A later transcript or reply of the same turn replaces the text. */
  open: boolean;
};

export type View = {
  state: BrainState;
  /** How often a timer has chimed. */
  rings?: number;
  expression: Expression;
  messages: Message[];
  /** Captions of the current turn. */
  transcript: string;
  reply: string;
  error: string | null;
  /** The running action of the body. */
  action: string | null;
};

export type ViewEvent =
  | { type: 'state'; state: BrainState }
  | { type: 'expression'; expression: Expression }
  | { type: 'wake' }
  | { type: 'sent'; text: string }
  | { type: 'transcript'; text: string }
  | { type: 'reply'; text: string }
  | { type: 'remark'; text: string; about?: 'noise' | 'timer' }
  /** A chime of a timer. It wakes the eyes, also when the face does not change. */
  | { type: 'ring' }
  | { type: 'error'; message: string | null }
  | { type: 'action'; action: string | null }
  | { type: 'forget' }
  | { type: 'restore'; exchanges: readonly { user: string; reply: string }[] };

export const INITIAL_VIEW: View = {
  state: 'idle',
  expression: 'neutral',
  messages: [],
  transcript: '',
  reply: '',
  error: null,
  action: null,
};

const MAX_MESSAGES = 100;

const close = (messages: Message[]) =>
  messages.map((message) => (message.open ? { ...message, open: false } : message));

/** Replaces the last message if it is open and from `role`, and appends otherwise. */
function put(messages: Message[], role: Message['role'], text: string): Message[] {
  const last = messages.at(-1);
  if (last?.open && last.role === role) return [...messages.slice(0, -1), { ...last, text }];
  const id = (last?.id ?? 0) + 1;
  return [...messages, { id, role, text, open: true }].slice(-MAX_MESSAGES);
}

export function reduce(view: View, event: ViewEvent): View {
  switch (event.type) {
    case 'state':
      return { ...view, state: event.state };
    case 'expression':
      return { ...view, expression: event.expression };
    case 'wake':
      // The brain stops everything on a wake. Set here, so that the eyes change in the same frame.
      return {
        ...view,
        state: 'idle',
        expression: 'neutral',
        messages: close(view.messages),
        transcript: '',
        reply: '',
        error: null,
      };
    case 'sent':
      return {
        ...view,
        messages: close(put(close(view.messages), 'user', event.text)),
        transcript: event.text,
        reply: '',
        error: null,
      };
    case 'transcript': {
      const last = view.messages.at(-1);
      // Already listed if it was typed.
      const listed = last?.role === 'user' && last.text === event.text;
      return {
        ...view,
        messages: listed ? view.messages : put(view.messages, 'user', event.text),
        transcript: event.text,
        // A longer capture can replace a turn that has already replied.
        reply: '',
      };
    }
    case 'reply':
      return { ...view, messages: put(view.messages, 'assistant', event.text), reply: event.text };
    case 'remark':
      // Not listed in Chat: nobody started a conversation.
      return { ...view, expression: event.about === 'timer' ? 'happy' : 'curious', transcript: '', reply: event.text };
    case 'ring':
      return { ...view, expression: 'happy', rings: (view.rings ?? 0) + 1 };
    case 'error':
      return { ...view, error: event.message };
    case 'action':
      return { ...view, action: event.action };
    case 'restore': {
      if (view.messages.length) return view;
      let messages: Message[] = [];
      for (const { user, reply } of event.exchanges) {
        messages = close(put(messages, 'user', user));
        if (reply) messages = close(put(messages, 'assistant', reply));
      }
      return { ...view, messages };
    }
    case 'forget':
      return { ...view, messages: [], transcript: '', reply: '', error: null };
  }
}
