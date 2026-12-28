/** Overheating (docs/extras.md 2): all thresholds live here. */
export const HEAT = {
  warmAfterMs: 10 * 60_000,
  flameAfterMs: 30 * 60_000,
  bigFlameAfterMs: 60 * 60_000,
} as const;

export interface Heat {
  /** How red the body is, 0 to 1. */
  red: number;
  /** 0 none, 1 small flame, 2 big flame with smoke. */
  flame: 0 | 1 | 2;
}

export function heat(busySince: string | null | undefined, now: number = Date.now()): Heat {
  const busy = busySince ? now - Date.parse(busySince) : 0;
  // Fully red when the flame starts; the first step is large enough to be seen on an orange body.
  const red = 0.2 + 0.8 * (busy - HEAT.warmAfterMs) / (HEAT.flameAfterMs - HEAT.warmAfterMs);
  return {
    red: busy > HEAT.warmAfterMs ? Math.min(1, red) : 0,
    flame: busy >= HEAT.bigFlameAfterMs ? 2 : busy >= HEAT.flameAfterMs ? 1 : 0,
  };
}
