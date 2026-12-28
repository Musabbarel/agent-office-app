// The owner's graphics settings: what is left out follows the quality level.
import type { QualityMode, SceneEffects } from './scene/types.ts';

export interface Settings extends SceneEffects {
  quality?: QualityMode;
  /** Cats and mascots; on unless turned off. */
  critters?: boolean;
  /** Little jokes and visitors in the office; on unless turned off. */
  surprises?: boolean;
  /** 'system' (default) follows the system's wish for reduced motion. */
  animations?: 'system' | 'always';
  /** Desktop notification and chime when an agent needs the user; both off unless turned on. */
  notify?: boolean;
  sound?: boolean;
}

export const SETTINGS_KEY = 'agent-office.settings';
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
  const { quality, glow, agentShadows, particles, critters, surprises, animations, notify, sound } = stored;
  return {
    ...(QUALITY.includes(quality as string) && { quality: quality as QualityMode }),
    ...(GLOW.includes(glow as string) && { glow: glow as SceneEffects['glow'] }),
    ...(typeof agentShadows === 'boolean' && { agentShadows }),
    ...(typeof particles === 'boolean' && { particles }),
    ...(typeof critters === 'boolean' && { critters }),
    ...(typeof surprises === 'boolean' && { surprises }),
    ...((animations === 'system' || animations === 'always') && { animations }),
    ...(typeof notify === 'boolean' && { notify }),
    ...(typeof sound === 'boolean' && { sound }),
  };
}

export function loadSettings(): Settings {
  try {
    return parseSettings(localStorage.getItem(SETTINGS_KEY));
  } catch {
    return {};
  }
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Private window: not remembered.
  }
}
