import type { QualityLevel, QualityMode, SceneEffects } from './types.ts';

export type SceneActivity = 'moving' | 'critters' | 'animating' | 'still';

/** Frames per second for what is going on; 0 means nothing is drawn. */
export function targetFps(activity: SceneActivity, level: QualityLevel): number {
  if (activity === 'still') return 0;
  // Only the cats or mascots move: they need no more than this.
  if (activity === 'critters') return level === 'low' ? 20 : 30;
  if (activity === 'animating') return 18;
  return level === 'low' ? 30 : 60;
}

export interface QualityConfig {
  level: QualityLevel;
  maxDpr: number;
  margin: number;
  staticShadowSize: number;
  /** Averaged passes of a static redraw (one per frame): soft shadow edges and antialiasing. */
  staticPasses: number;
  staticAoStrength: number;
  liveAgentShadows: boolean;
  particleCount: number;
  maxInteriorPointLights: number;
}

export const QUALITY_CONFIGS: Record<QualityLevel, QualityConfig> = {
  low: {
    level: 'low',
    maxDpr: 1.0,
    margin: 0.2,
    staticShadowSize: 1024,
    staticPasses: 4,
    staticAoStrength: 0,
    liveAgentShadows: false,
    particleCount: 0,
    maxInteriorPointLights: 4,
  },
  medium: {
    level: 'medium',
    maxDpr: 1.35,
    margin: 0.25,
    staticShadowSize: 2048,
    staticPasses: 10,
    staticAoStrength: 0.75,
    liveAgentShadows: false,
    particleCount: 44,
    maxInteriorPointLights: 8,
  },
  high: {
    level: 'high',
    maxDpr: 2.0,
    margin: 0.3,
    staticShadowSize: 3072,
    staticPasses: 20,
    staticAoStrength: 0.85,
    liveAgentShadows: true,
    particleCount: 96,
    maxInteriorPointLights: 14,
  },
};

/** An explicit choice wins over the quality level, also after auto changed the level. */
export function resolveEffects(level: QualityLevel, chosen: SceneEffects): Required<SceneEffects> {
  const cfg = QUALITY_CONFIGS[level];
  return {
    glow: chosen.glow ?? 'simple',
    agentShadows: chosen.agentShadows ?? cfg.liveAgentShadows,
    particles: chosen.particles ?? cfg.particleCount > 0,
  };
}

export function isSoftwareRenderer(rendererName: string): boolean {
  return /swiftshader|llvmpipe|softpipe|software|microsoft basic render/i.test(rendererName);
}

/**
 * Selects quality automatically from measured active frame times with hysteresis
 * so quality does not oscillate across tier boundaries.
 */
export class AutoQualityController {
  mode: QualityMode;
  level: QualityLevel;
  private software = false;
  private samples: number[] = [];
  private slowWindows = 0;
  private fastWindows = 0;
  private cooldownWindows = 0;
  private promotedOnce = false;
  private retries = 0;

  constructor(initialMode: QualityMode = 'auto', rendererName = '') {
    this.mode = initialMode;
    this.software = isSoftwareRenderer(rendererName);
    this.level = initialMode === 'auto' ? (this.software ? 'low' : 'medium') : initialMode;
  }

  setRendererName(rendererName: string): boolean {
    const sw = isSoftwareRenderer(rendererName);
    this.software = sw;
    if (this.mode === 'auto' && sw && this.level !== 'low') {
      this.level = 'low';
      return true;
    }
    return false;
  }

  setMode(mode: QualityMode): boolean {
    const prev = this.level;
    this.mode = mode;
    this.samples.length = 0;
    this.slowWindows = 0;
    this.fastWindows = 0;
    this.cooldownWindows = 0;
    if (mode !== 'auto') {
      this.level = mode;
    } else if (this.software) {
      this.level = 'low';
    }
    return this.level !== prev;
  }

  /** Feed an active frame duration in ms; returns true if the quality level changed. */
  recordFrame(frameMs: number): boolean {
    if (this.mode !== 'auto' || !(frameMs > 0) || frameMs > 250) return false;
    this.samples.push(frameMs);
    if (this.samples.length < 40) return false;

    const sorted = [...this.samples].sort((a, b) => a - b);
    this.samples.length = 0;
    const median = sorted[Math.floor(sorted.length * 0.5)] ?? frameMs;

    if (this.cooldownWindows > 0) {
      this.cooldownWindows--;
      return false;
    }

    // Low runs at 30 fps: holding that for a while earns another try, a few times at most, so one busy
    // moment of the computer does not leave the office at low for the rest of the day.
    if (this.level === 'low' && !this.software && median < 36 && this.retries < 3) {
      if (++this.fastWindows >= 8 * (this.retries + 1)) {
        this.fastWindows = 0;
        this.retries++;
        this.level = 'medium';
        this.cooldownWindows = 3;
        return true;
      }
      return false;
    }

    // Step down if sustained frame time drops below ~43 FPS (> 23 ms).
    if (median > 23) {
      this.slowWindows++;
      this.fastWindows = 0;
      if (this.slowWindows >= 2) {
        this.slowWindows = 0;
        if (this.level === 'high') {
          this.level = 'medium';
          this.cooldownWindows = 3;
          return true;
        }
        if (this.level === 'medium') {
          this.level = 'low';
          this.cooldownWindows = 3;
          return true;
        }
      }
      return false;
    }

    this.slowWindows = 0;
    // Step up cautiously once on fast hardware (< 9.5 ms sustained, non-software).
    if (!this.software && !this.promotedOnce && this.level === 'medium' && median < 9.5) {
      this.fastWindows++;
      if (this.fastWindows >= 3) {
        this.fastWindows = 0;
        this.promotedOnce = true;
        this.level = 'high';
        this.cooldownWindows = 4;
        return true;
      }
    } else {
      this.fastWindows = 0;
    }
    return false;
  }
}
