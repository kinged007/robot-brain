import { ReactNode, useEffect } from 'react';
import {
  BackHandler,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TextInputProps,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export function useBack(onBack: () => void): void {
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => back.remove();
  }, [onBack]);
}

export function Screen({ children }: { children: ReactNode }) {
  const { top, bottom, left, right } = useSafeAreaInsets();
  return (
    <View
      style={[
        styles.screen,
        { paddingTop: top, paddingBottom: bottom, paddingLeft: left, paddingRight: right },
      ]}>
      <KeyboardAvoidingView style={styles.grow} behavior="padding">
        {children}
      </KeyboardAvoidingView>
    </View>
  );
}

export function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Screen>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>{title}</Text>
        {children}
      </ScrollView>
    </Screen>
  );
}

export function Button({
  label,
  onPress,
  active,
}: {
  label: string;
  onPress: () => void;
  active?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={({ pressed }) => [styles.button, active && styles.active, pressed && styles.pressed]}>
      <Text style={styles.text}>{label}</Text>
    </Pressable>
  );
}

export function Row({ children }: { children: ReactNode }) {
  return <View style={styles.row}>{children}</View>;
}

export function Chips<T extends string>({
  options,
  value,
  onSelect,
}: {
  options: { value: T; label: string }[];
  value: T | null | undefined;
  onSelect: (value: T) => void;
}) {
  return (
    <Row>
      {options.map((option) => (
        <Button
          key={option.value}
          label={option.label}
          active={option.value === value}
          onPress={() => onSelect(option.value)}
        />
      ))}
    </Row>
  );
}

export function Field({ label, style, multiline, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={styles.field}>
      <Text style={styles.detail}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        autoCapitalize="none"
        autoCorrect={false}
        placeholderTextColor="#62626e"
        multiline={multiline}
        style={[styles.input, multiline && styles.multiline, style]}
        {...props}
      />
    </View>
  );
}

export function Toggle({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <View style={styles.row}>
      <Text style={[styles.text, styles.grow]}>{label}</Text>
      <Switch accessibilityLabel={label} value={value} onValueChange={onChange} />
    </View>
  );
}

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#14141a' },
  content: { padding: 16, paddingBottom: 32, gap: 12 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  grow: { flex: 1 },
  field: { gap: 4 },
  input: {
    backgroundColor: '#22222c',
    borderRadius: 8,
    padding: 12,
    color: '#f2f2f5',
  },
  multiline: { minHeight: 96, textAlignVertical: 'top' },
  button: { backgroundColor: '#2c2c38', borderRadius: 8, paddingVertical: 12, paddingHorizontal: 16 },
  active: { backgroundColor: '#3a7bd5' },
  pressed: { opacity: 0.6 },
  title: { color: '#f2f2f5', fontSize: 24 },
  heading: { color: '#f2f2f5', fontSize: 18, marginTop: 12 },
  text: { color: '#f2f2f5' },
  detail: { color: '#a0a0ac' },
  error: { color: '#ff7a5c' },
});
