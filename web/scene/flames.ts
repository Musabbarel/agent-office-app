// Flames and smoke above overheated agents (docs/extras.md 2): one draw for all flames, one for all
// smoke. Both are flat shapes facing the camera, drawn and animated in the shaders.
import {
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
  Color,
} from 'three';

export interface Burning {
  id: string;
  x: number;
  /** Top of the head. */
  y: number;
  z: number;
  size: 'small' | 'big';
}

/** Height of the flame in metres on screen; the body is about 1.1 m. */
export const FLAME_HEIGHT = { small: 0.36, big: 0.68 } as const;
/** World metres to raise an agent's label so that it stays above the flame. */
export const LABEL_LIFT = { small: 0.36, big: 0.76 } as const;

// shortcut: more burning agents than this get no flame; raise it if an office ever holds that many.
const MAX = 64;
const PUFFS = 4;

/** Places a quad corner (metres on screen) around an instance's world position. */
const BILLBOARD = `
  attribute vec3 aAt;
  attribute vec4 aInfo; // height, seed, lean x, lean z
  uniform float uTime;
  varying vec2 vUv;
  vec4 place(vec2 offset, float bend) {
    vec4 mv = viewMatrix * vec4(aAt, 1.0);
    // The lean is a world direction; only its sideways part shows.
    offset.x += (viewMatrix * vec4(aInfo.z, 0.0, aInfo.w, 0.0)).x * bend;
    mv.xy += offset;
    mv.z += 0.5; // toward the camera (no size change), so the own head does not cut off the foot
    return projectionMatrix * mv;
  }
`;

const FLAME_VERTEX = `
  ${BILLBOARD}
  varying float vTime;
  void main() {
    vUv = vec2(position.x * 2.0, position.y); // x -1..1, y 0..1
    vTime = uTime + aInfo.y * 17.0;
    float h = aInfo.x;
    float flicker = 1.0 + 0.07 * sin(vTime * 9.0) + 0.05 * sin(vTime * 14.3);
    vec2 offset = vec2(position.x * h * 0.9, position.y * h * flicker);
    gl_Position = place(offset, position.y * position.y * h * 0.75);
  }
`;

const FLAME_FRAGMENT = `
  uniform vec3 uEdge;
  uniform vec3 uOuter;
  uniform vec3 uCore;
  varying vec2 vUv;
  varying float vTime;
  // Below 0 inside a drop with a round foot at y = base and a swaying tip.
  float drop(vec2 p, float base, float height, float width, float sway) {
    float t = (p.y - base) / height;
    if (t < 0.0 || t > 1.0) return 1.0;
    float half_ = t < 0.3 ? sqrt(max(0.0, 1.0 - pow((0.3 - t) / 0.3, 2.0))) : pow((1.0 - t) / 0.7, 1.15);
    return abs(p.x - sway * t * t) - width * half_;
  }
  void main() {
    vec2 p = vUv;
    p.x += 0.09 * sin(vTime * 8.0 - p.y * 7.0) * p.y;
    float d = drop(p, 0.02, 0.96, 0.66, 0.22 * sin(vTime * 5.3));
    d = min(d, drop(p - vec2(-0.45, 0.0), 0.08, 0.58 + 0.08 * sin(vTime * 7.1), 0.3, -0.24));
    d = min(d, drop(p - vec2(0.45, 0.0), 0.08, 0.5 + 0.08 * sin(vTime * 6.2 + 2.0), 0.28, 0.24));
    float core = drop(p, 0.09, 0.56 + 0.05 * sin(vTime * 11.0), 0.4, 0.12 * sin(vTime * 6.7));
    float soft = fwidth(d) + 0.001;
    float alpha = 1.0 - smoothstep(-soft, soft, d);
    if (alpha <= 0.01) discard;
    // A darker rim keeps the shape readable against a bright wall.
    vec3 colour = mix(uOuter, uEdge, smoothstep(-0.12 - soft, -0.12 + soft, d));
    colour = mix(uCore, colour, smoothstep(-soft, soft, core));
    gl_FragColor = vec4(colour, alpha);
    #include <colorspace_fragment>
  }
`;

const SMOKE_VERTEX = `
  ${BILLBOARD}
  attribute float aPuff;
  varying float vFade;
  void main() {
    vUv = vec2(position.x * 2.0, position.y * 2.0 - 1.0);
    float u = fract(uTime * 0.32 + aPuff / ${PUFFS}.0 + aInfo.y);
    float radius = 0.09 + 0.12 * u;
    vec2 centre = vec2(sin(u * 5.0 + aPuff * 2.4 + aInfo.y * 6.0) * 0.1, aInfo.x * 0.8 + u * 0.75);
    vFade = smoothstep(0.0, 0.15, u) * (1.0 - u);
    gl_Position = place(centre + (position.xy - vec2(0.0, 0.5)) * radius * 2.0, u * 0.4);
  }
`;

const SMOKE_FRAGMENT = `
  uniform vec3 uSmoke;
  varying vec2 vUv;
  varying float vFade;
  void main() {
    float alpha = smoothstep(1.0, 0.55, length(vUv)) * vFade * 0.95;
    if (alpha <= 0.01) discard;
    // Lit from above, so it shows on light and dark backgrounds alike.
    gl_FragColor = vec4(uSmoke * (0.8 + 0.35 * vUv.y), alpha);
    #include <colorspace_fragment>
  }
`;

const seedOf = (id: string): number => {
  let h = 0;
  for (const c of id) h = (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0;
  return (h % 997) / 997;
};

interface Fire {
  x: number;
  z: number;
  /** Where the flame bends now, and where to. Length 0..1, pointing against the walk. */
  lean: [number, number];
  target: [number, number];
  /** Moved since the last update. */
  fresh: boolean;
}

function instanced(instances: number, attributes: Record<string, [Float32Array, number]>): InstancedBufferGeometry {
  const quad = new PlaneGeometry(1, 1).translate(0, 0.5, 0);
  const geometry = new InstancedBufferGeometry();
  geometry.setIndex(quad.index);
  geometry.setAttribute('position', quad.getAttribute('position'));
  for (const [name, [array, size]] of Object.entries(attributes)) {
    geometry.setAttribute(name, new InstancedBufferAttribute(array, size));
  }
  geometry.instanceCount = instances;
  return geometry;
}

export class FlameLayer {
  readonly group = new Group();
  private readonly time = { value: 0 };
  private readonly at = new Float32Array(MAX * 3);
  private readonly info = new Float32Array(MAX * 4);
  private readonly smokeAt = new Float32Array(MAX * PUFFS * 3);
  private readonly smokeInfo = new Float32Array(MAX * PUFFS * 4);
  private readonly flames: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly smoke: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private list: readonly Burning[] = [];
  private readonly fires = new Map<string, Fire>();
  private signature = '';
  private smokeOn = true;
  private still = false;

  constructor() {
    this.group.name = 'live_flames';
    const puffs = Float32Array.from({ length: MAX * PUFFS }, (_, i) => i % PUFFS);
    const material = (vertexShader: string, fragmentShader: string, colours: Record<string, string>): ShaderMaterial =>
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        uniforms: {
          uTime: this.time,
          ...Object.fromEntries(Object.entries(colours).map(([k, v]) => [k, { value: new Color(v) }])),
        },
        vertexShader,
        fragmentShader,
      });
    this.flames = new Mesh(
      instanced(0, { aAt: [this.at, 3], aInfo: [this.info, 4] }),
      material(FLAME_VERTEX, FLAME_FRAGMENT, { uEdge: '#d8300f', uOuter: '#ff8a10', uCore: '#ffe64a' }),
    );
    this.smoke = new Mesh(
      instanced(0, { aAt: [this.smokeAt, 3], aInfo: [this.smokeInfo, 4], aPuff: [puffs, 1] }),
      material(SMOKE_VERTEX, SMOKE_FRAGMENT, { uSmoke: '#8b8593' }),
    );
    this.smoke.renderOrder = 4;
    this.flames.renderOrder = 5;
    for (const mesh of [this.smoke, this.flames]) {
      mesh.frustumCulled = false;
      mesh.visible = false;
    }
    this.group.add(this.smoke, this.flames);
  }

  /** The burning agents of the floor on show. Returns true when something visible changed. */
  set(list: readonly Burning[]): boolean {
    const signature = list.map((b) => [b.id, b.x, b.y, b.z, b.size].join('|')).join('\n');
    if (signature === this.signature) return false;
    this.signature = signature;
    this.list = list.slice(0, MAX);
    const seen = new Set<string>();
    for (const b of this.list) {
      seen.add(b.id);
      const fire = this.fires.get(b.id);
      if (!fire) {
        this.fires.set(b.id, { x: b.x, z: b.z, lean: [0, 0], target: [0, 0], fresh: false });
        continue;
      }
      const dx = b.x - fire.x;
      const dz = b.z - fire.z;
      const moved = Math.hypot(dx, dz);
      // A change of seat or floor is not a walk.
      if (moved > 0.002 && moved < 0.5 && !this.still) {
        fire.target = [-dx / moved, -dz / moved];
        fire.fresh = true;
      }
      fire.x = b.x;
      fire.z = b.z;
    }
    for (const id of this.fires.keys()) if (!seen.has(id)) this.fires.delete(id);
    this.write();
    return true;
  }

  setSmoke(on: boolean): void {
    this.smokeOn = on;
    this.write();
  }

  /** Reduced motion: flames and smoke hold still. */
  setStill(still: boolean): void {
    this.still = still;
    if (!still) return;
    this.time.value = 0;
    for (const fire of this.fires.values()) {
      fire.lean = [0, 0];
      fire.target = [0, 0];
    }
    this.write();
  }

  /**
   * True only while a flame is still bending or straightening. The flicker alone does not count: it
   * runs at whatever rate the seated agents are drawn at.
   */
  hasMoving(): boolean {
    for (const f of this.fires.values()) {
      if (f.lean[0] || f.lean[1] || f.target[0] || f.target[1]) return true;
    }
    return false;
  }

  update(dt: number): void {
    if (this.still || !this.list.length) return;
    this.time.value += dt;
    if (!this.hasMoving()) return;
    const ease = 1 - Math.exp(-6 * dt);
    for (const f of this.fires.values()) {
      if (!f.fresh) f.target = [0, 0];
      f.fresh = false;
      for (const k of [0, 1] as const) {
        f.lean[k] += (f.target[k] - f.lean[k]) * ease;
        if (!f.target[k] && Math.abs(f.lean[k]) < 0.007) f.lean[k] = 0;
      }
    }
    this.write();
  }

  private write(): void {
    let smoking = 0;
    this.list.forEach((b, i) => {
      const fire = this.fires.get(b.id)!;
      const info = [FLAME_HEIGHT[b.size], seedOf(b.id), ...fire.lean];
      this.at.set([b.x, b.y, b.z], i * 3);
      this.info.set(info, i * 4);
      if (b.size !== 'big') return;
      for (let p = 0; p < PUFFS; p++, smoking++) {
        this.smokeAt.set([b.x, b.y, b.z], smoking * 3);
        this.smokeInfo.set(info, smoking * 4);
      }
    });
    for (const [mesh, count] of [[this.flames, this.list.length], [this.smoke, this.smokeOn ? smoking : 0]] as const) {
      mesh.geometry.instanceCount = count;
      mesh.visible = count > 0;
      mesh.geometry.getAttribute('aAt').needsUpdate = true;
      mesh.geometry.getAttribute('aInfo').needsUpdate = true;
    }
  }

  dispose(): void {
    for (const mesh of [this.flames, this.smoke]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.group.clear();
  }
}
