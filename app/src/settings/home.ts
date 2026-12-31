import { DEFAULT_HOME, HOME_TOOLS, HomeConfig, Place, UNITS } from '../brain/homeConfig';
import { isHttpUrl } from './url';

function parsePlace(value: unknown): Place | null {
  const { name, latitude, longitude, country } = (value ?? {}) as Partial<Place>;
  if (typeof name !== 'string' || !name || !Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  return { name, latitude: latitude!, longitude: longitude!, country: typeof country === 'string' ? country : '' };
}

/** A missing part, as in settings from before these tools, has its default. */
export function parseHome(value: unknown): HomeConfig {
  const raw = (value ?? {}) as Record<string, unknown>;
  const home = { ...DEFAULT_HOME };
  for (const tool of HOME_TOOLS) {
    const on = raw[tool];
    if (typeof on === 'boolean') home[tool] = on;
  }
  home.place = parsePlace(raw.place);
  home.units = UNITS.find((u) => u === raw.units) ?? DEFAULT_HOME.units;
  const url = raw.homeAssistantUrl;
  home.homeAssistantUrl = typeof url === 'string' && isHttpUrl(url) ? url : null;
  home.homeAssistant = raw.homeAssistant === true && home.homeAssistantUrl !== null;
  return home;
}
