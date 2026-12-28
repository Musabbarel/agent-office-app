import type { VisitorPose } from '../chatgpt3.ts';
import { disposeSurpriseMeshes, SurpriseLayer } from './surprises.ts';
import { Matrix4, Vector3, type Texture } from 'three';
import { onMotionChange, reducedMotion } from '../motion.ts';
import type { Critter } from '../critters.ts';
import { CritterLayer } from './critters.ts';
import { type Burning, FlameLayer } from './flames.ts';
import { AgentLayer, CLIP_FALLBACKS, SEAT_HEIGHT, WALK_SPEED, resolveClipName } from './agents.ts';
import {
  AssetLibrary,
  composePlacementMatrix,
  inferFallbackSpec,
  normalizeGeometryForMerge,
  rawNodeName,
  type LoadedModel,
} from './assets.ts';
import { IsoViewportCamera, LayeredRenderer, type ViewInsets } from './layered-renderer.ts';
import { OfficeLighting, createEveningEnvironment } from './lighting.ts';
import { AutoQualityController, QUALITY_CONFIGS, isSoftwareRenderer, resolveEffects, targetFps, type QualityConfig, type SceneActivity } from './quality.ts';
import { loadPicture, pictureKey, savePicture } from './picture-store.ts';
import type { Material, Mesh, Object3D } from 'three';
import { officeStep, type OfficeStep, type Weather } from '../weather.ts';
import { applyLight, tintOutside } from './apply-light.ts';
import { ClockHands } from './clock-hands.ts';
import { WeatherLayer } from './weather-layer.ts';
import { type LogbookProp, type ScreenProp, ThingLayer, type TrophyModel } from './things.ts';
import { BOOK_HEIGHT, PropLayer, type BookProp, type RackProp } from './props.ts';
import { SunbeamParticles, buildSurroundings, type SurroundingsHandle } from './surroundings.ts';
import type {
  AgentProvider,
  AgentVisualStatus,
  AssetManifest,
  ColorSlots,
  GlowMode,
  SceneEffects,
  ManifestClip,
  ManifestModel,
  OfficeBatch,
  OfficeBounds,
  OfficeSceneData,
  OfficeSceneOptions,
  PlacedModel,
  QualityLevel,
  QualityMode,
  SceneAgentInput,
  SceneStats,
} from './types.ts';

export type { BookProp, LogbookProp, RackProp, ScreenProp, TrophyModel };
export {
  AgentLayer,
  AssetLibrary,
  AutoQualityController,
  CLIP_FALLBACKS,
  IsoViewportCamera,
  LayeredRenderer,
  QUALITY_CONFIGS,
  SEAT_HEIGHT,
  WALK_SPEED,
  composePlacementMatrix,
  inferFallbackSpec,
  isSoftwareRenderer,
  normalizeGeometryForMerge,
  rawNodeName,
  resolveClipName,
  resolveEffects,
  targetFps,
};
export type {
  ViewInsets,
  AgentProvider,
  AgentVisualStatus,
  AssetManifest,
  ColorSlots,
  GlowMode,
  LoadedModel,
  ManifestClip,
  ManifestModel,
  OfficeBatch,
  OfficeBounds,
  OfficeSceneData,
  OfficeSceneOptions,
  PlacedModel,
  QualityConfig,
  QualityLevel,
  QualityMode,
  SceneAgentInput,
  SceneEffects,
  SceneStats,
};

/** The materials `tintOutside` cloned belong to no batch. */
function disposeTints(group: Object3D | undefined): void {
  group?.traverse((o) => {
    const material = (o as Mesh).material as Material | undefined;
    if (material?.userData['base']) material.dispose();
  });
}

const AUTO_LEVEL_KEY = 'office-auto-quality';

/** The level auto settled on; starting there saves a redraw and finds the stored picture. */
function recallAutoLevel(): QualityLevel | undefined {
  try {
    const level = localStorage.getItem(AUTO_LEVEL_KEY);
    return level !== null && level in QUALITY_CONFIGS ? (level as QualityLevel) : undefined;
  } catch {
    return undefined;
  }
}

function rememberAutoLevel(level: QualityLevel): void {
  try {
    localStorage.setItem(AUTO_LEVEL_KEY, level);
  } catch {
    // Only a head start for the next visit.
  }
}

export class OfficeScene {
  private readonly critters = new CritterLayer();
  private readonly flames = new FlameLayer();
  private readonly surprises = new SurpriseLayer();
  private crittersReady: Promise<void> | undefined;
  /** Critters or flames changed: a frame is due, at the rate of the seated agents. */
  private extrasDirty = false;
  readonly assets: AssetLibrary;
  readonly layered: LayeredRenderer;
  readonly lighting: OfficeLighting;
  readonly agents: AgentLayer;
  readonly qualityCtrl: AutoQualityController;

  private readonly particles = new SunbeamParticles(120);
  private readonly weather = new WeatherLayer();
  private readonly clocks = new ClockHands();
  private readonly now: () => Date;
  private readonly forcedWeather: Weather | undefined;
  /** Light and weather of the time of day the picture is made for. */
  private step: OfficeStep;
  private currentScenery: OfficeBatch | null = null;
  private dayTimer: ReturnType<typeof setInterval> | undefined;
  private readonly props = new PropLayer();
  private readonly things = new ThingLayer();
  private readonly trophyModels = new Map<TrophyModel, LoadedModel>();
  private racks: readonly RackProp[] = [];
  private books: readonly BookProp[] = [];
  private stopMotion: (() => void) | undefined;
  private envTexture: Texture | null = null;
  private currentBatch: OfficeBatch | null = null;
  private currentSurroundings: SurroundingsHandle | null = null;
  private currentData: OfficeSceneData | null = null;
  private readonly uncappedFps: boolean;

  private rafId = 0;
  private disposed = false;
  private lastTickMs = 0;
  private lastRenderMs = 0;
  private fpsWindowStart = 0;
  private fpsFrames = 0;
  private currentFps = 60;
  private agentsDirty = false;
  private animationDebt = 0;
  private officeToken = 0;
  private chosenEffects: SceneEffects;
  private effects: Required<SceneEffects>;
  private restored = false;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly storePictures: boolean;
  private readonly tmpHead = new Vector3();
  private resizeObserver: ResizeObserver | null = null;

  constructor(container: HTMLElement, options: OfficeSceneOptions = {}) {
    this.uncappedFps = options.uncappedFps ?? false;
    this.storePictures = options.storePictures ?? true;
    this.chosenEffects = { ...options.effects };
    this.now = options.now ?? (() => new Date());
    this.forcedWeather = options.weather;
    this.step = officeStep(this.now(), this.forcedWeather);
    this.assets = new AssetLibrary(options.assetsBaseUrl ?? `${import.meta.env.BASE_URL}assets/models`);
    this.qualityCtrl = new AutoQualityController(options.quality ?? 'auto');
    if (this.qualityCtrl.mode === 'auto') {
      this.qualityCtrl.level = recallAutoLevel() ?? this.qualityCtrl.level;
    }

    this.layered = new LayeredRenderer(
      container,
      QUALITY_CONFIGS[this.qualityCtrl.level],
      {
        setSunPass: (index, total) => this.lighting.setSunPass(index, total),
        textures: () => this.assets.textures(),
      },
      () => this.rebuildEnvironment(),
    );

    if (this.qualityCtrl.setRendererName(this.layered.metrics.rendererName)) {
      this.layered.setQuality(QUALITY_CONFIGS[this.qualityCtrl.level]);
    }

    this.lighting = new OfficeLighting();
    this.agents = new AgentLayer();

    this.layered.staticScene.add(this.lighting.staticGroup);
    this.layered.liveScene.add(this.lighting.liveGroup, this.agents.group, this.critters.group, this.flames.group, this.things.lit, this.surprises.group);
    this.layered.particleScene.add(this.particles.points);
    this.layered.propScene.add(this.props.group, this.things.flat, this.clocks.group, this.weather.group);
    this.stopMotion = onMotionChange(this.onMotion);

    this.rebuildEnvironment();
    this.effects = this.applyEffects();
    this.layered.onPictureDrawn = () => this.savePictureSoon();

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(container);
    }

    this.startLoop();
    this.dayTimer = setInterval(this.passTime, 10_000);
    document.addEventListener('visibilitychange', this.passTime);
  }

  /** The wall clocks move on, and the light and weather outside. Nothing in a hidden tab. */
  private readonly passTime = (): void => {
    if (document.hidden) return;
    if (this.clocks.update(this.now())) this.agentsDirty = true;
    const next = officeStep(this.now(), this.forcedWeather);
    if (next.key === this.step.key) return;
    this.step = next;
    if (!this.currentBatch) return;
    this.applyStep();
    // The old picture stays on screen until the new one is complete.
    this.layered.invalidateStatic('daylight');
  };

  /** How much it rains on the office now, 0..1. */
  get rain(): number {
    return this.step.weather.rain;
  }

  /** Puts the step's light on the built office; after every `lighting.configure`. */
  private applyStep(): void {
    const { light, weather } = this.step;
    applyLight(this, light);
    if (this.currentScenery) tintOutside(this.currentScenery.opaqueGroup, light, true);
    if (this.currentSurroundings) tintOutside(this.currentSurroundings.group, light, false);
    this.weather.set(weather, light.background);
    this.extrasDirty = true;
  }

  private readonly onMotion = (): void => {
    this.effects = this.applyEffects();
  };

  private rebuildEnvironment(): void {
    this.envTexture?.dispose();
    this.envTexture = createEveningEnvironment(this.layered.renderer);
    this.layered.staticScene.environment = this.envTexture;
    this.layered.staticScene.environmentIntensity = 0.54;
    this.layered.liveScene.environment = this.envTexture;
    this.layered.liveScene.environmentIntensity = 0.45;
    // A restored graphics context builds the environment anew.
    if (this.currentBatch) this.applyStep();
  }

  async ready(): Promise<void> {
    this.crittersReady ??= this.critters.init(this.assets.baseUrl).then(() => { this.extrasDirty = true; });
    await Promise.all([this.assets.loadManifest(), this.agents.init(this.assets), this.crittersReady]);
  }

  /** Replaces the owner's choice; works live. Only switching glow to or from 'off' redraws the picture. */
  setEffects(effects: SceneEffects): void {
    this.chosenEffects = { ...effects };
    this.effects = this.applyEffects();
  }

  private applyEffects(): Required<SceneEffects> {
    const { level } = this.qualityCtrl;
    const effects = resolveEffects(level, this.chosenEffects);
    this.layered.setGlow(effects.glow);
    this.agents.setGlow(effects.glow);
    this.layered.agentShadows = effects.agentShadows;
    // Reduced motion: agents hold a pose and no dust drifts.
    const still = reducedMotion();
    this.agents.setStill(still);
    this.critters.setStill(still);
    this.flames.setStill(still);
    this.flames.setSmoke(effects.particles);
    this.weather.setEnabled(effects.particles);
    this.weather.setStill(still);
    this.layered.particles = effects.particles && !still;
    this.particles.setCount(effects.particles && !still ? QUALITY_CONFIGS[level].particleCount || 24 : 0);
    this.agentsDirty = true;
    return effects;
  }

  private pictureKey(view: { x: number; z: number; zoom: number }): string {
    return pictureKey({
      office: [this.currentData, this.step.key],
      assets: this.assets.version,
      quality: this.qualityCtrl.level,
      bakedGlow: this.effects.glow !== 'off',
      ...this.layered.pictureSize,
      view,
    });
  }

  /** Saves the picture once the view has rested, so zooming through ten steps stores one of them. */
  private savePictureSoon(): void {
    clearTimeout(this.saveTimer);
    if (!this.storePictures) return;
    this.saveTimer = setTimeout(() => {
      if (this.disposed || !this.layered.isPictureCurrent || this.layered.isStaticBusy()) return;
      // In a transition of the light a picture is outdated within minutes: not worth writing.
      const soon = new Date(this.now().getTime() + 20 * 60_000);
      if (this.layered.metrics.lastInvalidation === 'daylight' && officeStep(soon, this.forcedWeather).key !== this.step.key) return;
      const key = this.pictureKey(this.layered.pictureView);
      void this.layered
        .readPicture()
        .then((data) => data && savePicture({ key, savedAt: Date.now(), ...data }))
        .catch(() => {});
    }, 2000);
  }

  /** Shows an office (one floor). Resolves when it is on screen and its models are loaded. */
  async setOffice(data: OfficeSceneData, fitCamera = true): Promise<void> {
    const token = ++this.officeToken;
    await this.assets.loadManifest();
    if (token !== this.officeToken) return;
    this.currentData = data;
    this.step = officeStep(this.now(), this.forcedWeather);
    const { staticScene, glassScene, viewport } = this.layered;
    const view = fitCamera ? viewport.fitState(data.bounds) : { ...viewport.now };

    let restored = false;
    if (this.storePictures) {
      const { width, height } = this.layered.pictureSize;
      const stored = await loadPicture(this.pictureKey(view), width, height);
      if (token !== this.officeToken) return;
      if (stored) {
        this.layered.setOfficeLoaded(false);
        restored = this.layered.restorePicture(stored, view);
        // The glass of the old office does not belong to the restored picture.
        if (restored && this.currentBatch) glassScene.remove(this.currentBatch.glassGroup);
        this.restored = restored && this.layered.metrics.staticRedraws === 0;
      }
    }
    await this.ready();

    const kind = data.surroundings ?? 'city';
    const scenery = `architecture/surroundings/${kind}_a`;
    const modelled = !!this.assets.getManifestEntry(scenery);
    const { minX, maxX, minZ, maxZ } = data.bounds;
    const allItems: PlacedModel[] = [
      ...(data.floors ?? []),
      ...(data.walls ?? []),
      ...data.items,
    ];

    const nextBatch = await this.assets.buildOfficeBatch(allItems, data.palette);
    // A batch of its own, so that tinting the landscape never touches the furniture's materials.
    const nextScenery = modelled
      ? await this.assets.buildOfficeBatch([{ name: scenery, x: (minX + maxX) / 2, y: -3.7 * (data.level ?? 0), z: (minZ + maxZ) / 2 }], data.palette)
      : null;
    const nextSurroundings = buildSurroundings(
      data.bounds,
      this.assets,
      kind,
      data.facade ?? 'brick',
      modelled,
      data.stairwell,
    );

    if (token !== this.officeToken) {
      nextBatch.dispose();
      nextScenery?.dispose();
      nextSurroundings.dispose();
      return;
    }

    const oldBatch = this.currentBatch;
    const oldSurroundings = this.currentSurroundings;
    const oldScenery = this.currentScenery;
    if (oldScenery) staticScene.remove(oldScenery.opaqueGroup);
    if (oldBatch) staticScene.remove(oldBatch.opaqueGroup);
    if (oldSurroundings) staticScene.remove(oldSurroundings.group);

    this.currentBatch = nextBatch;
    this.currentSurroundings = nextSurroundings;
    this.currentScenery = nextScenery;
    staticScene.add(nextBatch.opaqueGroup, nextSurroundings.group);
    if (nextScenery) staticScene.add(nextScenery.opaqueGroup);
    this.layered.setBounds(data.bounds);

    const qCfg = QUALITY_CONFIGS[this.qualityCtrl.level];
    this.lighting.configure(data.bounds, nextBatch.lamps, qCfg, data.lighting ?? 'evening');
    this.applyStep();

    const swap = (): void => {
      if (oldBatch) glassScene.remove(oldBatch.glassGroup);
      if (oldScenery) glassScene.remove(oldScenery.glassGroup);
      glassScene.add(nextBatch.glassGroup);
      if (nextScenery) glassScene.add(nextScenery.glassGroup);
      disposeTints(oldScenery?.opaqueGroup);
      disposeTints(oldSurroundings?.group);
      oldScenery?.dispose();
      this.clocks.set(allItems);
      this.weather.setBounds(data.bounds);
      oldBatch?.dispose();
      oldSurroundings?.dispose();
      this.particles.setBounds(data.bounds);
      this.agentsDirty = true;
    };
    if (restored) {
      swap();
      // Draws only if the restored picture went stale meanwhile (resize, zoom, quality).
      this.layered.needWarmUp();
      this.layered.setOfficeLoaded(true);
      return;
    }
    // The old office stays complete on screen (picture, glass and view) until the new picture is ready.
    await new Promise<void>((resolve) => {
      this.layered.invalidateStatic('office-changed', true, fitCamera ? view : null, () => {
        swap();
        resolve();
      });
      this.layered.setOfficeLoaded(true);
    });
  }

  /** Full list of agents of this view; cheap to call every frame. */
  setAgents(agents: readonly SceneAgentInput[]): void {
    if (this.agents.setAgents(agents)) this.agentsDirty = true;
  }

  setVisitor(pose: VisitorPose | null): void {
    if (this.surprises.setVisitor(pose)) this.extrasDirty = true;
    this.agents.setVisitor(pose);
  }

  visitorPosition(lift = 0): { x: number; y: number } | null {
    const head = this.agents.visitorHead(this.tmpHead);
    return head && this.projectToScreen(head.x, head.y + lift, head.z);
  }

  clearSparkles(): void {
    if (this.surprises.clearSparkles()) this.extrasDirty = true;
  }

  sparkle(id: string): void {
    const head = this.agents.getAgentHeadWorld(id, this.tmpHead);
    if (head && !reducedMotion()) {
      this.surprises.shine(head.x, head.y - 0.35, head.z);
      this.extrasDirty = true;
    }
  }

  /** The cat and the mascots of this view. */
  setCritters(list: readonly Critter[]): void {
    if (this.critters.set(list)) this.extrasDirty = true;
  }

  /** The overheated agents of this view. */
  setFlames(list: readonly Burning[]): void {
    if (this.flames.set(list)) this.extrasDirty = true;
  }

  /** The critter at a point in CSS pixels relative to the canvas. */
  pickCritter(x: number, y: number): string | null {
    let best: string | null = null;
    let nearest = Math.max(10, 0.26 * this.layered.viewport.now.zoom);
    for (const c of this.critters.positions()) {
      const s = this.layered.projectToScreen(c.x, c.y, c.z);
      const distance = Math.hypot(s.x - x, s.y - y);
      if (distance <= nearest) [best, nearest] = [c.id, distance];
    }
    return best;
  }

  /** Lit racks and documents on desks of this view. */
  setProps(racks: readonly RackProp[], books: readonly BookProp[]): void {
    this.racks = racks;
    this.books = books;
    if (this.props.set(racks, books)) this.agentsDirty = true;
  }

  /** The task screen and the logbook of this view. */
  setThings(screen: ScreenProp | null, book: LogbookProp | null): void {
    if (this.things.set(screen, book)) this.agentsDirty = true;
  }

  /** The trophies on the shelf of this view, on its anchors in the order given. */
  setTrophies(project: string, trophies: readonly { id: string; model: TrophyModel }[], shelf: string | null): void {
    const list = shelf === null ? [] : trophies.flatMap((t, i) => {
      const at = this.getAnchorWorldMatrix(shelf, `trophy_${i + 1}`);
      return at ? [{ ...t, at }] : [];
    });
    for (const { model } of list) {
      if (this.trophyModels.has(model)) continue;
      void this.assets.loadModel(`decor/leisure/trophy_${model}_a`).then((loaded) => {
        this.trophyModels.set(model, loaded);
        if (this.things.setTrophies(project, list, (m) => this.trophyModels.get(m))) this.agentsDirty = true;
      });
    }
    // Not before every model is there, or the first ones would count as known and the rest as new.
    if (list.every((t) => this.trophyModels.has(t.model)) && this.things.setTrophies(project, list, (m) => this.trophyModels.get(m))) {
      this.agentsDirty = true;
    }
  }

  /** Which of the things that tell about the project is at a point in CSS pixels. */
  pickThing(x: number, y: number, shelf: { x: number; y: number; z: number; rotation: number; width: number; height: number } | null): 'logbook' | 'tasks' | 'trophies' | null {
    const book = this.things.bookProp;
    if (book) {
      const s = this.layered.projectToScreen(book.x, book.y + 0.03, book.z);
      if (Math.hypot(s.x - x, s.y - y) <= Math.max(9, 0.2 * this.layered.viewport.now.zoom)) return 'logbook';
    }
    /** Inside the parallelogram a rectangle on a wall makes on screen. */
    const on = (r: { x: number; y: number; z: number; rotation: number; width: number; height: number }): boolean => {
      const [ax, az] = [Math.cos(r.rotation) * r.width, -Math.sin(r.rotation) * r.width];
      const corner = this.layered.projectToScreen(r.x - ax / 2, r.y - r.height / 2, r.z - az / 2);
      const across = this.layered.projectToScreen(r.x + ax / 2, r.y - r.height / 2, r.z + az / 2);
      const up = this.layered.projectToScreen(r.x - ax / 2, r.y + r.height / 2, r.z - az / 2);
      const [ux, uy, vx, vy] = [across.x - corner.x, across.y - corner.y, up.x - corner.x, up.y - corner.y];
      const det = ux * vy - uy * vx;
      const a = ((x - corner.x) * vy - (y - corner.y) * vx) / det;
      const b = ((y - corner.y) * ux - (x - corner.x) * uy) / det;
      return a >= 0 && a <= 1 && b >= 0 && b <= 1;
    };
    if (this.things.screenProp && on(this.things.screenProp)) return 'tasks';
    return shelf && on(shelf) ? 'trophies' : null;
  }

  /** The document at a point in CSS pixels relative to the canvas. */
  pickBook(x: number, y: number): string | null {
    const radius = Math.max(9, 0.13 * this.layered.viewport.now.zoom);
    let best: string | null = null;
    let nearest = radius;
    for (const book of this.books) {
      const s = this.layered.projectToScreen(book.x, book.y + BOOK_HEIGHT / 2, book.z);
      const distance = Math.hypot(s.x - x, s.y - y);
      // Later entries lie on top of earlier ones.
      if (distance <= nearest) {
        nearest = distance;
        best = book.id;
      }
    }
    return best;
  }

  /** The lit rack whose outline on screen holds the point. */
  pickRack(x: number, y: number): string | null {
    for (const rack of this.racks) {
      const bottom = this.layered.projectToScreen(rack.x, rack.y, rack.z);
      const top = this.layered.projectToScreen(rack.x, rack.y + rack.height, rack.z);
      const half = 0.42 * this.layered.viewport.now.zoom;
      if (Math.abs(x - bottom.x) <= half && y >= top.y - half / 2 && y <= bottom.y + half / 2) return rack.id;
    }
    return null;
  }

  setQuality(mode: QualityMode): void {
    const changed = this.qualityCtrl.setMode(mode);
    if (changed) this.applyQualityConfig();
  }

  private applyQualityConfig(): void {
    const cfg = QUALITY_CONFIGS[this.qualityCtrl.level];
    this.effects = this.applyEffects();
    if (this.currentData && this.currentBatch) {
      this.lighting.configure(
        this.currentData.bounds,
        this.currentBatch.lamps,
        cfg,
        this.currentData.lighting ?? 'evening',
      );
      this.applyStep();
    }
    this.layered.setQuality(cfg);
  }

  invalidateStatic(reason = 'manual'): void {
    this.layered.invalidateStatic(reason);
  }

  resize(): void {
    this.layered.resize();
  }

  fitView(snap = true): void {
    if (this.currentData) {
      this.layered.viewport.fit(this.currentData.bounds, snap);
    }
  }

  /** Centres an agent (or a ground point) in the area the panels leave free. */
  focus(target: string | { x: number; z: number }, zoom?: number): boolean {
    const p = typeof target === 'string' ? this.agents.getAgentPosition(target) : target;
    if (!p) return false;
    this.layered.viewport.focus(p.x, p.z, zoom, false);
    return true;
  }

  reset(): void {
    this.fitView(false);
  }

  /** Screen edges covered by panels, in CSS pixels; used by the next focus, reset and office change. */
  setInsets(insets: Partial<ViewInsets>): void {
    Object.assign(this.layered.viewport.insets, insets);
  }

  /** Moves the office by (dx, dy) CSS pixels. */
  pan(dx: number, dy: number): void {
    this.layered.viewport.panPixels(dx, dy);
  }

  /** Zooms around a point in CSS pixels relative to the canvas (default: the centre). */
  zoom(factor: number, x?: number, y?: number): void {
    const { width, height } = this.layered.viewport;
    this.layered.viewport.zoomAt(
      factor,
      (x ?? width * 0.5) - width * 0.5,
      (y ?? height * 0.5) - height * 0.5,
      performance.now(),
    );
  }

  projectToScreen(x: number, y: number, z: number): { x: number; y: number } {
    return this.layered.projectToScreen(x, y, z);
  }

  /** Point above the agent's head in CSS pixels relative to the canvas; null when it is not shown. */
  screenPosition(agentId: string, lift = 0): { x: number; y: number } | null {
    const head = this.agents.getAgentHeadWorld(agentId, this.tmpHead);
    return head && this.layered.projectToScreen(head.x, head.y + lift, head.z);
  }

  /** Height of the agent's head above the ground; null when it is not shown. */
  headHeight(agentId: string): number | null {
    return this.agents.getAgentHeadWorld(agentId, this.tmpHead)?.y ?? null;
  }

  /** Agent at a point in CSS pixels relative to the canvas; the one nearest to the camera wins. */
  pick(x: number, y: number): string | null {
    const radius = Math.max(14, 0.48 * this.layered.viewport.now.zoom);
    let best: string | null = null;
    let bestDepth = -Infinity;
    for (const a of this.agents.positions()) {
      const s = this.layered.projectToScreen(a.x, a.y + 0.62, a.z);
      if (Math.hypot(s.x - x, s.y - y) > radius) continue;
      if (a.x + a.y + a.z > bestDepth) {
        bestDepth = a.x + a.y + a.z;
        best = a.id;
      }
    }
    return best;
  }

  /** Click or tap without dragging; `agentId` is null on empty ground. */
  onPick(listener: ((agentId: string | null) => void) | null): void {
    this.layered.onClick = listener && ((x, y) => listener(this.pick(x, y)));
  }

  getAnchorWorldMatrix(itemIdOrIndex: string | number, anchorName: string): Matrix4 | null {
    return this.currentBatch?.anchorsByItem.get(String(itemIdOrIndex))?.get(anchorName) ?? null;
  }

  getStats(): SceneStats {
    const m = this.layered.metrics;
    return {
      quality: this.qualityCtrl.level,
      qualityMode: this.qualityCtrl.mode,
      fps: this.currentFps,
      cpuMs: Number(m.cpuMs.toFixed(2)),
      gpuMs: m.gpuMs === null ? null : Number(m.gpuMs.toFixed(2)),
      staticRedraws: m.staticRedraws,
      staticBuildMs: Number(m.staticBuildMs.toFixed(1)),
      staticMaxSliceMs: Number(m.staticMaxSliceMs.toFixed(1)),
      firstPictureMs: Math.round(m.firstPictureMs),
      restored: this.restored,
      effects: this.effects,
      lastInvalidation: m.lastInvalidation,
      drawCalls: m.drawCalls,
      triangles: m.triangles,
      staticDrawCalls: m.staticDrawCalls,
      staticTriangles: m.staticTriangles,
      agentCount: this.agents.getTotalCount(),
      visibleAgents: this.agents.getVisibleCount(),
      renderer: m.rendererName,
    };
  }

  private startLoop(): void {
    const now = performance.now();
    this.lastTickMs = now;
    this.lastRenderMs = 0;
    this.fpsWindowStart = now;

    const tick = (tMs: number): void => {
      if (this.disposed) return;
      this.rafId = requestAnimationFrame(tick);

      if (typeof document !== 'undefined' && document.hidden) {
        this.lastTickMs = tMs;
        return;
      }

      this.animationDebt += (tMs - this.lastTickMs) / 1000;
      this.lastTickMs = tMs;

      const moving =
        this.agents.hasWalkingAgents() || this.flames.hasMoving() || (this.things.hasMoving() && !reducedMotion()) || this.agentsDirty || this.layered.isViewDirty(tMs);
      const baking = this.layered.isStaticBusy();
      const activity: SceneActivity = moving
        ? 'moving'
        : (this.critters.hasMoving() || this.agents.visitorMoving || this.surprises.moving) && !reducedMotion()
          ? 'critters'
          : this.extrasDirty || (this.agents.getVisibleCount() > 0 && !reducedMotion())
            ? 'animating'
            : 'still';
      // Weather alone asks for few frames; a clear, quiet office for none.
      const fps = Math.max(targetFps(activity, this.qualityCtrl.level), this.weather.fps());
      if (!baking) {
        if (fps === 0) {
          this.animationDebt = 0;
          return;
        }
        // Half a display frame of tolerance keeps 60 fps from dropping to 30 on a 60 Hz screen.
        if (!this.uncappedFps && tMs - this.lastRenderMs < 1000 / fps - 8) return;
      }

      const frameDeltaMs = this.lastRenderMs > 0 ? tMs - this.lastRenderMs : 16.67;
      this.lastRenderMs = tMs;
      this.agentsDirty = false;
      this.extrasDirty = false;
      // Clips advance by the real time since the last drawn frame, whatever the frame rate is.
      const dt = Math.min(0.25, Math.max(0.0005, this.animationDebt));
      this.animationDebt = 0;

      const timeSec = tMs * 0.001;
      this.agents.update(dt);
      this.critters.update(dt);
      this.surprises.update(dt, reducedMotion());
      this.flames.update(dt);
      this.weather.update(dt);
      this.things.update(dt, reducedMotion());
      if (this.effects.particles) this.particles.update(timeSec);
      this.layered.renderFrame(dt, tMs, this.lighting.getSunDirection());

      this.fpsFrames++;
      if (tMs - this.fpsWindowStart >= 500) {
        this.currentFps = Math.round((this.fpsFrames * 1000) / (tMs - this.fpsWindowStart));
        this.fpsFrames = 0;
        this.fpsWindowStart = tMs;
      }

      const measuring = !baking && this.layered.hasPicture && (moving || this.uncappedFps);
      if (measuring && this.qualityCtrl.recordFrame(frameDeltaMs)) {
        rememberAutoLevel(this.qualityCtrl.level);
        this.applyQualityConfig();
      }
    };

    this.rafId = requestAnimationFrame(tick);
  }

  dispose(): void {
    this.disposed = true;
    clearTimeout(this.saveTimer);
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.resizeObserver?.disconnect();
    this.currentBatch?.dispose();
    this.currentSurroundings?.dispose();
    this.particles.dispose();
    this.props.dispose();
    clearInterval(this.dayTimer);
    document.removeEventListener('visibilitychange', this.passTime);
    this.weather.dispose();
    this.clocks.dispose();
    disposeTints(this.currentScenery?.opaqueGroup);
    disposeTints(this.currentSurroundings?.group);
    this.currentScenery?.dispose();
    this.things.dispose();
    this.stopMotion?.();
    this.agents.dispose();
    this.critters.dispose();
    disposeSurpriseMeshes(this.surprises.group);
    this.flames.dispose();
    this.lighting.dispose();
    this.envTexture?.dispose();
    this.layered.dispose();
    this.assets.dispose();
  }
}
