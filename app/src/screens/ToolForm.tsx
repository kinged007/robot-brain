import { useState } from 'react';
import { Text } from 'react-native';

import type { HttpTool } from '../brain/types';
import {
  BUILT_IN_TOOLS,
  formatHeaders,
  newId,
  parseHeaders,
  parseParameters,
  TOOL_NAME,
} from '../settings/model';
import { deleteHttpTool, getSettings, saveHttpTool } from '../settings/store';
import { isHttpUrl } from '../settings/url';
import { Button, Chips, Field, Row, styles } from '../ui/components';
import { InsecureWarning } from './ProviderForm';

export function ToolForm({ tool, onDone }: { tool?: HttpTool; onDone: () => void }) {
  const [id] = useState(() => tool?.id ?? newId('tool'));
  const [name, setName] = useState(tool?.name ?? '');
  const [description, setDescription] = useState(tool?.description ?? '');
  const [parameters, setParameters] = useState(() =>
    JSON.stringify(tool?.parameters ?? { type: 'object', properties: {} }, null, 2),
  );
  const [method, setMethod] = useState<HttpTool['method']>(tool?.method ?? 'GET');
  const [url, setUrl] = useState(tool?.url ?? '');
  const [headers, setHeaders] = useState(() => formatHeaders(tool?.headers ?? {}));
  const [status, setStatus] = useState('');

  const save = async () => {
    const parsedParameters = parseParameters(parameters);
    const parsedHeaders = parseHeaders(headers);
    const taken = [
      ...BUILT_IN_TOOLS,
      ...getSettings()
        .brain.httpTools.filter((other) => other.id !== id)
        .map((other) => other.name),
    ];
    if (!TOOL_NAME.test(name)) return setStatus('The name allows letters, digits, _ and - only');
    if (taken.includes(name)) return setStatus('Another tool already has this name');
    if (!parsedParameters) return setStatus('The parameters are not a JSON object');
    if (!isHttpUrl(url.trim())) return setStatus('Enter a URL that starts with http:// or https://');
    if (!parsedHeaders) return setStatus('Write each header as Name: value');
    try {
      await saveHttpTool({
        id,
        name,
        description,
        parameters: parsedParameters,
        method,
        url: url.trim(),
        headers: parsedHeaders,
      });
      onDone();
    } catch {
      setStatus('The headers could not be stored');
    }
  };

  return (
    <>
      <Field label="Name" value={name} onChangeText={setName} />
      <Field
        label="Description for the model"
        value={description}
        onChangeText={setDescription}
        autoCapitalize="sentences"
        multiline
      />
      <Field
        label="Parameters (JSON schema)"
        value={parameters}
        onChangeText={setParameters}
        multiline
      />
      <Chips
        options={[
          { value: 'GET', label: 'GET' },
          { value: 'POST', label: 'POST' },
        ]}
        value={method}
        onSelect={setMethod}
      />
      <Field label="URL" value={url} onChangeText={setUrl} keyboardType="url" />
      <InsecureWarning url={url.trim()} />
      <Field
        label="Headers, one Name: value per line (stored securely)"
        value={headers}
        onChangeText={setHeaders}
        multiline
      />
      {status !== '' && <Text style={styles.error}>{status}</Text>}
      <Row>
        <Button label="Save" onPress={() => void save()} />
        {tool && (
          <Button
            label="Delete"
            onPress={() => void deleteHttpTool(id).then(onDone, () => setStatus('Delete failed'))}
          />
        )}
      </Row>
    </>
  );
}
