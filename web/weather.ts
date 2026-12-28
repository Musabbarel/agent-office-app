// Made-up local weather (docs/extras.md 5): from the date alone, so every office on this machine has
// the same at the same time. Pure.
import { type Light, type LightStep, lightKey, mixColor, stepOf } from './daylight.ts';

export type WeatherKind = 'clear' | 'cloudy' | 'rain' | 'snow' | 'fog';

/** Amounts 0..1. */
export interface Weather {
  kind: WeatherKind;
  cloud: number;
  rain: number;
  snow: number;
  fog: number;
}

const BLOCK_HOURS = 4;
/** A new block takes over from the one before within this many minutes. */
export const TRANSITION_MINUTES = 40;

/** 0..1, the same for the same text. */
function random(text: string): number {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** The weather a block of four hours settles on. */
function block(date: Date): Weather {
  const seed = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}-${Math.floor(date.getHours() / BLOCK_HOURS)}`;
  const winter = [11, 0, 1].includes(date.getMonth());
  const r = random(seed);
  const kind: WeatherKind =
    r < 0.52 ? 'clear' : r < 0.73 ? 'cloudy' : r < 0.92 ? (winter && r < 0.85 ? 'snow' : 'rain') : 'fog';
  const s = 0.75 + 0.25 * random(`${seed}+`);
  return {
    kind,
    cloud: { clear: 0, cloudy: 0.75, rain: 1, snow: 0.85, fog: 0.5 }[kind],
    rain: kind === 'rain' ? s : 0,
    snow: kind === 'snow' ? s : 0,
    fog: kind === 'fog' ? s : 0,
  };
}

export function weatherAt(date: Date): Weather {
  const now = block(date);
  const minutes = (date.getHours() % BLOCK_HOURS) * 60 + date.getMinutes() + date.getSeconds() / 60;
  if (minutes >= TRANSITION_MINUTES) return now;
  const before = block(new Date(date.getTime() - (minutes + 1) * 60_000));
  const t = minutes / TRANSITION_MINUTES;
  const e = t * t * (3 - 2 * t);
  const blend = (k: 'cloud' | 'rain' | 'snow' | 'fog'): number => before[k] + (now[k] - before[k]) * e;
  return { kind: e < 0.5 ? before.kind : now.kind, cloud: blend('cloud'), rain: blend('rain'), snow: blend('snow'), fog: blend('fog') };
}

/** What the weather does to the light of the hour; clear changes nothing. */
export function weatherLight(light: Light, { cloud, snow, fog }: Weather): Light {
  /** Toward the same brightness, a touch blue. */
  const grey = (color: string, t: number): string => {
    const v = [1, 3, 5].reduce((sum, i) => sum + parseInt(color.slice(i, i + 2), 16), 0) / 3;
    const hex = (factor: number): string => Math.round(Math.min(255, v * factor)).toString(16).padStart(2, '0');
    return mixColor(color, `#${hex(0.96)}${hex(0.99)}${hex(1.05)}`, t);
  };
  // Snow and fog brighten the sky, rain clouds darken it.
  const pale = mixColor(grey(light.background, 1), '#c8ced8', 0.5 * fog + 0.25 * snow);
  // By day a covered sky is visibly cooler and a little dimmer; dusk and night stay as they are.
  const overcast = cloud * light.day;
  const cool = (color: string): string => mixColor(color, '#aec2e4', 0.6 * overcast);
  return {
    ...light,
    exposure: light.exposure * (1 - 0.1 * overcast * (1 - snow)),
    sun: { ...light.sun, color: cool(grey(light.sun.color, 0.6 * cloud)), intensity: light.sun.intensity * (1 - 0.65 * cloud - 0.1 * fog) },
    fill: { color: cool(light.fill.color), intensity: light.fill.intensity * (1 + 0.15 * cloud) },
    // Softer, more even light keeps the room readable without the sun.
    hemi: {
      sky: cool(grey(light.hemi.sky, 0.6 * cloud)),
      ground: mixColor(light.hemi.ground, '#c9d2e2', 0.35 * snow),
      intensity: light.hemi.intensity * (1 + 0.45 * cloud),
    },
    lamps: light.lamps + 0.2 * cloud,
    background: mixColor(light.background, pale, 0.7 * cloud + 0.3 * fog),
    // The landscape is painted warm: under clouds it turns cool.
    cityTint: mixColor(mixColor(light.cityTint, mixColor('#9cc0ea', '#b4c6e2', light.day), 0.6 * cloud), '#ffffff', 0.3 * snow),
    cityGain: light.cityGain * (1 - 0.25 * cloud * (1 - light.day) + 0.35 * snow),
    // By day a covered sky casts almost no shadows.
    shadow: light.shadow * (1 - 0.7 * cloud * light.day),
  };
}

export interface OfficeStep extends LightStep {
  /** In quarters, as the light uses it. */
  weather: Weather;
}

/** Light and weather of the step a moment is in; a weather change passes in four steps. */
export function officeStep(date: Date, now: Weather = weatherAt(date)): OfficeStep {
  const q = (v: number): number => Math.round(v * 4) / 4;
  const weather = { kind: now.kind, cloud: q(now.cloud), rain: q(now.rain), snow: q(now.snow), fog: q(now.fog) };
  const step = stepOf(date);
  const light = weatherLight(step.light, weather);
  return { key: lightKey(light), hour: step.hour, light, weather };
}
