import {
  OfficeScene,
  type QualityMode,
  type SceneAgentInput,
  type SceneEffects,
  type SceneStats,
} from './scene/index.ts';
import {
  buildBrickLoftPreset,
  evaluateWalkerLoop,
  type BrickLoftPreset,
} from './scene/loft-layout.ts';

const SHOWCASE_CLIPS = [
  'assign_talk',
  'think',
  'wait_user',
  'report_talk',
  'drink_tea',
  'done_jump',
  'error_slump',
  'wave_bye',
] as const;

const stage = document.getElementById('stage')!;
const labelsRoot = document.getElementById('labels')!;

type EffectName = 'glow' | 'agentShadows' | 'particles';
const EFFECTS_KEY = 'lab-effects';

function loadEffects(): SceneEffects {
  try {
    return JSON.parse(localStorage.getItem(EFFECTS_KEY) ?? '{}') as SceneEffects;
  } catch {
    return {};
  }
}

// Test hooks: ?time=13:30&weather=rain looks at any moment. The app itself has no such switch.
const query = new URLSearchParams(location.search);
const time = query.get('time')?.split(':').map(Number);
const forced = query.get('weather');
const amounts = { clear: 0, cloudy: 0.75, rain: 1, snow: 0.85, fog: 0.5 } as const;

const scene = new OfficeScene(stage, {
  ...(time && { now: () => new Date(new Date().setHours(time[0]!, time[1] ?? 0, 0, 0)) }),
  ...(forced && forced in amounts && {
    weather: {
      kind: forced as keyof typeof amounts, cloud: amounts[forced as keyof typeof amounts],
      rain: Number(forced === 'rain'), snow: Number(forced === 'snow'), fog: Number(forced === 'fog'),
    },
  }),
  quality: 'auto',
  effects: loadEffects(),
});


let preset: BrickLoftPreset | null = null;
let use30Agents = false;
let paused = false;
let showLabels = true;
let heatOverride: number | null = null;
let showcaseIdx = 0;
let walkElapsed = 0;
let lastFrameAt = performance.now();
let customAgentsOverride: SceneAgentInput[] | null = null;

const tagElements = new Map<string, HTMLElement>();

function formatAgentTitle(id: string): string {
  if (id === 'opus-lead-desk') return 'Opus · Lead';
  if (id === 'opus-presenter') return 'Opus · Screen';
  if (id === 'walker-glass-desks') return 'Neon · Walker';
  if (id === 'walker-lead-corridor') return 'Sonnet · Report';
  if (id === 'walker-lounge-loop') return 'Astra · Patrol';
  if (id.startsWith('gemini')) return 'Gemini';
  if (id.startsWith('codex') || id.startsWith('gpt')) return 'Codex';
  if (id.startsWith('sonnet')) return 'Sonnet';
  return id;
}

function buildActiveAgents(walkTimeSec: number): SceneAgentInput[] {
  if (customAgentsOverride) return customAgentsOverride;
  if (!preset) return [];

  const list: SceneAgentInput[] = preset.baseAgents12.map((a) => {
    const next: SceneAgentInput = { ...a };
    if (a.id === 'opus-presenter') {
      next.clip = SHOWCASE_CLIPS[showcaseIdx % SHOWCASE_CLIPS.length]!;
      next.status =
        next.clip === 'wait_user'
          ? 'waiting'
          : next.clip === 'error_slump'
            ? 'error'
            : 'working';
    }
    if (heatOverride !== null) next.heat = heatOverride;
    return next;
  });

  for (const w of preset.walkers) {
    const p = evaluateWalkerLoop(w, walkTimeSec);
    list.push({
      id: w.id,
      provider: w.provider,
      x: p.x,
      y: 0,
      z: p.z,
      rotation: p.rotation,
      clip: paused ? 'think' : w.clip,
      status: 'working',
      heat: heatOverride ?? 0,
    });
  }

  if (use30Agents) {
    for (const extra of preset.extraAgents18) {
      list.push(heatOverride !== null ? { ...extra, heat: heatOverride } : extra);
    }
  }
  return list;
}

function updateLabels(agents: readonly SceneAgentInput[]): void {
  if (!showLabels) return;
  const activeIds = new Set<string>();
  const placed: Array<[number, number, number, number]> = [];

  for (const a of agents) {
    if (a.status === 'home') continue;
    const screen = scene.screenPosition(a.id);
    if (!screen) continue;
    activeIds.add(a.id);

    let el = tagElements.get(a.id);
    if (!el) {
      el = document.createElement('div');
      el.className = 'agent-tag';
      el.innerHTML = `<span class="agent-dot ${a.provider}"></span><span class="agent-name"></span><span class="agent-clip"></span>`;
      labelsRoot.appendChild(el);
      tagElements.set(a.id, el);
    }
    const nameSpan = el.querySelector('.agent-name')!;
    const clipSpan = el.querySelector('.agent-clip')!;
    const nameText = formatAgentTitle(a.id);
    const clipText = `· ${a.clip ?? 'idle'}`;
    if (nameSpan.textContent !== nameText) nameSpan.textContent = nameText;
    if (clipSpan.textContent !== clipText) clipSpan.textContent = clipText;

    const w = el.offsetWidth || 105;
    const h = el.offsetHeight || 22;
    let tx = Math.round(screen.x - w * 0.5);
    let ty = Math.round(screen.y - h - 8);
    for (let step = 0; step < 3; step++) {
      const cy = ty - step * (h + 3);
      const overlaps = placed.some(
        ([pl, pt, pr, pb]) => !(tx + w <= pl || tx >= pr || cy + h <= pt || cy >= pb),
      );
      if (!overlaps) {
        ty = cy;
        break;
      }
    }
    placed.push([tx, ty, tx + w, ty + h]);
    el.style.transform = `translate(${tx}px, ${ty}px)`;
  }

  for (const [id, el] of tagElements) {
    if (!activeIds.has(id)) {
      el.remove();
      tagElements.delete(id);
    }
  }
}

function updateHud(stats: SceneStats): void {
  updateEffectButtons(stats);
  document.getElementById('st-fps')!.textContent = String(stats.fps);
  document.getElementById('st-tier')!.textContent =
    stats.qualityMode === 'auto' ? `auto:${stats.quality}` : stats.quality;
  document.getElementById('st-static')!.textContent = String(stats.staticRedraws);
  document.getElementById('st-static-ms')!.textContent = String(stats.staticBuildMs);
  document.getElementById('st-cpu')!.textContent = stats.cpuMs.toFixed(2);
  document.getElementById('st-gpu')!.textContent =
    stats.gpuMs === null ? 'n/a' : `${stats.gpuMs.toFixed(2)} ms`;
  document.getElementById('st-draws')!.textContent = String(stats.drawCalls);
  document.getElementById('st-sdraws')!.textContent = String(stats.staticDrawCalls);
  document.getElementById('st-tris')!.textContent = stats.triangles.toLocaleString();
  document.getElementById('st-stris')!.textContent = stats.staticTriangles.toLocaleString();
  document.getElementById('st-renderer')!.textContent = stats.renderer || 'WebGL2';
}

// UI wiring
for (const btn of document.querySelectorAll<HTMLButtonElement>('#quality-row button')) {
  btn.addEventListener('click', () => {
    const q = (btn.dataset['q'] ?? 'auto') as QualityMode;
    scene.setQuality(q);
    for (const b of document.querySelectorAll('#quality-row button')) {
      b.classList.toggle('active', b === btn);
    }
  });
}

let effects = loadEffects();

function setEffects(next: SceneEffects): void {
  effects = next;
  scene.setEffects(next);
  try {
    localStorage.setItem(EFFECTS_KEY, JSON.stringify(next));
  } catch {
    // Not remembered in a private window.
  }
}

/** Each button steps through "follow the quality level" and the explicit choices. */
const EFFECT_CHOICES = {
  glow: ['simple', 'full', 'off'],
  agentShadows: [undefined, true, false],
  particles: [undefined, true, false],
} as const;

for (const btn of document.querySelectorAll<HTMLButtonElement>('#effects-row button')) {
  btn.addEventListener('click', () => {
    const name = btn.dataset['effect'] as EffectName;
    const choices: readonly unknown[] = EFFECT_CHOICES[name];
    const at = Math.max(0, choices.indexOf(effects[name]));
    setEffects({ ...effects, [name]: choices[(at + 1) % choices.length] });
  });
}

function updateEffectButtons(stats: SceneStats): void {
  for (const btn of document.querySelectorAll<HTMLButtonElement>('#effects-row button')) {
    const name = btn.dataset['effect'] as EffectName;
    const now = stats.effects[name];
    const value = typeof now === 'boolean' ? (now ? 'on' : 'off') : now;
    btn.textContent = `${name}: ${value}${effects[name] === undefined ? ' (auto)' : ''}`;
    btn.classList.toggle('active', value !== 'off');
  }
}

const btn12 = document.getElementById('btn-12')!;
const btn30 = document.getElementById('btn-30')!;
btn12.addEventListener('click', () => {
  use30Agents = false;
  customAgentsOverride = null;
  btn12.classList.add('active');
  btn30.classList.remove('active');
});
btn30.addEventListener('click', () => {
  use30Agents = true;
  customAgentsOverride = null;
  btn30.classList.add('active');
  btn12.classList.remove('active');
});

const btnPause = document.getElementById('btn-pause')!;
btnPause.addEventListener('click', () => {
  paused = !paused;
  btnPause.classList.toggle('active', paused);
  btnPause.textContent = paused ? 'Resume Walk' : 'Pause Walk';
});

const btnLabels = document.getElementById('btn-labels')!;
btnLabels.addEventListener('click', () => {
  showLabels = !showLabels;
  document.body.classList.toggle('no-labels', !showLabels);
  btnLabels.classList.toggle('active', showLabels);
});

document.getElementById('btn-fit')!.addEventListener('click', () => {
  scene.fitView(true);
});

document.getElementById('btn-clip')!.addEventListener('click', () => {
  showcaseIdx = (showcaseIdx + 1) % SHOWCASE_CLIPS.length;
});

const heatSlider = document.getElementById('heat-slider') as HTMLInputElement;
const heatVal = document.getElementById('heat-val')!;
heatSlider.addEventListener('input', () => {
  const v = Number(heatSlider.value);
  heatOverride = v === 0 ? null : v;
  heatVal.textContent = heatOverride === null ? 'default' : v.toFixed(2);
});

async function boot(): Promise<void> {
  await scene.ready();
  preset = await buildBrickLoftPreset(scene.assets);
  await scene.setOffice(preset.office, true);
  scene.setAgents(buildActiveAgents(0));

  let hudTimer = 0;
  const step = (now: number): void => {
    const dt = Math.min(0.1, (now - lastFrameAt) / 1000);
    lastFrameAt = now;
    if (!paused) walkElapsed += dt;

    const currentAgents = buildActiveAgents(walkElapsed);
    scene.setAgents(currentAgents);
    updateLabels(currentAgents);

    if (now - hudTimer > 220) {
      hudTimer = now;
      updateHud(scene.getStats());
    }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

export interface LabTestApi {
  ready: Promise<void>;
  scene: OfficeScene;
  getStats: () => SceneStats;
  setAgentCount: (n: 12 | 30) => void;
  setQuality: (q: QualityMode) => void;
  setEffects: (e: SceneEffects) => void;
  setPaused: (p: boolean) => void;
  setWalkTime: (sec: number) => void;
  setCleanShot: (clean: boolean, labels?: boolean) => void;
  setCustomAgents: (agents: SceneAgentInput[] | null) => void;
  panBy: (dx: number, dy: number) => void;
  zoomAt: (factor: number, px: number, py: number) => void;
  focusAt: (x: number, z: number, zoom?: number) => void;
  fitView: () => void;
}

const readyPromise = boot();

(window as unknown as { __lab?: LabTestApi }).__lab = {
  ready: readyPromise,
  scene,
  getStats: () => scene.getStats(),
  setAgentCount: (n) => {
    use30Agents = n === 30;
    customAgentsOverride = null;
    btn12.classList.toggle('active', !use30Agents);
    btn30.classList.toggle('active', use30Agents);
  },
  setQuality: (q) => scene.setQuality(q),
  setEffects,
  setPaused: (p) => {
    paused = p;
  },
  setWalkTime: (sec) => {
    walkElapsed = sec;
  },
  setCleanShot: (clean, labels = true) => {
    document.body.classList.toggle('clean-shot', clean);
    showLabels = labels;
    document.body.classList.toggle('no-labels', !labels);
  },
  setCustomAgents: (agents) => {
    customAgentsOverride = agents;
  },
  panBy: (dx, dy) => scene.layered.viewport.panPixels(dx, dy),
  zoomAt: (factor, px, py) => scene.layered.viewport.zoomAt(factor, px, py, performance.now()),
  focusAt: (x, z, zoom) => {
    scene.layered.viewport.focus(x, z, zoom);
  },
  fitView: () => scene.fitView(true),
};
