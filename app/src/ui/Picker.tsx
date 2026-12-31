import { useEffect, useState } from 'react';
import { Text, TextInputProps, View } from 'react-native';

import type { Choice } from '../brain';
import { Button, Field, Row, styles } from './components';

const SHOWN = 30;

const choices = (items: (string | Choice)[]): Choice[] =>
  items.map((item) => (typeof item === 'string' ? { value: item, label: item } : item));

/** A text field that can also be filled from a list loaded on demand. */
export function Picker({
  label,
  value,
  onChange,
  load,
  named,
  ...props
}: Omit<TextInputProps, 'value' | 'onChange'> & {
  label: string;
  value: string;
  onChange: (value: string) => void;
  load: () => Promise<(string | Choice)[]>;
  /** The values are ids: they are shown by their labels and cannot be typed. */
  named?: boolean;
}) {
  const [items, setItems] = useState<Choice[] | null>(null);
  const [chosen, setChosen] = useState<Choice>();
  const [initial] = useState(() => ({ value, load }));
  const [filter, setFilter] = useState('');
  const [status, setStatus] = useState('');

  // Finds the label of a saved id.
  useEffect(() => {
    if (!named || !initial.value) return;
    initial.load().then(
      (loaded) => setChosen(choices(loaded).find((item) => item.value === initial.value)),
      (error) => setStatus(error instanceof Error ? error.message : String(error)),
    );
  }, [named, initial]);

  const open = async () => {
    setStatus('Loading');
    try {
      const loaded = choices(await load());
      setItems(loaded);
      setStatus(loaded.length ? '' : named ? 'The list is empty.' : 'The list is empty. Type the name.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    }
  };

  const matches = items?.filter((item) => item.label.toLowerCase().includes(filter.toLowerCase()));

  return (
    <View style={styles.field}>
      {named ? (
        <Text style={styles.text}>
          {label}: {chosen?.value === value ? chosen.label : value || 'not chosen'}
        </Text>
      ) : (
        <Field label={label} value={value} onChangeText={onChange} {...props} />
      )}
      <Row>
        <Button
          label={items ? 'Hide list' : 'Choose from list'}
          onPress={() => (items ? setItems(null) : void open())}
        />
      </Row>
      {status !== '' && <Text style={styles.detail}>{status}</Text>}
      {items && items.length > SHOWN && <Field label="Filter" value={filter} onChangeText={setFilter} />}
      {matches && (
        <Row>
          {matches.slice(0, named ? undefined : SHOWN).map((item) => (
            <Button
              key={item.value}
              label={item.label}
              active={item.value === value}
              onPress={() => {
                setChosen(item);
                onChange(item.value);
                setItems(null);
              }}
            />
          ))}
        </Row>
      )}
    </View>
  );
}
