import { useEffect, useState } from 'react';
import { Linking, Text } from 'react-native';

import { appFetch } from '../assistant/assistant';
import { HomeConfig, HomeTool, UNITS } from '../brain/homeConfig';
import { FoundPlace, searchPlaces } from '../brain/weather';
import { BUILT_IN_TOOLS } from '../settings/model';
import { getSettings, updateBrain, useSettings } from '../settings/store';
import { Button, Chips, Field, Row, styles, Toggle } from '../ui/components';

const HOME: Record<HomeTool, [label: string, sentence: string]> = {
  weather: ['Weather', 'Says the weather now and for the next days.'],
  timers: ['Timers and reminders', 'Rings and speaks at the time you ask, while the app is open.'],
  lookUp: ['Look things up', 'Reads a short summary from Wikipedia.'],
  dice: ['Dice and coin', 'Rolls dice, flips a coin or picks from your list.'],
};

const ABILITIES = {
  move: ['Drive', 'Moves forwards and backwards.'],
  turn: ['Turn', 'Turns on the spot.'],
  stop: ['Stop', 'Stops moving when you ask.'],
  look: ['Look', 'Takes a photo to see what is in front of it.'],
} as const;

const UNIT_LABELS = { auto: 'By country', metric: '°C, km/h', imperial: '°F, mph' };

function Link({ label, url }: { label: string; url: string }) {
  return (
    <Text accessibilityRole="link" style={[styles.detail, { textDecorationLine: 'underline' }]} onPress={() => void Linking.openURL(url)}>
      {label}
    </Text>
  );
}

export function changeHome(changes: Partial<HomeConfig>): void {
  updateBrain({ home: { ...getSettings().brain.home, ...changes } });
}

function HomePlace({ name }: { name?: string }) {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<FoundPlace[]>([]);
  const [status, setStatus] = useState('');

  useEffect(() => {
    if (query.trim().length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      searchPlaces(appFetch, query, controller.signal).then(
        (places) => {
          setFound(places.slice(0, 5));
          setStatus(places.length ? '' : 'No place was found.');
        },
        (error) => !controller.signal.aborted && setStatus(error.message),
      );
    }, 400);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  return (
    <>
      <Field label={`Home place: ${name ?? 'not chosen'}. Type a few letters and tap yours.`} value={query} onChangeText={setQuery} />
      {status !== '' && <Text style={styles.detail}>{status}</Text>}
      {query.trim().length >= 2 && (
        <Row>
          {found.map(({ region, ...place }) => (
            <Button
              key={`${place.latitude},${place.longitude}`}
              label={`${place.name}, ${region}`}
              onPress={() => {
                changeHome({ place });
                setQuery('');
                setFound([]);
              }}
            />
          ))}
        </Row>
      )}
    </>
  );
}

export function ToolSettings({
  onHttpTool,
  onHomeAssistant,
}: {
  onHttpTool: (id?: string) => void;
  onHomeAssistant: () => void;
}) {
  const { home, enabledTools, httpTools } = useSettings().brain;
  const [advanced, setAdvanced] = useState(false);

  return (
    <>
      <Text style={styles.heading}>Tools</Text>
      {(Object.keys(HOME) as HomeTool[]).map((tool) => (
        <Toggled key={tool} text={HOME[tool]} value={home[tool]} onChange={(on) => changeHome({ [tool]: on })}>
          {tool === 'weather' && home.weather && (
            <>
              <HomePlace name={home.place?.name} />
              <Chips
                options={UNITS.map((value) => ({ value, label: UNIT_LABELS[value] }))}
                value={home.units}
                onSelect={(units) => changeHome({ units })}
              />
              <Link label="Weather data by Open-Meteo.com" url="https://open-meteo.com/" />
              <Link label="Licence: CC BY 4.0" url="https://creativecommons.org/licenses/by/4.0/" />
              <Link label="Location data based on GeoNames" url="https://www.geonames.org/" />
            </>
          )}
        </Toggled>
      ))}

      <Toggled
        text={['Home Assistant', 'Controls the smart devices at home that you connected to Home Assistant.']}
        value={home.homeAssistant}
        onChange={(on) => (on && !home.homeAssistantUrl ? onHomeAssistant() : changeHome({ homeAssistant: on }))}>
        <Button label={home.homeAssistantUrl ? 'Connection' : 'Set up Home Assistant'} onPress={onHomeAssistant} />
      </Toggled>

      <Text style={styles.heading}>Its body</Text>
      {BUILT_IN_TOOLS.map((tool) => (
        <Toggled
          key={tool}
          text={ABILITIES[tool]}
          value={enabledTools.includes(tool)}
          onChange={(enabled) =>
            updateBrain({
              enabledTools: BUILT_IN_TOOLS.filter((other) =>
                other === tool ? enabled : enabledTools.includes(other),
              ),
            })
          }
        />
      ))}

      <Button label={advanced ? 'Hide advanced' : 'Advanced'} onPress={() => setAdvanced(!advanced)} />
      {advanced && (
        <>
          <Text style={styles.heading}>HTTP tools</Text>
          <Row>
            {httpTools.map((tool) => (
              <Button key={tool.id} label={tool.name} onPress={() => onHttpTool(tool.id)} />
            ))}
            <Button label="Add tool" onPress={() => onHttpTool()} />
          </Row>
        </>
      )}
    </>
  );
}

function Toggled({
  text: [label, sentence],
  value,
  onChange,
  children,
}: {
  text: readonly [string, string];
  value: boolean;
  onChange: (value: boolean) => void;
  children?: React.ReactNode;
}) {
  return (
    <>
      <Toggle label={label} value={value} onChange={onChange} />
      <Text style={styles.detail}>{sentence}</Text>
      {children}
    </>
  );
}
