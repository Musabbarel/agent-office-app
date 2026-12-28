// The light of the office by the computer's clock (docs/extras.md 5). Pure: local time in, numbers out.
// No location: only the month shifts sunrise and sunset.
import { hashText } from './scene/picture-store.ts';

export interface Lamp {
  color: string;
  intensity: number;
}
export interface Sky {
  sky: string;
  ground: string;
  intensity: number;
}

/** Everything the renderer needs. Colours are '#rrggbb'. */
export interface Light {
  /** `dir` points from the office toward the sun (or the moon); unit length. */
  sun: Lamp & { dir: [number, number, number] };
  fill: Lamp;
  hemi: Sky;
  /** `environmentIntensity` of the static and the live scene. */
  env: { static: number; live: number };
  liveKey: Lamp;
  liveRim: Lamp;
  liveHemi: Sky;
  /** Multipliers of the point lights that lighting.ts sets up (1 = today). */
  lamps: number;
  neon: number;
  screens: number;
  /** Multiplier of the lit windows, below the office and in the city (1 = today). */
  windows: number;
  exposure: number;
  /** Sky behind everything. */
  background: string;
  /** Multiplied over the colours of the landscape outside ('#ffffff' = today), times `cityGain`. */
  cityTint: string;
  /** The landscape is painted for dusk: by day its colours need lifting. */
  cityGain: number;
  /** 0 = the landscape as painted (dusk), 1 = its daytime colours. */
  day: number;
  /** Strength of the sun's shadows (1 = today). */
  shadow: number;
  /** Lifts the dark tones of the picture, so that dark floors read by day (0 = today). */
  lift: number;
}

/** Today's warm evening, exactly as lighting.ts, layered-renderer.ts and index.ts have it. */
export const EVENING: Light = {
  sun: { dir: unit(0.405, 0.588, -0.701), color: '#ffc08a', intensity: 9 },
  fill: { color: '#ffdcc4', intensity: 0.95 },
  hemi: { sky: '#c9b4cf', ground: '#8a6250', intensity: 0.85 },
  env: { static: 0.54, live: 0.45 },
  liveKey: { color: '#fff0e0', intensity: 1.9 },
  liveRim: { color: '#ffd9b8', intensity: 1.5 },
  liveHemi: { sky: '#e2dcec', ground: '#a08474', intensity: 1.1 },
  lamps: 1,
  neon: 1,
  screens: 1,
  windows: 1,
  exposure: 1.04,
  background: '#4a2f45',
  cityTint: '#ffffff',
  cityGain: 1,
  day: 0,
  shadow: 1,
  lift: 0,
};

const NIGHT: Light = {
  sun: { dir: unit(0.25, 0.75, -0.61), color: '#8ea6ea', intensity: 1.8 },
  fill: { color: '#ffc99a', intensity: 1.1 },
  hemi: { sky: '#8a7fa8', ground: '#80563c', intensity: 1.5 },
  env: { static: 0.45, live: 0.45 },
  liveKey: { color: '#ffe6cc', intensity: 1.9 },
  liveRim: { color: '#a8bcff', intensity: 1.7 },
  liveHemi: { sky: '#cfd2f0', ground: '#97725c', intensity: 1.1 },
  lamps: 1.7,
  neon: 1.5,
  screens: 1.5,
  windows: 1.5,
  exposure: 1.12,
  background: '#17152e',
  cityTint: '#59639c',
  cityGain: 1,
  day: 0,
  shadow: 1,
  lift: 0,
};

const DAWN: Light = {
  sun: { dir: unit(-0.75, 0.45, 0.45), color: '#ffa893', intensity: 4.5 },
  fill: { color: '#ead6e4', intensity: 0.85 },
  hemi: { sky: '#bdb2dc', ground: '#86685e', intensity: 0.9 },
  env: { static: 0.5, live: 0.45 },
  liveKey: { color: '#ffeae4', intensity: 1.9 },
  liveRim: { color: '#ffc4b8', intensity: 1.5 },
  liveHemi: { sky: '#dedcf2', ground: '#9c8078', intensity: 1.1 },
  lamps: 0.9,
  neon: 0.9,
  screens: 1,
  windows: 0.7,
  exposure: 1.04,
  background: '#8a6a86',
  cityTint: '#cdbbe0',
  cityGain: 1.4,
  day: 0.45,
  shadow: 0.7,
  lift: 0.1,
};

const MORNING: Light = {
  sun: { dir: unit(-0.62, 0.72, 0.3), color: '#f4f6ff', intensity: 3.8 },
  fill: { color: '#dce8ff', intensity: 1.7 },
  hemi: { sky: '#c2d8ff', ground: '#9c968e', intensity: 2.3 },
  env: { static: 0.85, live: 0.5 },
  liveKey: { color: '#f6f9ff', intensity: 1.8 },
  liveRim: { color: '#e4eeff', intensity: 1.1 },
  liveHemi: { sky: '#e0ebff', ground: '#9c948e', intensity: 1.15 },
  lamps: 0.15,
  neon: 0.4,
  screens: 0.6,
  windows: 0.1,
  exposure: 1.05,
  background: '#b4d0ee',
  cityTint: '#e6efff',
  cityGain: 1,
  day: 1,
  shadow: 0.45,
  lift: 0.3,
};

const DAY: Light = {
  sun: { dir: unit(-0.14, 0.91, -0.39), color: '#fff8ee', intensity: 4.4 },
  fill: { color: '#f6f6fa', intensity: 1.8 },
  hemi: { sky: '#dce8ff', ground: '#b0a294', intensity: 2.4 },
  env: { static: 0.9, live: 0.5 },
  liveKey: { color: '#ffffff', intensity: 1.8 },
  liveRim: { color: '#fff2e0', intensity: 1.1 },
  liveHemi: { sky: '#eaf0ff', ground: '#a39286', intensity: 1.2 },
  lamps: 0.1,
  neon: 0.4,
  screens: 0.6,
  windows: 0.08,
  exposure: 1.08,
  background: '#a8cbee',
  cityTint: '#ffffff',
  cityGain: 1,
  day: 1,
  shadow: 0.4,
  lift: 0.32,
};

const AFTERNOON: Light = {
  sun: { dir: unit(0.2, 0.75, -0.63), color: '#ffe2b4', intensity: 5.4 },
  fill: { color: '#ffeedc', intensity: 1.5 },
  hemi: { sky: '#d6d8f0', ground: '#a88e78', intensity: 1.9 },
  env: { static: 0.75, live: 0.48 },
  liveKey: { color: '#fff6ea', intensity: 1.85 },
  liveRim: { color: '#ffe4c4', intensity: 1.3 },
  liveHemi: { sky: '#e6e4f4', ground: '#a28a7a', intensity: 1.15 },
  lamps: 0.35,
  neon: 0.6,
  screens: 0.75,
  windows: 0.25,
  exposure: 1.06,
  background: '#a89cc0',
  cityTint: '#fff0dc',
  cityGain: 1,
  day: 0.8,
  shadow: 0.6,
  lift: 0.22,
};

const DUSK: Light = {
  sun: { dir: unit(0.6, 0.38, -0.7), color: '#ff865c', intensity: 6 },
  fill: { color: '#f0c4c8', intensity: 0.85 },
  hemi: { sky: '#a996c8', ground: '#805444', intensity: 0.8 },
  env: { static: 0.46, live: 0.44 },
  liveKey: { color: '#ffe8d8', intensity: 1.9 },
  liveRim: { color: '#ffb49c', intensity: 1.7 },
  liveHemi: { sky: '#d6cce8', ground: '#9c7868', intensity: 1.1 },
  lamps: 1.25,
  neon: 1.25,
  screens: 1.2,
  windows: 1.3,
  exposure: 1.06,
  background: '#33213e',
  cityTint: '#b098c0',
  cityGain: 1,
  day: 0,
  shadow: 1,
  lift: 0,
};

/** The sun stays off the north-west by day: opposite the camera it would glare off the floor. Keys on a clock whose sun rises at 6.5 and sets at 19.5. */
const KEYS: ReadonlyArray<readonly [number, Light]> = [
  [0, NIGHT],
  [5, NIGHT],
  [6.5, DAWN],
  [7.5, MORNING],
  [11.5, DAY],
  [14.5, DAY],
  [16.25, AFTERNOON],
  [17.5, EVENING],
  [19.25, EVENING],
  [20.5, DUSK],
  [22, NIGHT],
  [24, NIGHT],
];

export interface LocalTime {
  /** Local time as hours with a fraction, 0..24. */
  hour: number;
  /** 1..12. */
  month: number;
}

export const timeOf = (date: Date): LocalTime => ({
  hour: date.getHours() + date.getMinutes() / 60,
  month: date.getMonth() + 1,
});

/** Invented for a middle latitude of the north: June long days, December short ones. */
export function sunTimes(month: number): { rise: number; set: number } {
  const summer = Math.cos(((month - 6) * Math.PI) / 6);
  return { rise: 6.6 - 1.1 * summer, set: 18.75 + 1.75 * summer };
}

/** Stretches the day of the month onto the clock of KEYS. */
function keyHour({ hour, month }: LocalTime): number {
  const { rise, set } = sunTimes(month);
  const marks = [[0, 0], [rise, 6.5], [13, 13], [set, 19.5], [24, 24]] as const;
  const i = Math.max(1, marks.findIndex(([at]) => at >= hour));
  const [a, b] = [marks[i - 1]!, marks[i]!];
  return a[1] + ((hour - a[0]) / (b[0] - a[0])) * (b[1] - a[1]);
}

function unit(x: number, y: number, z: number): [number, number, number] {
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
}

const channels = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

export function mixColor(a: string, b: string, t: number): string {
  const other = channels(b);
  return `#${channels(a)
    .map((v, i) => Math.round(v + (other[i]! - v) * t).toString(16).padStart(2, '0'))
    .join('')}`;
}

const round = (v: number): number => Math.round(v * 1000) / 1000;

/** Blends two values of the same shape: numbers, colours, and objects or tuples of them. */
function mix<T>(a: T, b: T, t: number): T {
  if (typeof a === 'number') return round(a + ((b as number) - a) * t) as T;
  if (typeof a === 'string') return mixColor(a, b as string, t) as T;
  if (Array.isArray(a)) return a.map((v, i) => mix(v, (b as unknown[])[i], t)) as T;
  return Object.fromEntries(
    Object.entries(a as object).map(([k, v]) => [k, mix(v, (b as Record<string, unknown>)[k], t)]),
  ) as T;
}

/** The light at any moment, continuous over the day. */
export function lightAt(time: LocalTime): Light {
  const h = keyHour(time);
  const i = Math.max(1, KEYS.findIndex(([at]) => at >= h));
  const [from, a] = KEYS[i - 1]!;
  const [to, b] = KEYS[i]!;
  const t = (h - from) / (to - from);
  const light = mix(a, b, t * t * (3 - 2 * t));
  light.sun.dir = unit(...light.sun.dir);
  return light;
}

export interface LightStep {
  /** Same light, same key: redraw the picture only when it changes; put it into the picture's cache key. */
  key: string;
  /** Start of the step, hours. */
  hour: number;
  light: Light;
}

export const lightKey = (light: Light): string => hashText(JSON.stringify(light));

/**
 * Steps of 20 minutes. Noon and deep night are flat stretches of KEYS, so there the key stays the
 * same for hours and nothing is redrawn.
 */
export function stepOf(date: Date): LightStep {
  const { hour, month } = timeOf(date);
  const start = Math.floor(hour * 3 + 1e-6) / 3;
  const light = lightAt({ hour: start, month });
  return { key: lightKey(light), hour: start, light };
}
