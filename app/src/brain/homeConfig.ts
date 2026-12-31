/** The ready-made tools for the home, and what they need to know. */

export const HOME_TOOLS = ['weather', 'timers', 'lookUp', 'dice'] as const;
export type HomeTool = (typeof HOME_TOOLS)[number];

export const UNITS = ['auto', 'metric', 'imperial'] as const;

/** `country` is the two letter code. */
export type Place = { name: string; latitude: number; longitude: number; country: string };

export type HomeConfig = Record<HomeTool, boolean> & {
  place: Place | null;
  units: (typeof UNITS)[number];
  /** Used only while `homeAssistantUrl` is set. The sign-in is in secure storage. */
  homeAssistant: boolean;
  homeAssistantUrl: string | null;
};

export const DEFAULT_HOME: HomeConfig = {
  weather: true,
  timers: true,
  lookUp: true,
  dice: true,
  place: null,
  units: 'auto',
  homeAssistant: false,
  homeAssistantUrl: null,
};
