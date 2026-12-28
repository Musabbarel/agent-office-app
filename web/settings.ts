// The owner's graphics settings: what is left out follows the quality level.
import type { QualityMode, SceneEffects } from './scene/types.ts';

export interface Settings extends SceneEffects {
  quality?: QualityMode;
  /** Cats and mascots; on unless turned off. */
  critters?: boolean;
}

const KEY = 'agent-office.settings';
const QUALITY = ['auto', 'low', 'medium', 'high'];
const GLOW = ['off', 'simple', 'full'];

/** Keeps the valid values of a stored text and drops everything else. */
export function parseSettings(text: string | null): Settings {
  let stored: Record<string, unknown>;
  try {
    stored = Object(JSON.parse(text ?? '{}'));
  } catch {
    return {};
  }
  const { quality, glow, agentShadows, particles, critters } = stored;
  return {
    ...(QUALITY.includes(quality as string) && { quality: quality as QualityMode }),
    ...(GLOW.includes(glow as string) && { glow: glow as SceneEffects['glow'] }),
    ...(typeof agentShadows === 'boolean' && { agentShadows }),
    ...(typeof particles === 'boolean' && { particles }),
    ...(typeof critters === 'boolean' && { critters }),
  };
}

export function loadSettings(): Settings {
  try {
    return parseSettings(localStorage.getItem(KEY));
  } catch {
    return {};
  }
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Private window: not remembered.
  }
}
