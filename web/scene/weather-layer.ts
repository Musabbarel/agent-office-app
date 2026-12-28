// Rain, snow and fog outside the building: a live layer of at most two draw calls, placed on the
// screen and cut away wherever the line of sight meets the office box.
import {
  Color,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Matrix4,
  Mesh,
  type OrthographicCamera,
  PlaneGeometry,
  ShaderMaterial,
  Vector2,
  Vector3,
  type WebGLRenderer,
} from 'three';
import type { Weather } from '../weather.ts';
import type { OfficeBounds } from './types.ts';

const DROPS = 1400;
/** Height of the walls. */
const ROOM_HEIGHT = 3.75;

/** Metres the line of sight through a pixel passes beside the office box; 0 or less meets it. */
const OUTSIDE = `
  uniform mat4 uInvVp;
  uniform vec2 uSize;
  uniform vec3 uMin;
  uniform vec3 uMax;
  float outside(out vec3 near, out vec3 dir) {
    vec2 ndc = gl_FragCoord.xy / uSize * 2.0 - 1.0;
    near = (uInvVp * vec4(ndc, -1.0, 1.0)).xyz;
    dir = normalize((uInvVp * vec4(ndc, 1.0, 1.0)).xyz - near);
    vec3 centre = (uMin + uMax) * 0.5;
    float t = dot(centre - near, dir);
    float gap = 1e3;
    // Three steps toward the closest point of the line to the box are plenty for a soft edge.
    for (int i = 0; i < 4; i++) {
      vec3 p = near + dir * t;
      vec3 q = clamp(p, uMin, uMax);
      gap = length(p - q);
      t = dot(q - near, dir);
    }
    vec3 a = (uMin - near) / dir;
    vec3 b = (uMax - near) / dir;
    vec3 lo = min(a, b);
    vec3 hi = max(a, b);
    return max(lo.x, max(lo.y, lo.z)) <= min(hi.x, min(hi.y, hi.z)) ? 0.0 : gap;
  }
`;

const DROP_VERTEX = `
  attribute vec3 aSeed;
  uniform float uTime;
  uniform float uSnow;
  uniform vec2 uSize;
  uniform float uPixel;
  varying vec2 vUv;
  void main() {
    vUv = vec2(position.x * 2.0, position.y * 2.0);
    float near = aSeed.z;
    // Screen heights per second: rain falls fast, snow drifts.
    float speed = mix(0.85, 0.06, uSnow) * (0.65 + 0.7 * near);
    float fall = fract(aSeed.y + uTime * speed);
    float x = aSeed.x * 1.2 - 0.1 - fall * mix(0.1, 0.0, uSnow) + uSnow * 0.012 * sin(uTime * 0.9 + aSeed.y * 40.0);
    vec2 centre = vec2(fract(x), 1.05 - fall * 1.1) * uSize;
    vec2 half_ = mix(vec2(0.7, 9.0), vec2(2.2), uSnow) * (0.6 + 0.8 * near) * uPixel;
    vec2 corner = position.xy * 2.0 * half_;
    corner.x += corner.y * mix(0.09, 0.0, uSnow);
    gl_Position = vec4((centre + corner) / uSize * 2.0 - 1.0, 0.0, 1.0);
  }
`;

const DROP_FRAGMENT = `
  uniform vec3 uColor;
  uniform float uSnow;
  varying vec2 vUv;
  ${OUTSIDE}
  void main() {
    vec3 near, dir;
    if (outside(near, dir) <= 0.0) discard;
    float shape = uSnow > 0.5 ? smoothstep(1.0, 0.35, length(vUv)) : (1.0 - abs(vUv.x)) * smoothstep(-1.0, 0.6, vUv.y);
    gl_FragColor = vec4(uColor, shape * mix(0.42, 0.85, uSnow));
    #include <colorspace_fragment>
  }
`;

const FOG_VERTEX = `
  void main() { gl_Position = vec4(position.xy * 2.0, 0.0, 1.0); }
`;

const FOG_FRAGMENT = `
  uniform vec3 uColor;
  uniform float uTime;
  uniform float uFog;
  ${OUTSIDE}
  float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = smoothstep(0.0, 1.0, fract(p));
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
  }
  void main() {
    vec3 near, dir;
    float gap = outside(near, dir);
    if (gap <= 0.0) discard;
    // Banks lie a storey below the office and stay with the ground when the view moves.
    vec2 ground = (near + dir * ((-4.0 - near.y) / dir.y)).xz;
    float bank = noise(ground / 9.0 + vec2(uTime * 0.09, uTime * 0.03)) * 0.65 + noise(ground / 3.5 - vec2(uTime * 0.13, 0.0)) * 0.35;
    float alpha = uFog * (0.22 + 0.55 * smoothstep(0.3, 0.8, bank)) * smoothstep(0.0, 2.5, gap);
    gl_FragColor = vec4(uColor, alpha);
    #include <colorspace_fragment>
  }
`;

export class WeatherLayer {
  readonly group = new Group();
  private readonly uniforms = {
    uTime: { value: 0 },
    uSnow: { value: 0 },
    uFog: { value: 0 },
    uPixel: { value: 1 },
    uSize: { value: new Vector2(1, 1) },
    uInvVp: { value: new Matrix4() },
    uMin: { value: new Vector3() },
    uMax: { value: new Vector3(14, ROOM_HEIGHT, 11) },
    uColor: { value: new Color() },
  };
  private readonly fogColor = { value: new Color() };
  private readonly drops: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly fog: Mesh<PlaneGeometry, ShaderMaterial>;
  private weather: Weather = { kind: 'clear', cloud: 0, rain: 0, snow: 0, fog: 0 };
  private enabled = true;
  private still = false;

  constructor() {
    this.group.name = 'live_weather';
    const quad = new PlaneGeometry(1, 1);
    const geometry = new InstancedBufferGeometry();
    geometry.setIndex(quad.index);
    geometry.setAttribute('position', quad.getAttribute('position'));
    // A fixed scatter (R3 sequence): even, without a random generator.
    const seeds = Float32Array.from({ length: DROPS * 3 }, (_, i) => ((Math.floor(i / 3) + 1) * [0.8191725, 0.6710436, 0.5497005][i % 3]!) % 1);
    geometry.setAttribute('aSeed', new InstancedBufferAttribute(seeds, 3));
    const material = (vertexShader: string, fragmentShader: string, uniforms: object): ShaderMaterial =>
      new ShaderMaterial({
        transparent: true,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        uniforms: uniforms as ShaderMaterial['uniforms'],
        vertexShader,
        fragmentShader,
      });
    this.drops = new Mesh(geometry, material(DROP_VERTEX, DROP_FRAGMENT, this.uniforms));
    this.fog = new Mesh(new PlaneGeometry(1, 1), material(FOG_VERTEX, FOG_FRAGMENT, { ...this.uniforms, uColor: this.fogColor }));
    this.fog.renderOrder = 29;
    this.drops.renderOrder = 30;
    for (const mesh of [this.fog, this.drops]) {
      mesh.frustumCulled = false;
      mesh.onBeforeRender = (renderer: WebGLRenderer, _scene, camera) => {
        const cam = camera as OrthographicCamera;
        this.uniforms.uInvVp.value.multiplyMatrices(cam.matrixWorld, cam.projectionMatrixInverse);
        renderer.getDrawingBufferSize(this.uniforms.uSize.value);
        this.uniforms.uPixel.value = renderer.getPixelRatio();
      };
    }
    this.group.add(this.fog, this.drops);
    this.show();
  }

  setBounds({ minX, minZ, maxX, maxZ }: OfficeBounds): void {
    this.uniforms.uMin.value.set(minX - 0.25, -0.15, minZ - 0.25);
    this.uniforms.uMax.value.set(maxX + 0.25, ROOM_HEIGHT, maxZ + 0.25);
  }

  /** `sky` is the background colour of the light: rain and fog take its brightness. */
  set(weather: Weather, sky: string): void {
    this.weather = weather;
    this.uniforms.uSnow.value = weather.snow > weather.rain ? 1 : 0;
    this.uniforms.uFog.value = weather.fog;
    this.uniforms.uColor.value.set(sky).lerp(new Color('#e8eefc'), weather.snow > weather.rain ? 0.85 : 0.55);
    this.fogColor.value.set(sky).lerp(new Color('#d8d4e0'), 0.35);
    this.show();
  }

  /** The "Smoke and dust" setting. */
  setEnabled(on: boolean): void {
    this.enabled = on;
    this.show();
  }

  /** Reduced motion: what falls hangs in the air. */
  setStill(still: boolean): void {
    this.still = still;
  }

  /** Frames per second the layer asks for; 0 when nothing of it moves. */
  fps(): number {
    if (this.still || !this.group.visible) return 0;
    return this.weather.rain > 0 ? 20 : this.weather.snow > 0 ? 15 : 8;
  }

  update(dt: number): void {
    // Wrapped, so the shader keeps its precision; the jump once an hour goes unnoticed.
    if (!this.still) this.uniforms.uTime.value = (this.uniforms.uTime.value + dt) % 3600;
  }

  private show(): void {
    const falling = Math.max(this.weather.rain, this.weather.snow);
    this.drops.geometry.instanceCount = Math.round(DROPS * falling);
    this.drops.visible = falling > 0;
    this.fog.visible = this.weather.fog > 0;
    this.group.visible = this.enabled && (this.drops.visible || this.fog.visible);
  }

  dispose(): void {
    for (const mesh of [this.drops, this.fog]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.group.clear();
  }
}
