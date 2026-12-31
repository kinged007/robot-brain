import { requireOptionalNativeModule } from 'expo';

const native = requireOptionalNativeModule<{
  start(path: string, returnUrl: string): Promise<{ id: number; port: number }>;
  wait(id: number): Promise<string>;
  stop(id: number): Promise<void>;
}>('Loopback');

/** Waits on 127.0.0.1 for one GET to `path`, then sends the browser to `returnUrl`. */
export async function startLoopback({ path, returnUrl }: { path: string; returnUrl: string }): Promise<{
  port: number;
  /** The query string of the callback. Rejects on stop or after 10 minutes. */
  callback: Promise<string>;
  stop: () => void;
}> {
  if (!native) throw new Error('The loopback sign-in callback is only available on Android.');
  const { id, port } = await native.start(path, returnUrl);
  const callback = native.wait(id);
  // A caller that only stops must not get an unhandled rejection.
  callback.catch(() => {});
  return { port, callback, stop: () => void native.stop(id) };
}
