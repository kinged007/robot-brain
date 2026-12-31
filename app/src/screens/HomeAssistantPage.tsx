import { useEffect, useRef, useState } from 'react';
import { Linking, Text } from 'react-native';

import { appFetch } from '../assistant/assistant';
import { homeAssistant } from '../assistant/homeAssistant';
import { DEFAULT_ADDRESS, findServer } from '../brain/homeAssistant';
import { getSettings } from '../settings/store';
import { signInToHomeAssistant } from '../settings/homeSignIn';
import { Button, Field, Row, styles } from '../ui/components';
import { InsecureWarning } from './ProviderForm';
import { changeHome } from './ToolSettings';

const INSTALL = 'https://www.home-assistant.io/installation/';

export function HomeAssistantPage() {
  const [address, setAddress] = useState(() => getSettings().brain.home.homeAssistantUrl ?? DEFAULT_ADDRESS);
  /** The server that is signed in to. */
  const [connected, setConnected] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const current = useRef<AbortController | null>(null);

  useEffect(() => {
    void homeAssistant.url().then(setConnected);
    return () => current.current?.abort();
  }, []);

  const run = async (waiting: string, task: (signal: AbortSignal) => Promise<string>) => {
    current.current?.abort();
    const { signal } = (current.current = new AbortController());
    setStatus(waiting);
    try {
      const result = await task(signal);
      if (!signal.aborted) setStatus(result);
    } catch (error) {
      if (!signal.aborted) setStatus(error instanceof Error ? error.message : String(error));
    }
  };

  const find = async (signal: AbortSignal) => {
    const url = await findServer(appFetch, address, signal);
    if (url) setAddress(url);
    return url;
  };
  const notFound = `Nothing answered at ${address}. Check that this phone is on your home Wi-Fi. Then, in Home Assistant, open Settings, System, Network, and enter the address shown there, such as http://192.168.1.20:8123.`;

  const signIn = () =>
    void run('Looking for Home Assistant', async (signal) => {
      const url = await find(signal);
      if (!url) return notFound;
      setStatus('Waiting for the sign-in in the browser');
      if (!(await signInToHomeAssistant(url, signal))) {
        return 'Sign-in was not completed. If the browser could not open the page, enter the IP address instead of the name.';
      }
      changeHome({ homeAssistant: true, homeAssistantUrl: url });
      setConnected(url);
      return 'Connected. Expose your devices to the assistant in Home Assistant: Settings, Voice assistants, Expose.';
    });

  const disconnect = () =>
    void run('Disconnecting', async (signal) => {
      const revoked = await homeAssistant.disconnect(signal);
      changeHome({ homeAssistant: false, homeAssistantUrl: null });
      setConnected(null);
      return revoked
        ? 'Disconnected.'
        : 'The sign-in was removed from this phone. Home Assistant could not be reached: remove it there under your profile, Security.';
    });

  return (
    <>
      <Text style={styles.text}>
        Home Assistant is free software that runs on a small computer at home which is always on. It
        connects smart devices of many brands, and the robot controls them through it.
      </Text>
      <Button label="How to install it" onPress={() => void Linking.openURL(INSTALL)} />
      <Field label="Address" value={address} onChangeText={setAddress} keyboardType="url" />
      <Text style={styles.detail}>
        It is not certain that your phone can find the name homeassistant.local. If it cannot, enter
        the IP address of the computer instead.
      </Text>
      <InsecureWarning url={address} />
      <Row>
        <Button
          label="Find it"
          onPress={() => void run('Looking for Home Assistant', async (signal) => ((await find(signal)) ? 'Found. Press Sign in.' : notFound))}
        />
        <Button label="Sign in" onPress={signIn} />
        {(connected || getSettings().brain.home.homeAssistantUrl) && <Button label="Disconnect" onPress={disconnect} />}
      </Row>
      {connected && <Text style={styles.detail}>Signed in to {connected}.</Text>}
      {status !== '' && <Text style={styles.text}>{status}</Text>}
    </>
  );
}
