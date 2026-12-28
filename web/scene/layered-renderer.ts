import {
  AlwaysDepth,
  AdditiveBlending,
  Color,
  DataTexture,
  DepthFormat,
  DepthTexture,
  HalfFloatType,
  LinearFilter,
  LinearSRGBColorSpace,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  NearestFilter,
  NeutralToneMapping,
  NoColorSpace,
  NormalBlending,
  OrthographicCamera,
  PCFShadowMap,
  PlaneGeometry,
  SRGBColorSpace,
  Scene,
  ShaderMaterial,
  RGBAFormat,
  UnsignedByteType,
  UnsignedIntType,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  WebGLRenderer,
  type Material,
  type Texture,
} from 'three';
import type { QualityConfig } from './quality.ts';
import type { GlowMode, OfficeBounds } from './types.ts';

const ELEVATION = Math.atan(Math.SQRT1_2); // 35.2643897 deg true isometric
const SIN_ELEV = Math.sin(ELEVATION);
const COS_ELEV = Math.cos(ELEVATION);
const ANGLE = Math.PI / 4;
const MIN_ZOOM = 12;
const MAX_ZOOM = 180;
const CAM_DIST = 200;
const CAM_NEAR = 60;
const CAM_FAR = 340;
const ZOOM_SETTLE_MS = 150;

export interface ViewState {
  x: number;
  z: number;
  zoom: number;
}

/** Screen edges covered by floating panels, in CSS pixels. */
export interface ViewInsets {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Fixed-angle isometric orthographic camera with drag-pan and cursor-pinned zoom. */
export class IsoViewportCamera {
  readonly camera = new OrthographicCamera(-1, 1, 1, -1, CAM_NEAR, CAM_FAR);
  width = 1;
  height = 1;
  now: ViewState = { x: 7, z: 5.5, zoom: 54 };
  goal: ViewState = { ...this.now };
  insets: ViewInsets = { left: 0, right: 0, top: 0, bottom: 0 };
  private lastZoomInputAt = -1e9;
  private readonly lookPoint = new Vector3();

  resize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.camera.left = -this.width * 0.5;
    this.camera.right = this.width * 0.5;
    this.camera.top = this.height * 0.5;
    this.camera.bottom = -this.height * 0.5;
    this.applyTo(this.camera, this.now, 1, 1);
  }

  private screenToGround(px: number, py: number, zoom: number): [number, number] {
    const s = Math.sin(ANGLE);
    const c = Math.cos(ANGLE);
    const right = px / zoom;
    const down = py / (zoom * SIN_ELEV);
    return [c * right + s * down, -s * right + c * down];
  }

  panPixels(dxCss: number, dyCss: number): void {
    const [gx, gz] = this.screenToGround(dxCss, dyCss, this.now.zoom);
    this.goal.x -= gx;
    this.goal.z -= gz;
    this.now.x = this.goal.x;
    this.now.z = this.goal.z;
    this.applyTo(this.camera, this.now, 1, 1);
  }

  /** Jumps to where a zoom is heading. */
  follow(): void {
    this.snap(this.goal);
  }

  zoomAt(factor: number, pxFromCenter: number, pyFromCenter: number, nowMs: number): void {
    const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.goal.zoom * factor));
    const before = this.screenToGround(pxFromCenter, pyFromCenter, this.goal.zoom);
    const after = this.screenToGround(pxFromCenter, pyFromCenter, nextZoom);
    this.goal.x += before[0] - after[0];
    this.goal.z += before[1] - after[1];
    this.goal.zoom = nextZoom;
    this.lastZoomInputAt = nowMs;
  }

  /** View centre that puts ground point (x, z) in the middle of the area the panels leave free. */
  private centredOn(x: number, z: number, zoom: number): ViewState {
    const { left, right, top, bottom } = this.insets;
    const [gx, gz] = this.screenToGround((left - right) * 0.5, (top - bottom) * 0.5, zoom);
    return { x: x - gx, z: z - gz, zoom };
  }

  private snap(state: ViewState): void {
    this.goal = { ...state };
    this.now = { ...state };
    this.applyTo(this.camera, this.now, 1, 1);
  }

  focus(x: number, z: number, zoom = this.goal.zoom, snap = true): void {
    const state = this.centredOn(x, z, Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom)));
    if (snap) this.snap(state);
    else this.goal = state;
  }

  fitState(bounds: OfficeBounds): ViewState {
    const s = Math.sin(ANGLE);
    const c = Math.cos(ANGLE);
    const w = Math.max(2, bounds.maxX - bounds.minX);
    const d = Math.max(2, bounds.maxZ - bounds.minZ);
    const screenW = (w * c + d * s) * 1.08;
    const screenH = ((w * s + d * c) * SIN_ELEV + 5.2) * 1.06;
    const freeW = this.width - this.insets.left - this.insets.right - 36;
    const freeH = this.height - this.insets.top - this.insets.bottom - 36;
    const zoom = Math.min(95, Math.max(MIN_ZOOM, Math.min(freeW / screenW, freeH / screenH)));
    return this.centredOn(
      (bounds.minX + bounds.maxX) * 0.5,
      (bounds.minZ + bounds.maxZ) * 0.5 + 0.35,
      zoom,
    );
  }

  fit(bounds: OfficeBounds, snap = true): void {
    const state = this.fitState(bounds);
    if (snap) this.snap(state);
    else this.goal = state;
  }

  jumpTo(state: ViewState): void {
    this.snap(state);
  }

  /** The wheel (or the pinch) has come to rest, though the camera may still be easing to its goal. */
  isZoomResting(nowMs: number): boolean {
    return nowMs - this.lastZoomInputAt >= ZOOM_SETTLE_MS;
  }

  isZoomActive(nowMs: number): boolean {
    return (
      Math.abs(this.goal.zoom - this.now.zoom) > 0.002 ||
      nowMs - this.lastZoomInputAt < ZOOM_SETTLE_MS
    );
  }

  update(dt: number): boolean {
    const k = 1 - Math.exp(-Math.min(0.1, dt) * 14);
    let moving = false;
    for (const key of ['x', 'z', 'zoom'] as const) {
      const delta = this.goal[key] - this.now[key];
      if (Math.abs(delta) < 1e-5) continue;
      this.now[key] = Math.abs(delta) < 0.0015 ? this.goal[key] : this.now[key] + delta * k;
      moving = true;
    }
    if (moving) this.applyTo(this.camera, this.now, 1, 1);
    return moving;
  }

  applyTo(targetCam: OrthographicCamera, state: ViewState, scaleX: number, scaleY: number): void {
    targetCam.left = -this.width * 0.5 * scaleX;
    targetCam.right = this.width * 0.5 * scaleX;
    targetCam.top = this.height * 0.5 * scaleY;
    targetCam.bottom = -this.height * 0.5 * scaleY;
    targetCam.near = CAM_NEAR;
    targetCam.far = CAM_FAR;
    targetCam.zoom = state.zoom;
    targetCam.position
      .set(Math.sin(ANGLE) * COS_ELEV, SIN_ELEV, Math.cos(ANGLE) * COS_ELEV)
      .multiplyScalar(CAM_DIST)
      .add(this.lookPoint.set(state.x, 0, state.z));
    targetCam.lookAt(state.x, 0, state.z);
    targetCam.updateProjectionMatrix();
    targetCam.updateMatrixWorld(true);
  }
}

interface DisjointTimerExt {
  readonly TIME_ELAPSED_EXT: number;
  readonly GPU_DISJOINT_EXT: number;
}

class GpuTimerRing {
  private gl: WebGL2RenderingContext | null = null;
  private ext: DisjointTimerExt | null = null;
  private readonly pending: WebGLQuery[] = [];
  private active = false;
  gpuMs: number | null = null;

  init(gl: WebGL2RenderingContext): void {
    this.gl = gl;
    // Firefox exposes the WebGL1 name on WebGL2 contexts.
    this.ext = (gl.getExtension('EXT_disjoint_timer_query_webgl2') ??
      gl.getExtension('EXT_disjoint_timer_query')) as DisjointTimerExt | null;
    this.pending.length = 0;
    this.active = false;
  }

  begin(): void {
    if (!this.gl || !this.ext || this.active || this.pending.length >= 6) return;
    this.poll();
    const q = this.gl.createQuery();
    if (!q) return;
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
    this.pending.push(q);
    this.active = true;
  }

  end(): void {
    if (!this.gl || !this.ext || !this.active) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.active = false;
  }

  private poll(): void {
    if (!this.gl || !this.ext) return;
    const disjoint = Boolean(this.gl.getParameter(this.ext.GPU_DISJOINT_EXT));
    while (this.pending.length > 0) {
      const head = this.pending[0]!;
      const available = Boolean(this.gl.getQueryParameter(head, this.gl.QUERY_RESULT_AVAILABLE));
      if (!available && !disjoint) break;
      this.pending.shift();
      if (!disjoint && available) {
        const ns = Number(this.gl.getQueryParameter(head, this.gl.QUERY_RESULT));
        const ms = ns / 1e6;
        this.gpuMs = this.gpuMs === null ? ms : this.gpuMs * 0.85 + ms * 0.15;
      }
      this.gl.deleteQuery(head);
    }
  }

  dispose(): void {
    if (this.gl) {
      for (const q of this.pending) this.gl.deleteQuery(q);
    }
    this.pending.length = 0;
    this.active = false;
  }
}

const FULLSCREEN_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const EXPOSURE = 1.04;
const BACKGROUND = '#4a2f45';
/** Live-only layer: flat decals that must not enter the agent shadow map. */
export const DECAL_LAYER = 1;

export interface FrameMetrics {
  drawCalls: number;
  triangles: number;
  staticDrawCalls: number;
  staticTriangles: number;
  staticRedraws: number;
  /** Wall time from the start of the last static redraw to its swap. */
  staticBuildMs: number;
  /** Longest single slice of the last static redraw. */
  staticMaxSliceMs: number;
  /** Page time at which the first picture (drawn or restored) was on screen. */
  firstPictureMs: number;
  lastInvalidation: string;
  cpuMs: number;
  gpuMs: number | null;
  rendererName: string;
}

/** A finished static picture: display-ready colour plus depth, and the camera it was drawn with. */
interface Picture {
  target: WebGLRenderTarget;
  camera: OrthographicCamera;
  view: ViewState;
}

type BakePhase = 'idle' | 'warm' | 'link' | 'passes';

export interface StaticBakeHooks {
  /** Moves the sun (and with it the shadow edge) for one pass. */
  setSunPass: (index: number, total: number) => void;
  /** Textures to upload before the first pass, a few per frame. */
  textures: () => Iterable<Texture>;
}

/**
 * Layered renderer per docs/rendering.md.
 *
 * Static redraw (one slice per frame, the old picture stays until the new one is complete):
 *   shaders and textures a few per frame, then N passes with a jittered sun and a sub-pixel
 *   jittered camera averaged in linear HDR (soft shadows + antialiasing), then one "develop" pass
 *   that applies ambient occlusion, bloom, grading, tone mapping and sRGB and also writes depth.
 * Every frame: one full-screen copy of that 8-bit picture and its depth into the multisampled
 *   canvas, then agents, glass and particles. Only glow 'full' adds a per-frame bloom.
 */
export class LayeredRenderer {
  readonly renderer: WebGLRenderer;
  readonly viewport = new IsoViewportCamera();

  readonly staticScene = new Scene();
  readonly liveScene = new Scene();
  readonly glassScene = new Scene();
  /** Live things that cast no shadow: rack lights and documents. */
  readonly propScene = new Scene();
  readonly particleScene = new Scene();

  private front: Picture | null = null;
  private back: Picture | null = null;
  private frontReady = false;
  /** The average in `accum` still belongs to the picture on screen, so it can be developed again. */
  private accumValid = false;
  /** False until the static scene holds the office; redraws asked for before that wait. */
  private hasOffice = false;
  private glow: GlowMode = 'simple';
  /** Read every frame: switching them needs no new picture. */
  agentShadows = false;
  particles = true;
  private glowTarget: WebGLRenderTarget | null = null;
  private glowA: WebGLRenderTarget | null = null;
  private glowB: WebGLRenderTarget | null = null;
  private linkFence: WebGLSync | null = null;
  /** HDR average of the passes; its depth comes from the first, unjittered pass. */
  private accum: WebGLRenderTarget | null = null;
  private pass: WebGLRenderTarget | null = null;
  private bloomA: WebGLRenderTarget | null = null;
  private bloomB: WebGLRenderTarget | null = null;

  private readonly shadowCamera = new OrthographicCamera(-1, 1, 1, -1, 4, 70);
  private agentShadowTarget: WebGLRenderTarget | null = null;
  private readonly shadowMaterial = new MeshBasicMaterial({ colorWrite: false });

  private readonly quadScene = new Scene();
  private readonly quadCamera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quadMesh: Mesh;
  private readonly copyMat: ShaderMaterial;
  private readonly accumMat: ShaderMaterial;
  private readonly extractMat: ShaderMaterial;
  private readonly blurMat: ShaderMaterial;
  private readonly developMat: ShaderMaterial;
  private readonly addMat: ShaderMaterial;
  private readonly packMat: ShaderMaterial;
  private readonly restoreMat: ShaderMaterial;

  private readonly gpuTimer = new GpuTimerRing();

  private cssW = 1;
  private cssH = 1;
  private dpr = 1;
  private liveW = 1;
  private liveH = 1;
  private staticW = 1;
  private staticH = 1;

  private phase: BakePhase = 'idle';
  private needsWarmUp = true;
  private warmTasks: Array<() => void> | null = null;
  private passCursor = 0;
  private bakeStartMs = 0;
  private bakeMaxSlice = 0;
  private pendingInvalidation = 'initial';
  private pendingView: ViewState | null = null;
  private swapCallbacks: Array<() => void> = [];
  private wasZooming = false;
  private viewDirty = true;
  private lastView: ViewState = { x: NaN, z: NaN, zoom: NaN };
  contextLost = false;

  private readonly invLiveVp = new Matrix4();
  private readonly liveToStatic = new Matrix4();
  private readonly staticToLive = new Matrix4();
  private readonly agentShadowMatrix = new Matrix4();
  private readonly projected = new Vector3();

  readonly metrics: FrameMetrics = {
    drawCalls: 0,
    triangles: 0,
    staticDrawCalls: 0,
    staticTriangles: 0,
    staticRedraws: 0,
    staticBuildMs: 0,
    staticMaxSliceMs: 0,
    firstPictureMs: 0,
    lastInvalidation: 'initial',
    cpuMs: 0,
    gpuMs: null,
    rendererName: '',
  };

  /** Called when a complete new picture was drawn (not when one was restored). */
  onPictureDrawn: (() => void) | null = null;
  /** Called for a click or tap that was not a drag, in CSS pixels relative to the canvas. */
  onClick: ((x: number, y: number) => void) | null = null;

  private readonly container: HTMLElement;
  private readonly hooks: StaticBakeHooks;
  private readonly onContextRestored: (() => void) | undefined;
  private quality: QualityConfig;
  private bounds: OfficeBounds = { minX: 0, minZ: 0, maxX: 14, maxZ: 11 };

  constructor(
    container: HTMLElement,
    initialQuality: QualityConfig,
    hooks: StaticBakeHooks,
    onContextRestored?: () => void,
  ) {
    this.container = container;
    this.hooks = hooks;
    this.onContextRestored = onContextRestored;
    this.quality = initialQuality;

    this.renderer = new WebGLRenderer({
      antialias: true,
      alpha: false,
      depth: true,
      stencil: false,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = NeutralToneMapping;
    this.renderer.toneMappingExposure = EXPOSURE;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.info.autoReset = false;
    this.renderer.autoClear = false;
    // Every check waits for the driver; the tests and the lab show a broken shader at once anyway.
    this.renderer.debug.checkShaderErrors = false;

    const canvas = this.renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.touchAction = 'none';
    this.container.appendChild(canvas);

    this.staticScene.background = new Color(BACKGROUND);
    this.viewport.camera.layers.enable(DECAL_LAYER);

    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    this.detectRendererName(gl);
    this.gpuTimer.init(gl);

    this.copyMat = new ShaderMaterial({
      toneMapped: false,
      depthTest: true,
      depthWrite: true,
      depthFunc: AlwaysDepth,
      uniforms: {
        uColor: { value: null },
        uDepth: { value: null },
        uUvScale: { value: new Vector2(1, 1) },
        uUvOffset: { value: new Vector2(0, 0) },
        uZ: { value: new Vector2(1, 0) },
        uBackground: { value: new Color(BACKGROUND).convertLinearToSRGB() },
        uTint: { value: 1 },
        uShadowMap: { value: null },
        uInvLiveVp: { value: new Matrix4() },
        uShadowVp: { value: new Matrix4() },
      },
      vertexShader: `
        uniform vec2 uUvScale;
        uniform vec2 uUvOffset;
        varying vec2 vUv;
        varying vec2 vNdc;
        void main() {
          vNdc = position.xy;
          vUv = (position.xy * uUvScale + uUvOffset) * 0.5 + 0.5;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D uColor;
        uniform highp sampler2D uDepth;
        uniform vec2 uZ;
        uniform vec3 uBackground;
        uniform float uTint;
        varying vec2 vUv;
        varying vec2 vNdc;
        #ifdef AGENT_SHADOWS
          uniform highp sampler2D uShadowMap;
          uniform mat4 uInvLiveVp;
          uniform mat4 uShadowVp;
        #endif
        void main() {
          vec3 col = texture2D(uColor, vUv).rgb;
          float z = (texture2D(uDepth, vUv).r * 2.0 - 1.0) * uZ.x + uZ.y;
          #ifdef AGENT_SHADOWS
            vec4 world = uInvLiveVp * vec4(vNdc, z, 1.0);
            vec3 p = (uShadowVp * vec4(world.xyz, 1.0)).xyz * 0.5 + 0.5;
            // Not below the floor: the shadow map knows only the agents, not what stops their shadow.
            if (world.y > -0.05 && p.x > 0.01 && p.x < 0.99 && p.y > 0.01 && p.y < 0.99) {
              float occ = 0.0;
              for (int i = -1; i <= 1; i++) {
                for (int j = -1; j <= 1; j++) {
                  occ += step(texture2D(uShadowMap, p.xy + vec2(float(i), float(j)) / 1024.0).r, p.z - 0.0022);
                }
              }
              col *= mix(1.0, 0.78, occ / 9.0);
            }
          #endif
          vec2 inside = step(vec2(0.0), vUv) * step(vUv, vec2(1.0));
          float ok = inside.x * inside.y;
          gl_FragColor = vec4(mix(uBackground, col, ok) * uTint, 1.0);
          gl_FragDepth = mix(1.0, clamp(z * 0.5 + 0.5, 0.0, 1.0), ok);
        }
      `,
    });

    const post = { toneMapped: false, depthTest: false, depthWrite: false } as const;

    this.accumMat = new ShaderMaterial({
      ...post,
      transparent: true,
      blending: NormalBlending,
      uniforms: { uTex: { value: null }, uWeight: { value: 1 } },
      vertexShader: FULLSCREEN_VERT,
      // The clamp keeps one bright sample from surviving the average as a jagged edge.
      fragmentShader: `
        uniform sampler2D uTex;
        uniform float uWeight;
        varying vec2 vUv;
        void main() {
          gl_FragColor = vec4(min(texture2D(uTex, vUv).rgb, vec3(4.0)), uWeight);
        }
      `,
    });

    this.extractMat = new ShaderMaterial({
      ...post,
      uniforms: { uTex: { value: null }, uFrom: { value: 0.9 } },
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: `
        uniform sampler2D uTex;
        uniform float uFrom;
        varying vec2 vUv;
        void main() {
          vec3 c = texture2D(uTex, vUv).rgb;
          float br = max(c.r, max(c.g, c.b));
          gl_FragColor = vec4(c * smoothstep(uFrom, uFrom * 2.0, br), 1.0);
        }
      `,
    });

    this.blurMat = new ShaderMaterial({
      ...post,
      uniforms: { uTex: { value: null }, uStep: { value: new Vector2() } },
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: `
        uniform sampler2D uTex;
        uniform vec2 uStep;
        varying vec2 vUv;
        void main() {
          vec3 sum = vec3(0.0);
          float total = 0.0;
          for (int i = -8; i <= 8; i++) {
            float w = exp(-float(i * i) / 22.0);
            sum += texture2D(uTex, vUv + uStep * float(i)).rgb * w;
            total += w;
          }
          gl_FragColor = vec4(sum / total, 1.0);
        }
      `,
    });

    this.developMat = new ShaderMaterial({
      toneMapped: false,
      depthTest: true,
      depthWrite: true,
      depthFunc: AlwaysDepth,
      uniforms: {
        uColor: { value: null },
        uDepth: { value: null },
        uBloom: { value: null },
        uBloomStrength: { value: 0 },
        uAo: { value: 0 },
        uAoRadius: { value: new Vector2() },
        uDepthSpan: { value: CAM_FAR - CAM_NEAR },
        uExposure: { value: EXPOSURE },
        uLift: { value: 0 },
      },
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: `
        uniform sampler2D uColor;
        uniform highp sampler2D uDepth;
        uniform sampler2D uBloom;
        uniform float uBloomStrength;
        uniform float uAo;
        uniform vec2 uAoRadius;
        uniform float uDepthSpan;
        uniform float uExposure;
        uniform float uLift;
        varying vec2 vUv;

        // Khronos PBR Neutral, the same curve three.js applies to the live layer.
        vec3 neutral(vec3 color) {
          color *= uExposure;
          float x = min(color.r, min(color.g, color.b));
          float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
          color -= offset;
          float peak = max(color.r, max(color.g, color.b));
          if (peak < 0.76) return color;
          float d = 0.24;
          float newPeak = 1.0 - d * d / (peak + d - 0.76);
          color *= newPeak / peak;
          float g = 1.0 - 1.0 / (0.15 * (peak - newPeak) + 1.0);
          return mix(color, vec3(newPeak), g);
        }
        float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

        void main() {
          vec3 c = texture2D(uColor, vUv).rgb;
          float d0 = texture2D(uDepth, vUv).r;
          if (uAo > 0.0 && d0 < 0.9999) {
            float turn = hash(gl_FragCoord.xy) * 6.2831853;
            float occ = 0.0;
            for (int i = 0; i < 20; i++) {
              float f = (float(i) + 0.5) / 20.0;
              float a = float(i) * 2.3999632 + turn;
              float dz = (d0 - texture2D(uDepth, vUv + vec2(cos(a), sin(a)) * sqrt(f) * uAoRadius).r) * uDepthSpan;
              // Flat ground seen at this angle already rises towards the camera by about the sample radius.
              occ += smoothstep(0.12, 0.35, dz) * smoothstep(1.4, 0.5, dz);
            }
            c *= 1.0 - uAo * occ / 20.0;
          }
          c += texture2D(uBloom, vUv).rgb * uBloomStrength;
          c = clamp(neutral(c), 0.0, 1.0);
          // Raises the darks most and leaves white where it is, so nothing blows out.
          c += uLift * sqrt(c) * (1.0 - c) * (1.0 - c);
          c = mix(c * 12.92, 1.055 * pow(c, vec3(0.41666)) - 0.055, step(0.0031308, c));
          gl_FragColor = vec4(c + (hash(gl_FragCoord.xy + 0.5) - 0.5) / 255.0, 1.0);
          gl_FragDepth = d0;
        }
      `,
    });

    this.addMat = new ShaderMaterial({
      ...post,
      transparent: true,
      blending: AdditiveBlending,
      uniforms: { uTex: { value: null } },
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: `
        uniform sampler2D uTex;
        varying vec2 vUv;
        void main() { gl_FragColor = vec4(min(texture2D(uTex, vUv).rgb * 0.8, vec3(0.6)), 1.0); }
      `,
    });
    this.packMat = new ShaderMaterial({
      ...post,
      uniforms: { uDepth: { value: null } },
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: `
        uniform highp sampler2D uDepth;
        varying vec2 vUv;
        void main() {
          highp uint d = uint(texture2D(uDepth, vUv).r * 16777215.0 + 0.5);
          gl_FragColor = vec4(float(d >> 16u), float((d >> 8u) & 255u), float(d & 255u), 255.0) / 255.0;
        }
      `,
    });
    this.restoreMat = new ShaderMaterial({
      toneMapped: false,
      depthTest: true,
      depthWrite: true,
      depthFunc: AlwaysDepth,
      uniforms: { uColor: { value: null }, uPacked: { value: null } },
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: `
        uniform sampler2D uColor;
        uniform highp sampler2D uPacked;
        varying vec2 vUv;
        void main() {
          gl_FragColor = texture2D(uColor, vUv);
          highp uvec3 b = uvec3(texture2D(uPacked, vUv).rgb * 255.0 + 0.5);
          gl_FragDepth = float((b.r << 16u) | (b.g << 8u) | b.b) / 16777215.0;
        }
      `,
    });

    this.quadMesh = new Mesh(new PlaneGeometry(2, 2), this.copyMat);
    this.quadMesh.frustumCulled = false;
    this.quadScene.add(this.quadMesh);

    this.bindEvents();
    this.resize();
  }

  private detectRendererName(gl: WebGL2RenderingContext): void {
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    this.metrics.rendererName = String(
      gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
    );
  }

  private readonly onContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
    this.gpuTimer.dispose();
  };

  private readonly onContextRestoredEvent = (): void => {
    this.contextLost = false;
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    this.detectRendererName(gl);
    this.gpuTimer.init(gl);
    this.uploaded = new WeakSet();
    this.disposeTargets();
    this.onContextRestored?.();
    this.resize();
    this.invalidateStatic('context-restored', true);
  };

  private dragging = false;
  private dragDistance = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;

  /** Fingers on the canvas: two of them pinch and pan together. */
  private readonly fingers = new Map<number, { x: number; y: number }>();

  private pinch(e: PointerEvent): void {
    const span = (): { x: number; y: number; apart: number } => {
      const [a, b] = [...this.fingers.values()] as [{ x: number; y: number }, { x: number; y: number }];
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, apart: Math.hypot(a.x - b.x, a.y - b.y) };
    };
    const before = span();
    this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const after = span();
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (before.apart > 0) {
      this.viewport.zoomAt(after.apart / before.apart, before.x - rect.left - rect.width / 2, before.y - rect.top - rect.height / 2, performance.now());
      // Under the fingers there is nothing to ease.
      this.viewport.follow();
    }
    this.viewport.panPixels(after.x - before.x, after.y - before.y);
  }

  private readonly onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 && e.button !== 1) return;
    if (e.pointerType === 'touch') {
      // The first finger starts afresh: one that was lifted elsewhere must not linger.
      if (e.isPrimary) this.fingers.clear();
      this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.renderer.domElement.setPointerCapture(e.pointerId);
      if (this.fingers.size > 1) {
        this.dragging = false;
        return;
      }
    }
    this.dragging = true;
    this.dragDistance = 0;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.renderer.domElement.setPointerCapture(e.pointerId);
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    if (this.fingers.size > 1 && this.fingers.has(e.pointerId)) return this.pinch(e);
    if (!this.dragging) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.dragDistance += Math.abs(dx) + Math.abs(dy);
    this.viewport.panPixels(dx, dy);
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    this.fingers.delete(e.pointerId);
    if (!this.dragging) return;
    this.dragging = false;
    const el = this.renderer.domElement;
    if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
    if (e.type === 'pointerup' && e.button === 0 && this.dragDistance < 5) {
      const rect = el.getBoundingClientRect();
      this.onClick?.(e.clientX - rect.left, e.clientY - rect.top);
    }
  };

  private readonly onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const rect = this.renderer.domElement.getBoundingClientRect();
    const px = e.clientX - rect.left - rect.width * 0.5;
    const py = e.clientY - rect.top - rect.height * 0.5;
    this.viewport.zoomAt(Math.exp(-e.deltaY * 0.0014), px, py, performance.now());
  };

  private bindEvents(): void {
    const el = this.renderer.domElement;
    el.addEventListener('webglcontextlost', this.onContextLost);
    el.addEventListener('webglcontextrestored', this.onContextRestoredEvent);
    el.addEventListener('pointerdown', this.onPointerDown);
    el.addEventListener('pointermove', this.onPointerMove);
    el.addEventListener('pointerup', this.onPointerUp);
    el.addEventListener('pointercancel', this.onPointerUp);
    el.addEventListener('wheel', this.onWheel, { passive: false });
  }

  private unbindEvents(): void {
    const el = this.renderer.domElement;
    el.removeEventListener('webglcontextlost', this.onContextLost);
    el.removeEventListener('webglcontextrestored', this.onContextRestoredEvent);
    el.removeEventListener('pointerdown', this.onPointerDown);
    el.removeEventListener('pointermove', this.onPointerMove);
    el.removeEventListener('pointerup', this.onPointerUp);
    el.removeEventListener('pointercancel', this.onPointerUp);
    el.removeEventListener('wheel', this.onWheel);
  }

  setBounds(bounds: OfficeBounds): void {
    this.bounds = bounds;
  }

  setQuality(config: QualityConfig): void {
    this.quality = config;
    this.resize();
    // The number of lights may differ, which changes the shaders.
    this.invalidateStatic('quality-change', true);
  }

  /** Tone of the finished picture: exposure, and a lift of the darks. Takes effect with the next redraw. */
  setDevelop(exposure: number, lift: number): void {
    this.developMat.uniforms['uExposure']!.value = exposure;
    this.developMat.uniforms['uLift']!.value = lift;
  }

  /**
   * Starts a new static picture; the present one stays on screen until it is complete.
   * `view` is the camera to jump to at that moment, `onSwap` runs right after the swap.
   */
  invalidateStatic(
    reason = 'manual',
    shadersChanged = false,
    view: ViewState | null = null,
    onSwap?: () => void,
  ): void {
    if (view) this.pendingView = view;
    if (onSwap) this.swapCallbacks.push(onSwap);
    this.needsWarmUp ||= shadersChanged;
    this.pendingInvalidation = reason;
    this.staticStale = true;
    if (!this.hasOffice) return;
    if (shadersChanged) this.warmTasks = null;
    this.phase = this.needsWarmUp ? 'warm' : 'passes';
    this.passCursor = 0;
    this.bakeStartMs = 0;
    this.accumValid = false;
  }

  private staticStale = true;
  /** The picture on screen is a zoom's first pass only. */
  private rough = false;

  /** The static scene now holds the office of `setOffice`, or (false) it is being replaced. */
  setOfficeLoaded(loaded: boolean): void {
    this.hasOffice = loaded;
    if (!loaded) this.phase = 'idle';
    else if (this.staticStale) this.invalidateStatic(this.pendingInvalidation);
    else if (this.needsWarmUp) this.phase = 'warm';
  }

  /** The static scene got new materials, but its picture is up to date. */
  needWarmUp(): void {
    this.needsWarmUp = true;
    this.warmTasks = null;
  }

  get isPictureCurrent(): boolean {
    return this.frontReady && !this.staticStale;
  }

  /** Size and density of the next picture, for its cache key. */
  get pictureSize(): { width: number; height: number; dpr: number } {
    return { width: this.staticW, height: this.staticH, dpr: this.dpr };
  }

  get hasPicture(): boolean {
    return this.frontReady;
  }

  get pictureView(): ViewState {
    return this.front?.view ?? this.viewport.now;
  }

  setGlow(mode: GlowMode): void {
    const bakedChanges = (mode === 'off') !== (this.glow === 'off');
    this.glow = mode;
    this.viewDirty = true;
    if (mode !== 'full') this.disposeGlowTargets();
    // A redraw in progress picks the new value up when it develops.
    if (!bakedChanges || this.phase !== 'idle' || !this.frontReady) return;
    if (this.accumValid) {
      this.pendingInvalidation = 'glow';
      this.bakeStartMs = 0;
      this.passCursor = this.quality.staticPasses;
      this.phase = 'passes';
    } else {
      this.invalidateStatic('glow');
    }
  }

  resize(): void {
    const rect = this.container.getBoundingClientRect();
    const w = Math.max(1, Math.floor(rect.width || this.container.clientWidth || 1280));
    const h = Math.max(1, Math.floor(rect.height || this.container.clientHeight || 720));
    const dpr = Math.min(this.quality.maxDpr, Math.max(1, window.devicePixelRatio || 1));
    const liveW = Math.max(1, Math.round(w * dpr));
    const liveH = Math.max(1, Math.round(h * dpr));
    const staticW = liveW + 2 * Math.round(liveW * this.quality.margin);
    const staticH = liveH + 2 * Math.round(liveH * this.quality.margin);
    const canvasChanged = w !== this.cssW || h !== this.cssH || dpr !== this.dpr;
    if (!canvasChanged && this.accum && staticW === this.staticW && staticH === this.staticH) return;

    this.cssW = w;
    this.cssH = h;
    this.dpr = dpr;
    this.liveW = liveW;
    this.liveH = liveH;
    if (canvasChanged) {
      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(w, h, false);
      this.viewport.resize(w, h);
      this.viewDirty = true;
    }
    this.staticW = staticW;
    this.staticH = staticH;
    this.allocateWorkTargets();
    this.invalidateStatic('resize');
  }

  private hdrTarget(w: number, h: number, depthTexture: boolean, depth = true): WebGLRenderTarget {
    return new WebGLRenderTarget(w, h, {
      type: HalfFloatType,
      colorSpace: LinearSRGBColorSpace,
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      depthBuffer: depth,
      stencilBuffer: false,
      ...(depthTexture ? { depthTexture: this.depthTexture(w, h) } : {}),
    });
  }

  private depthTexture(w: number, h: number): DepthTexture {
    const tex = new DepthTexture(w, h, UnsignedIntType);
    tex.format = DepthFormat;
    tex.minFilter = NearestFilter;
    tex.magFilter = NearestFilter;
    return tex;
  }

  /** Targets of the next picture. The picture on screen keeps its own size until the swap. */
  private allocateWorkTargets(): void {
    this.disposeWorkTargets();
    this.accum = this.hdrTarget(this.staticW, this.staticH, true);
    this.pass = this.hdrTarget(this.staticW, this.staticH, false);
    const bw = Math.max(2, this.staticW >> 1);
    const bh = Math.max(2, this.staticH >> 1);
    this.bloomA = this.hdrTarget(bw, bh, false, false);
    this.bloomB = this.hdrTarget(bw, bh, false, false);
  }

  private createPicture(): Picture {
    return {
      target: new WebGLRenderTarget(this.staticW, this.staticH, {
        type: UnsignedByteType,
        colorSpace: NoColorSpace,
        minFilter: LinearFilter,
        magFilter: LinearFilter,
        depthBuffer: true,
        stencilBuffer: false,
        depthTexture: this.depthTexture(this.staticW, this.staticH),
      }),
      camera: new OrthographicCamera(-1, 1, 1, -1, CAM_NEAR, CAM_FAR),
      view: { ...this.viewport.now },
    };
  }

  private aimPicture(pic: Picture, view: ViewState): void {
    pic.view = { ...view };
    const { liveW, liveH } = this;
    this.viewport.applyTo(pic.camera, view, this.staticW / liveW, this.staticH / liveH);
  }

  private disposeTarget(rt: WebGLRenderTarget | null | undefined): void {
    rt?.depthTexture?.dispose();
    rt?.dispose();
  }

  private disposeWorkTargets(): void {
    for (const rt of [this.accum, this.pass, this.bloomA, this.bloomB]) this.disposeTarget(rt);
    this.accum = this.pass = this.bloomA = this.bloomB = null;
  }

  private disposeTargets(): void {
    this.disposeWorkTargets();
    this.disposeGlowTargets();
    for (const rt of [this.front?.target, this.back?.target, this.agentShadowTarget]) {
      this.disposeTarget(rt);
    }
    this.front = this.back = this.agentShadowTarget = null;
    this.frontReady = false;
  }

  private drawFullscreen(mat: ShaderMaterial, target: WebGLRenderTarget | null): void {
    this.quadMesh.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quadScene, this.quadCamera);
  }

  /** Maps the live view onto the front picture. Returns the free margin in picture widths (negative: outside). */
  private updateTransforms(): number {
    const cam = this.viewport.camera;
    const pic = this.front!.camera;
    this.invLiveVp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).invert();
    this.liveToStatic
      .multiplyMatrices(pic.projectionMatrix, pic.matrixWorldInverse)
      .multiply(this.invLiveVp);
    this.staticToLive.copy(this.liveToStatic).invert();
    const e = this.liveToStatic.elements;
    return 0.5 * (1 - Math.max(Math.abs(e[0]!) + Math.abs(e[12]!), Math.abs(e[5]!) + Math.abs(e[13]!)));
  }

  /** One slice of the static redraw. */
  private stepBake(nowMs: number): void {
    if (this.phase === 'idle' || !this.accum || !this.pass || !this.bloomA || !this.bloomB) return;
    const r = this.renderer;
    const sliceStart = performance.now();
    if (this.bakeStartMs === 0) {
      this.bakeStartMs = nowMs;
      this.bakeMaxSlice = 0;
    }

    if (this.phase === 'warm') {
      this.warmTasks ??= this.createWarmTasks();
      while (this.warmTasks.length > 0 && performance.now() - sliceStart < 8) this.warmTasks.pop()!();
      if (this.warmTasks.length === 0) {
        // Asking a program for its uniforms blocks until it is linked. The fence tells when all
        // of them are, without blocking (KHR_parallel_shader_compile is missing in Firefox).
        const gl = r.getContext() as WebGL2RenderingContext;
        this.linkFence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        this.warmTasks = null;
        this.phase = 'link';
      }
    } else if (this.phase === 'link') {
      const gl = r.getContext() as WebGL2RenderingContext;
      const linked = !this.linkFence || gl.getSyncParameter(this.linkFence, gl.SYNC_STATUS) === gl.SIGNALED;
      if (linked) {
        gl.deleteSync(this.linkFence);
        this.linkFence = null;
        this.warmTasks ??= this.createUploadTasks();
        while (this.warmTasks.length > 0 && performance.now() - sliceStart < 8) this.warmTasks.pop()!();
        if (this.warmTasks.length === 0) {
          this.warmTasks = null;
          this.needsWarmUp = false;
          // After a restored picture there is nothing to draw: the shaders are ready for the first zoom.
          this.phase = this.staticStale ? 'passes' : 'idle';
        }
      }
    } else {
      this.stepPass();
    }
    r.setRenderTarget(null);
    this.bakeMaxSlice = Math.max(this.bakeMaxSlice, performance.now() - sliceStart);
  }

  private readonly warmMaterials = new Set<Material>();
  private uploaded = new WeakSet<object>();

  /** One small task per shader: the first pass would freeze the page if it had to do them all. */
  private createWarmTasks(): Array<() => void> {
    const r = this.renderer;
    const tasks: Array<() => void> = [];
    this.warmMaterials.clear();
    const queue = (scene: Scene, target: () => WebGLRenderTarget | null): void => {
      const seen = new Set<string>();
      scene.traverse((obj) => {
        const mesh = obj as Mesh;
        if (!mesh.material || Array.isArray(mesh.material)) return;
        const key = `${mesh.material.uuid}|${'isInstancedMesh' in mesh}`;
        if (seen.has(key)) return;
        seen.add(key);
        this.warmMaterials.add(mesh.material);
        tasks.push(() => {
          // Programs depend on the target they draw into.
          r.setRenderTarget(target());
          r.compile(mesh, this.viewport.camera, scene);
        });
      });
    };
    queue(this.staticScene, () => this.accum);
    for (const s of [this.liveScene, this.glassScene, this.particleScene]) queue(s, () => null);
    return tasks;
  }

  /** Textures, vertex buffers and uniform tables, one at a time; run after the shaders are linked. */
  private createUploadTasks(): Array<() => void> {
    const r = this.renderer;
    const tasks: Array<() => void> = [];
    const once = (key: object, task: () => void): void => {
      if (this.uploaded.has(key)) return;
      this.uploaded.add(key);
      tasks.push(task);
    };
    for (const tex of this.hooks.textures()) once(tex, () => r.initTexture(tex));
    this.staticScene.traverse((obj) => {
      const mesh = obj as Mesh;
      if (!mesh.isMesh) return;
      once(mesh.geometry, () => {
        // Any draw uploads the buffers; the plain material keeps it cheap.
        const { material, frustumCulled } = mesh;
        mesh.material = this.shadowMaterial;
        mesh.frustumCulled = false;
        r.setRenderTarget(this.bloomA);
        r.render(mesh, this.viewport.camera);
        mesh.material = material;
        mesh.frustumCulled = frustumCulled;
      });
    });
    for (const material of this.warmMaterials) {
      tasks.push(() => {
        const props = r.properties.get(material) as { currentProgram?: { getUniforms(): unknown } };
        props.currentProgram?.getUniforms();
      });
    }
    this.warmMaterials.clear();
    return tasks;
  }

  private stepPass(): void {
    const r = this.renderer;
    const accum = this.accum!;
    const total = this.quality.staticPasses;
    const index = this.passCursor;

    this.dropOutdatedBack();
    const pic = (this.back ??= this.createPicture());

    if (index === 0) this.aimPicture(pic, this.pendingView ?? this.viewport.goal);
    // Developing the same average again (glow switched): the camera is that of the front picture.
    if (index === total && this.accumValid && this.front) this.aimPicture(pic, this.front.view);
    if (index < total) {
      if (index > 0) {
        // R2 sequence: even cover of the pixel for any number of passes.
        const jx = ((index * 0.7548776662) % 1) - 0.5;
        const jy = ((index * 0.569840291) % 1) - 0.5;
        pic.camera.setViewOffset(this.staticW, this.staticH, jx, jy, this.staticW, this.staticH);
      }
      this.hooks.setSunPass(index, total);
      r.shadowMap.needsUpdate = true;
      r.info.reset();
      const target = index === 0 ? accum : this.pass!;
      r.setRenderTarget(target);
      r.clear(true, true, false);
      r.render(this.staticScene, pic.camera);
      if (index === 0) {
        this.metrics.staticDrawCalls = r.info.render.calls;
        this.metrics.staticTriangles = r.info.render.triangles;
      } else {
        pic.camera.clearViewOffset();
        this.accumMat.uniforms['uTex']!.value = target.texture;
        this.accumMat.uniforms['uWeight']!.value = 1 / (index + 1);
        this.drawFullscreen(this.accumMat, accum);
      }
      this.passCursor++;
      // After a zoom the first pass goes on screen at once: sharp, its shadow edges soften when the rest is in.
      if (index === 0 && total > 1 && this.pendingInvalidation === 'zoom-settled') this.preview(pic);
      return;
    }

    this.develop(pic);
    this.accumValid = true;
    this.rough = false;
    this.swapIn(pic);
    this.metrics.staticRedraws++;
    this.metrics.lastInvalidation = this.pendingInvalidation;
    this.metrics.staticBuildMs = performance.now() - this.bakeStartMs;
    this.metrics.staticMaxSliceMs = this.bakeMaxSlice;
    this.onPictureDrawn?.();
  }

  /** Puts the passes so far on screen while the bake goes on in the other picture. */
  private preview(pic: Picture): void {
    this.develop(pic);
    this.back = this.front;
    this.front = pic;
    this.rough = true;
    this.viewDirty = true;
    this.dropOutdatedBack();
    this.aimPicture((this.back ??= this.createPicture()), pic.view);
  }

  /** Bloom, ambient occlusion, tone mapping, sRGB and depth into the 8-bit picture. */
  private develop(pic: Picture): void {
    const accum = this.accum!;
    if (this.glow !== 'off') {
      this.blurBright(accum.texture, 0.9, this.bloomA!, this.bloomB!);
    }
    const u = this.developMat.uniforms;
    u['uColor']!.value = accum.texture;
    u['uDepth']!.value = accum.depthTexture;
    u['uBloom']!.value = this.bloomA!.texture;
    u['uBloomStrength']!.value = this.glow !== 'off' ? 0.3 : 0;
    u['uAo']!.value = this.quality.staticAoStrength;
    const radius = 0.34 * pic.camera.zoom * this.dpr;
    (u['uAoRadius']!.value as Vector2).set(radius / this.staticW, radius / this.staticH);
    this.drawFullscreen(this.developMat, pic.target);
  }

  private swapIn(pic: Picture): void {
    this.rough = false;
    this.back = this.front;
    this.front = pic;
    this.frontReady = true;
    this.staticStale = false;
    this.phase = 'idle';
    this.passCursor = 0;
    if (this.pendingView) this.viewport.jumpTo(this.pendingView);
    this.pendingView = null;
    this.viewDirty = true;
    if (this.metrics.firstPictureMs === 0) this.metrics.firstPictureMs = performance.now();
    for (const cb of this.swapCallbacks.splice(0)) cb();
  }

  private blurBright(src: Texture, from: number, a: WebGLRenderTarget, b: WebGLRenderTarget): void {
    this.extractMat.uniforms['uTex']!.value = src;
    this.extractMat.uniforms['uFrom']!.value = from;
    this.drawFullscreen(this.extractMat, a);
    const step = this.blurMat.uniforms['uStep']!.value as Vector2;
    this.blurMat.uniforms['uTex']!.value = a.texture;
    step.set(1 / a.width, 0);
    this.drawFullscreen(this.blurMat, b);
    this.blurMat.uniforms['uTex']!.value = b.texture;
    step.set(0, 1 / a.height);
    this.drawFullscreen(this.blurMat, a);
  }

  /** Glow 'full': the live layer again at half size in linear light, blurred and added to the canvas. */
  private renderLiveGlow(): void {
    const w = Math.max(2, this.liveW >> 1);
    const h = Math.max(2, this.liveH >> 1);
    if (this.glowTarget?.width !== w || this.glowTarget.height !== h) {
      this.disposeGlowTargets();
      this.glowTarget = this.hdrTarget(w, h, false);
      this.glowA = this.hdrTarget(Math.max(1, w >> 1), Math.max(1, h >> 1), false, false);
      this.glowB = this.hdrTarget(Math.max(1, w >> 1), Math.max(1, h >> 1), false, false);
    }
    // Black, but with the depth of the office, so hidden agents do not shine through.
    this.copyMat.uniforms['uTint']!.value = 0;
    this.drawFullscreen(this.copyMat, this.glowTarget);
    this.copyMat.uniforms['uTint']!.value = 1;
    this.renderer.render(this.liveScene, this.viewport.camera);
    this.blurBright(this.glowTarget!.texture, 0.35, this.glowA!, this.glowB!);
    this.addMat.uniforms['uTex']!.value = this.glowA!.texture;
    this.drawFullscreen(this.addMat, null);
  }

  private disposeGlowTargets(): void {
    for (const rt of [this.glowTarget, this.glowA, this.glowB]) this.disposeTarget(rt);
    this.glowTarget = this.glowA = this.glowB = null;
  }

  /** Reads the picture on screen back without waiting for the GPU. Null when it was replaced meanwhile. */
  async readPicture(): Promise<{ width: number; height: number; color: ArrayBuffer; depth: ArrayBuffer } | null> {
    const pic = this.front;
    if (!pic || this.contextLost) return null;
    const { width, height } = pic.target;
    const packed = new WebGLRenderTarget(width, height, {
      type: UnsignedByteType,
      minFilter: NearestFilter,
      magFilter: NearestFilter,
      depthBuffer: false,
    });
    try {
      this.packMat.uniforms['uDepth']!.value = pic.target.depthTexture;
      this.drawFullscreen(this.packMat, packed);
      this.renderer.setRenderTarget(null);
      const color = new Uint8Array(width * height * 4);
      const depth = new Uint8Array(width * height * 4);
      const r = this.renderer;
      await r.readRenderTargetPixelsAsync(pic.target, 0, 0, width, height, color);
      if (this.front !== pic || this.contextLost) return null;
      await r.readRenderTargetPixelsAsync(packed, 0, 0, width, height, depth);
      return { width, height, color: color.buffer, depth: depth.buffer };
    } finally {
      packed.dispose();
    }
  }

  /** Shows a stored picture; false when the canvas has another size by now. */
  restorePicture(
    data: { width: number; height: number; color: ArrayBuffer; depth: ArrayBuffer },
    view: ViewState,
  ): boolean {
    if (this.contextLost || data.width !== this.staticW || data.height !== this.staticH) return false;
    const textures = [data.color, data.depth].map((buf) => {
      const tex = new DataTexture(new Uint8Array(buf), data.width, data.height, RGBAFormat, UnsignedByteType);
      tex.minFilter = tex.magFilter = NearestFilter;
      tex.needsUpdate = true;
      return tex;
    });
    this.dropOutdatedBack();
    const pic = (this.back ??= this.createPicture());
    this.aimPicture(pic, view);
    this.restoreMat.uniforms['uColor']!.value = textures[0];
    this.restoreMat.uniforms['uPacked']!.value = textures[1];
    this.drawFullscreen(this.restoreMat, pic.target);
    this.renderer.setRenderTarget(null);
    for (const t of textures) t.dispose();
    this.accumValid = false;
    this.pendingView = view;
    this.swapIn(pic);
    return true;
  }

  private dropOutdatedBack(): void {
    if (this.back && (this.back.target.width !== this.staticW || this.back.target.height !== this.staticH)) {
      this.disposeTarget(this.back.target);
      this.back = null;
    }
  }

  private renderAgentShadowMap(sunDir: Vector3): void {
    if (!this.agentShadowTarget) {
      this.agentShadowTarget = new WebGLRenderTarget(1024, 1024, {
        minFilter: NearestFilter,
        magFilter: NearestFilter,
        depthBuffer: true,
        depthTexture: this.depthTexture(1024, 1024),
      });
    }
    const b = this.bounds;
    const cx = (b.minX + b.maxX) * 0.5;
    const cz = (b.minZ + b.maxZ) * 0.5;
    const span = Math.max(b.maxX - b.minX, b.maxZ - b.minZ) * 0.72 + 2.5;
    const cam = this.shadowCamera;
    cam.left = cam.bottom = -span;
    cam.right = cam.top = span;
    cam.position.set(cx, 0.7, cz).addScaledVector(sunDir, 32);
    cam.lookAt(cx, 0.7, cz);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);
    this.agentShadowMatrix.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);

    this.renderer.setRenderTarget(this.agentShadowTarget);
    this.renderer.clear(true, true, false);
    this.liveScene.overrideMaterial = this.shadowMaterial;
    this.renderer.render(this.liveScene, cam);
    this.liveScene.overrideMaterial = null;
  }

  isStaticBusy(): boolean {
    return this.phase !== 'idle';
  }

  /** The view differs from the last drawn frame (pan, zoom, resize or a new picture). */
  isViewDirty(nowMs: number): boolean {
    const { now } = this.viewport;
    const last = this.lastView;
    return (
      this.viewDirty ||
      now.x !== last.x ||
      now.z !== last.z ||
      now.zoom !== last.zoom ||
      this.viewport.goal.x !== now.x ||
      this.viewport.goal.z !== now.z ||
      this.viewport.isZoomActive(nowMs) ||
      this.wasZooming
    );
  }

  renderFrame(dt: number, nowMs: number, sunDir: Vector3): void {
    if (this.contextLost) return;
    const cpuStart = performance.now();

    this.viewport.update(dt);
    const zooming = this.viewport.isZoomActive(nowMs);
    this.wasZooming = zooming;
    const resting = this.viewport.isZoomResting(nowMs);
    // More zooming makes a bake for the old zoom worthless.
    if (!resting && this.pendingInvalidation === 'zoom-settled' && this.isStaticBusy()) this.phase = 'idle';
    // The new picture is aimed at where the camera is going, so it starts before the camera arrives.
    if (resting && this.front && !this.isStaticBusy() && (this.rough || this.front.view.zoom !== this.viewport.goal.zoom)) {
      this.invalidateStatic('zoom-settled');
    }

    const baking = this.isStaticBusy();
    this.stepBake(nowMs);
    if (!this.front || !this.frontReady) return;

    const margin = this.updateTransforms();
    // Start before the margin is used up, so the new picture is ready in time.
    if (!zooming && !this.isStaticBusy() && this.hasOffice && margin < this.quality.margin * 0.12) {
      this.invalidateStatic('pan-margin');
    }

    const r = this.renderer;
    r.info.reset();
    this.gpuTimer.begin();

    const u = this.copyMat.uniforms;
    if (this.agentShadows !== 'AGENT_SHADOWS' in this.copyMat.defines) {
      if (this.agentShadows) this.copyMat.defines['AGENT_SHADOWS'] = 1;
      else delete this.copyMat.defines['AGENT_SHADOWS'];
      this.copyMat.needsUpdate = true;
    }
    if (this.agentShadows) {
      this.renderAgentShadowMap(sunDir);
      u['uShadowMap']!.value = this.agentShadowTarget!.depthTexture;
      (u['uInvLiveVp']!.value as Matrix4).copy(this.invLiveVp);
      (u['uShadowVp']!.value as Matrix4).copy(this.agentShadowMatrix);
    }

    const l2s = this.liveToStatic.elements;
    const s2l = this.staticToLive.elements;
    u['uColor']!.value = this.front.target.texture;
    u['uDepth']!.value = this.front.target.depthTexture;
    (u['uUvScale']!.value as Vector2).set(l2s[0]!, l2s[5]!);
    (u['uUvOffset']!.value as Vector2).set(l2s[12]!, l2s[13]!);
    (u['uZ']!.value as Vector2).set(s2l[10]!, s2l[14]!);
    r.setRenderTarget(null);
    r.clear(true, true, false);
    this.drawFullscreen(this.copyMat, null);

    r.render(this.liveScene, this.viewport.camera);
    if (this.propScene.children.length > 0) r.render(this.propScene, this.viewport.camera);
    if (this.glassScene.children.length > 0) r.render(this.glassScene, this.viewport.camera);
    if (this.particles) r.render(this.particleScene, this.viewport.camera);
    if (this.glow === 'full') this.renderLiveGlow();

    this.gpuTimer.end();
    const { x, z, zoom } = this.viewport.now;
    this.lastView.x = x;
    this.lastView.z = z;
    this.lastView.zoom = zoom;
    this.viewDirty = false;

    const m = this.metrics;
    if (!baking) {
      const ms = performance.now() - cpuStart;
      m.cpuMs = m.cpuMs === 0 ? ms : m.cpuMs * 0.85 + ms * 0.15;
    }
    m.gpuMs = this.gpuTimer.gpuMs;
    m.drawCalls = r.info.render.calls;
    m.triangles = r.info.render.triangles;
  }

  projectToScreen(x: number, y: number, z: number): { x: number; y: number } {
    const v = this.projected.set(x, y, z).project(this.viewport.camera);
    return { x: (v.x * 0.5 + 0.5) * this.cssW, y: (-v.y * 0.5 + 0.5) * this.cssH };
  }

  dispose(): void {
    this.unbindEvents();
    this.gpuTimer.dispose();
    this.disposeTargets();
    this.quadMesh.geometry.dispose();
    for (const m of [
      this.copyMat,
      this.accumMat,
      this.extractMat,
      this.blurMat,
      this.developMat,
      this.addMat,
      this.packMat,
      this.restoreMat,
      this.shadowMaterial,
    ]) {
      m.dispose();
    }
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
