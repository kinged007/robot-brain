import { useState } from 'react';
import { Text, TextInputProps, View } from 'react-native';

import { Button, Field, Row, styles } from './components';

const SHOWN = 30;

/** A text field that can also be filled from a list loaded on demand. */
export function Picker({
  label,
  value,
  onChange,
  load,
  ...props
}: Omit<TextInputProps, 'value' | 'onChange'> & {
  label: string;
  value: string;
  onChange: (value: string) => void;
  load: () => Promise<string[]>;
}) {
  const [items, setItems] = useState<string[] | null>(null);
  const [filter, setFilter] = useState('');
  const [status, setStatus] = useState('');

  const open = async () => {
    setStatus('Loading');
    try {
      const loaded = await load();
      setItems(loaded);
      setStatus(loaded.length ? '' : 'The list is empty. Type the name.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    }
  };

  const matches = items?.filter((item) => item.toLowerCase().includes(filter.toLowerCase()));

  return (
    <View style={styles.field}>
      <Field label={label} value={value} onChangeText={onChange} {...props} />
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
          {matches.slice(0, SHOWN).map((item) => (
            <Button
              key={item}
              label={item}
              active={item === value}
              onPress={() => {
                onChange(item);
                setItems(null);
              }}
            />
          ))}
        </Row>
      )}
    </View>
  );
}
