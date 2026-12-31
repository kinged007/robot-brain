import type { HomeConfig, Place } from './homeConfig';
import { fetchJson } from './web';

const SERVICE = 'The weather service';
const DAYS = 4;
/** These countries use Fahrenheit and miles per hour. */
const IMPERIAL = ['US', 'LR', 'MM', 'BS', 'KY', 'PW'];

/** WMO weather codes. */
const CONDITIONS: Record<number, string> = {
  0: 'clear sky', 1: 'mainly clear', 2: 'partly cloudy', 3: 'overcast',
  45: 'fog', 48: 'freezing fog',
  51: 'light drizzle', 53: 'drizzle', 55: 'heavy drizzle',
  56: 'light freezing drizzle', 57: 'freezing drizzle',
  61: 'light rain', 63: 'rain', 65: 'heavy rain',
  66: 'light freezing rain', 67: 'freezing rain',
  71: 'light snow', 73: 'snow', 75: 'heavy snow', 77: 'snow grains',
  80: 'light rain showers', 81: 'rain showers', 82: 'violent rain showers',
  85: 'snow showers', 86: 'heavy snow showers',
  95: 'thunderstorm', 96: 'thunderstorm with hail', 99: 'thunderstorm with heavy hail',
};

export type FoundPlace = Place & { region: string };

/** `query`: a name, optionally followed by a comma and a region or country. */
export async function searchPlaces(fetcher: typeof fetch, query: string, signal: AbortSignal): Promise<FoundPlace[]> {
  const [name, ...rest] = query.split(',').map((part) => part.trim());
  if (!name) return [];
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=10&language=en&format=json`;
  const json = await fetchJson(fetcher, SERVICE, url, signal);
  const found: FoundPlace[] = (json?.results ?? []).map((r: any) => ({
    name: String(r.name),
    latitude: Number(r.latitude),
    longitude: Number(r.longitude),
    country: String(r.country_code ?? ''),
    region: [r.admin1, r.country].filter(Boolean).join(', '),
  }));
  const wanted = rest.join(' ').toLowerCase();
  if (!wanted) return found;
  const matching = found.filter(
    (p) => p.region.toLowerCase().includes(wanted) || p.country.toLowerCase() === wanted,
  );
  return matching.length ? matching : found;
}

export async function weather(
  fetcher: typeof fetch,
  { place: home, units }: HomeConfig,
  wanted: string | undefined,
  signal: AbortSignal,
): Promise<string> {
  const place = wanted ? (await searchPlaces(fetcher, wanted, signal))[0] : home;
  if (!place) {
    if (wanted) return `No place called "${wanted.slice(0, 60)}" was found.`;
    return 'No home place is set. Ask which town, or tell the person to choose it in Settings under Tools.';
  }
  const imperial =
    units === 'imperial' || (units === 'auto' && IMPERIAL.includes((home ?? place).country));
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}` +
    '&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m' +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max' +
    `&timezone=auto&forecast_days=${DAYS}` +
    (imperial ? '&temperature_unit=fahrenheit&wind_speed_unit=mph' : '');
  const { current, daily } = (await fetchJson(fetcher, SERVICE, url, signal)) ?? {};
  if (!current || !daily?.time) throw new Error(`${SERVICE} sent no forecast.`);

  const degrees = (value: number) => `${Math.round(value)} °${imperial ? 'F' : 'C'}`;
  const condition = (code: number) => CONDITIONS[code] ?? 'unknown conditions';
  const days = daily.time.map((date: string, i: number) => {
    const day = i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : new Date(`${date}T12:00:00Z`).toUTCString().slice(0, 3);
    const rain = daily.precipitation_probability_max?.[i];
    return (
      `${day}: ${condition(daily.weather_code[i])}, ${degrees(daily.temperature_2m_min[i])} to ${degrees(daily.temperature_2m_max[i])}` +
      (rain == null ? '.' : `, rain chance ${rain}%.`)
    );
  });
  return [
    `Weather in ${place.name.slice(0, 60)}.`,
    `Now: ${condition(current.weather_code)}, ${degrees(current.temperature_2m)}, feels like ${degrees(current.apparent_temperature)}, wind ${Math.round(current.wind_speed_10m)} ${imperial ? 'mph' : 'km/h'}.`,
    ...days,
  ].join(' ');
}
