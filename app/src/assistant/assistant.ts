import { fetch } from 'expo/fetch';
import { useSyncExternalStore } from 'react';

import { AppState } from 'react-native';

import { Brain, BrainConfig, createBrain } from '../brain';
import { createAlarms } from '../brain/alarms';
import { createAudioOut } from '../device/audioOut';
import { createSimulatedBody } from '../device/body';
import { camera } from '../device/camera';
import { createRemarks } from '../core/surroundings';
import { wakeFeedback } from '../listener/feedback';
import { listener } from '../listener/listener';
import { getApiKey } from '../settings/store';
import { createStore } from '../ui/createStore';
import { gateAudioOut } from './gatedAudioOut';
import { homeAssistant } from './homeAssistant';
import { memory } from './memory';
import { timers } from './timers';
import { INITIAL_VIEW, reduce, ViewEvent } from './view';

const ERROR_MS = 6000;

const store = createStore(INITIAL_VIEW);
export const useAssistantView = () => useSyncExternalStore(store.subscribe, store.get);

let errorTimer: ReturnType<typeof setTimeout>;

// The chime is the robot's own sound, which the noise detector must ignore.
let ringing = false;

function dispatch(event: ViewEvent): void {
  store.set(reduce(store.get(), event));
  const { state, action } = store.get();
  listener.setBusy(state !== 'idle' || action !== null || ringing);
  if (event.type === 'error' && event.message) {
    clearTimeout(errorTimer);
    errorTimer = setTimeout(() => dispatch({ type: 'error', message: null }), ERROR_MS);
  }
}

export const appFetch = fetch as unknown as typeof globalThis.fetch;

const body = createSimulatedBody((action) => dispatch({ type: 'action', action }));
const audioOut = gateAudioOut(createAudioOut(), (signal) => listener.readyForPlayback(signal));

let brain: Brain | null = null;
let config: { brain: BrainConfig; wakePhrase: string } | null = null;
let followUpSeconds = 0;
let restored = false;
const remarkOnNoise = createRemarks();
// A follow-up capture can be noise, so the screen changes only when it turns out to have words.
let unheard = false;

function create(): Brain {
  const created = createBrain({
    fetch: appFetch,
    getApiKey,
    camera,
    memory,
    timers,
    homeAssistant,
    body,
    audioOut,
    events: {
      onState: (state) => dispatch({ type: 'state', state }),
      onExpression: (expression) => dispatch({ type: 'expression', expression }),
      onTranscript: (text) => {
        if (unheard) dispatch({ type: 'wake' });
        unheard = false;
        listener.closeFollowUp();
        dispatch({ type: 'transcript', text });
      },
      onReply: (text) => dispatch({ type: 'reply', text }),
      onRemark: (text, about) => dispatch({ type: 'remark', text, about }),
      onDiscard: () => dispatch({ type: 'error', message: 'Ignored: no wake phrase heard' }),
      onError: (message) => dispatch({ type: 'error', message }),
      onTurnEnd: (ended) => {
        if (ended) {
          listener.closeFollowUp();
          // Closes the capture of "shut up" now, unless the user is still speaking.
          void listener.readyForPlayback(new AbortController().signal);
        } else if (unheard) listener.resumeFollowUp();
        else if (followUpSeconds) listener.openFollowUp(followUpSeconds);
      },
    },
  });
  if (config) created.configure(config.brain, config.wakePhrase);
  return created;
}

function withBrain(call: (brain: Brain) => void): void {
  try {
    brain ??= create();
    call(brain);
  } catch (error) {
    dispatch({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  }
}

const alarms = createAlarms({
  timers,
  ready: () => {
    const { state, action } = store.get();
    const idle = state === 'idle' && action === null && !listener.getSnapshot().capturing;
    return idle && AppState.currentState === 'active';
  },
  async chime(signal) {
    await listener.readyForPlayback(signal);
    if (signal.aborted) return;
    listener.closeFollowUp();
    dispatch({ type: 'ring' });
    wakeFeedback(true);
  },
  ringing(on) {
    ringing = on;
    const { state, action } = store.get();
    listener.setBusy(on || state !== 'idle' || action !== null);
  },
  say(line, signal) {
    let said = false;
    withBrain((b) => (said = b.say(line, signal, 'timer')));
    return said;
  },
  show(line) {
    dispatch({ type: 'remark', text: line, about: 'timer' });
    dispatch({ type: 'error', message: `The robot could not speak. ${line}` });
  },
});
let watching = false;

export const assistant = {
  configure(brainConfig: BrainConfig, wakePhrase: string, followUp: number): void {
    followUpSeconds = followUp;
    config = { brain: brainConfig, wakePhrase };
    if (brainConfig.memory && !restored) {
      restored = true;
      void memory.load().then(() => dispatch({ type: 'restore', exchanges: memory.get().exchanges }));
    }
    if (brain) withBrain((b) => b.configure(brainConfig, wakePhrase));
    if (!watching) {
      watching = true;
      setInterval(() => void alarms.check(), 1000);
    }
  },
  wake(captureId: number, followUp = false): void {
    unheard = followUp;
    if (!followUp) alarms.stop();
    if (!followUp) dispatch({ type: 'wake' });
    withBrain((b) => b.wake(captureId, followUp));
  },
  capture(captureId: number, wav: Uint8Array): void {
    withBrain((b) => b.capture(captureId, wav));
  },
  /** Sometimes says something about a noise. `signal` aborts when someone speaks first. */
  remark(signal: AbortSignal): void {
    const line = remarkOnNoise(new Date());
    if (line) withBrain((b) => b.say(line, signal));
  },
  sendText(text: string): void {
    unheard = false;
    listener.discardCapture();
    dispatch({ type: 'sent', text });
    withBrain((b) => b.sendText(text));
  },
  /** Stops speech, movement, any request and the open capture. */
  cancel(): void {
    // Going to the background must not dismiss a timer.
    alarms.stop(AppState.currentState === 'active');
    void body.stop();
    if (brain) withBrain((b) => b.cancel());
    // The brain ignores captures until the next wake.
    listener.discardCapture();
    dispatch({ type: 'state', state: 'idle' });
  },
  forget(): void {
    listener.closeFollowUp();
    void memory.clearExchanges();
    if (brain) withBrain((b) => b.forget());
    dispatch({ type: 'forget' });
  },
};
