import { ComponentRef, useRef, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { assistant, useAssistantView } from '../assistant/assistant';
import { CameraHost } from '../device/camera';
import { useSettings } from '../settings/store';
import { Button, Row, Screen, styles, useBack } from '../ui/components';

export function ChatScreen({ followUp, onExit }: { followUp: boolean; onExit: () => void }) {
  const view = useAssistantView();
  const { device } = useSettings();
  const [input, setInput] = useState('');
  const list = useRef<ComponentRef<typeof ScrollView>>(null);
  useBack(onExit);

  const send = () => {
    const text = input.trim();
    if (!text) return;
    setInput('');
    assistant.sendText(text);
  };

  return (
    <Screen>
      <View style={local.screen}>
        <Row>
          <Button label="Back" onPress={onExit} />
          <Button label="Stop" onPress={assistant.cancel} />
          <Button label="Forget conversation" onPress={assistant.forget} />
        </Row>
        <ScrollView
          ref={list}
          contentContainerStyle={local.messages}
          onContentSizeChange={() => list.current?.scrollToEnd()}>
          {view.messages.map((message) => (
            <Text
              key={message.id}
              selectable
              style={[styles.text, local.message, message.role === 'user' && local.user]}>
              {message.text}
            </Text>
          ))}
        </ScrollView>
        <Text style={styles.detail}>
          {view.state}, {view.expression}
          {view.action ? `, ${view.action}` : ''}
          {followUp ? ', listening without the wake word' : ''}
        </Text>
        {view.error && <Text style={styles.error}>{view.error}</Text>}
        <View style={local.compose}>
          <TextInput
            accessibilityLabel="Message"
            placeholder="Message"
            placeholderTextColor="#62626e"
            style={[styles.input, styles.grow, local.input]}
            value={input}
            onChangeText={setInput}
            multiline
            submitBehavior="newline"
          />
          <Button label="Send" onPress={send} />
        </View>
      </View>
      <CameraHost facing={device.camera} />
    </Screen>
  );
}

const local = StyleSheet.create({
  screen: { flex: 1, padding: 16, gap: 8 },
  compose: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  input: { lineHeight: 20, maxHeight: 144, textAlignVertical: 'top' },
  messages: { gap: 8, flexGrow: 1, justifyContent: 'flex-end' },
  message: {
    backgroundColor: '#22222c',
    borderRadius: 8,
    padding: 10,
    alignSelf: 'flex-start',
    maxWidth: '90%',
  },
  user: { backgroundColor: '#2f4a72', alignSelf: 'flex-end' },
});
