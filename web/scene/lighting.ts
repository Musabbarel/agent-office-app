import {
  BoxGeometry,
  BufferGeometry,
  DirectionalLight,
  DoubleSide,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  PMREMGenerator,
  PointLight,
  Scene,
  Vector3,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { QualityConfig } from './quality.ts';
import type { LampPoint, OfficeBounds } from './types.ts';

// Evening sun vector matching tools/blender/test_office.py Euler(54, 0, 150) converted to glTF Y-up.
const BASE_SUN_DIR = new Vector3(0.405, 0.588, -0.701).normalize();
const SUN_RIGHT = new Vector3(0, 1, 0).cross(BASE_SUN_DIR).normalize();
const SUN_UP = BASE_SUN_DIR.clone().cross(SUN_RIGHT);

/** Half size of the sun disc at 48 m: gives shadow edges that soften with distance. */
const SUN_DISC_RADIUS = 1.3;

/** Builds a warm evening loft PMREM reflection environment in memory (< 2 ms, zero external files). */
export function createEveningEnvironment(renderer: WebGLRenderer): Texture {
  const envScene = new Scene();
  const dome = new Mesh(
    new BoxGeometry(20, 20, 20),
    new MeshBasicMaterial({ color: '#38273a', side: 1 }),
  );
  envScene.add(dome);

  const addPanel = (
    color: string,
    size: [number, number, number],
    pos: [number, number, number],
  ): Mesh => {
    const m = new Mesh(new BoxGeometry(...size), new MeshBasicMaterial({ color }));
    m.position.set(...pos);
    envScene.add(m);
    return m;
  };

  // Warm sunset window wall, soft dusk sky overhead, warm wood bounce underfoot, cool fill opposite.
  const panels = [
    addPanel('#ffd096', [8, 5, 0.2], [3, 2.5, -9]),
    addPanel('#ffb469', [0.2, 5, 7], [-9, 2.5, -2]),
    addPanel('#7b5d8a', [14, 0.2, 14], [0, 9.5, 0]),
    addPanel('#6a422b', [14, 0.2, 14], [0, -9.5, 0]),
    addPanel('#91a8d6', [7, 4, 0.2], [4, 3, 9]),
  ];

  const pmrem = new PMREMGenerator(renderer);
  const target = pmrem.fromScene(envScene, 0.045);
  pmrem.dispose();
  dome.geometry.dispose();
  (dome.material as MeshBasicMaterial).dispose();
  for (const p of panels) {
    p.geometry.dispose();
    (p.material as MeshBasicMaterial).dispose();
  }
  return target.texture;
}

/** Roof bars at y = 4.1 around 1.7 x 2.6 m skylights with one cross each. */
function createSkylightRoof(b: OfficeBounds): BufferGeometry {
  const bars: BufferGeometry[] = [];
  const add = (x: number, z: number, w: number, d: number): void => {
    bars.push(new BoxGeometry(w, 0.04, d).translate(x, 4.1, z));
  };
  const w = b.maxX - b.minX;
  const d = b.maxZ - b.minZ;
  const cx = (b.minX + b.maxX) * 0.5;
  const cz = (b.minZ + b.maxZ) * 0.5;
  const nx = Math.max(1, Math.round(w / 2.9));
  const nz = Math.max(1, Math.round(d / 3.7));
  for (let i = 0; i <= nx; i++) add(b.minX + (i * w) / nx, cz, w / nx - 1.7, d);
  for (let i = 0; i < nx; i++) add(b.minX + ((i + 0.5) * w) / nx, cz, 0.09, d);
  for (let i = 0; i <= nz; i++) add(cx, b.minZ + (i * d) / nz, w, d / nz - 2.6);
  for (let i = 0; i < nz; i++) add(cx, b.minZ + ((i + 0.5) * d) / nz, w, 0.09);
  const merged = mergeGeometries(bars, false);
  for (const g of bars) g.dispose();
  return merged ?? new BufferGeometry();
}

export class OfficeLighting {
  readonly staticGroup = new Group();
  readonly liveGroup = new Group();

  readonly sun: DirectionalLight;
  private readonly staticFill: DirectionalLight;
  private readonly staticHemi: HemisphereLight;
  private readonly lampGroup = new Group();
  /**
   * Invisible roof with skylights. It only casts shadows: the cut-open office would otherwise be lit
   * evenly, and the light patches on the floor are what makes the evening sun readable.
   */
  private readonly skylights = new Mesh(
    new BufferGeometry(),
    new MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: DoubleSide }),
  );

  private readonly liveKey: DirectionalLight;
  private readonly liveRim: DirectionalLight;
  private readonly liveHemi: HemisphereLight;

  private readonly sunBasePos = new Vector3();
  private readonly sunTargetPos = new Vector3(7, 0.5, 5.5);

  constructor() {
    this.staticGroup.name = 'static_lights';
    this.liveGroup.name = 'live_lights';

    // Static evening loft lighting: warm low sun through the tall windows + soft shadows.
    this.sun = new DirectionalLight('#ffb067', 4.35);
    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.00035;
    this.sun.shadow.normalBias = 0.022;
    this.sun.shadow.radius = 2.4;
    this.staticGroup.add(this.sun, this.sun.target);

    this.staticFill = new DirectionalLight('#ffdcc4', 0.95);
    this.staticGroup.add(this.staticFill, this.staticFill.target);

    this.staticHemi = new HemisphereLight('#c9b4cf', '#8a6250', 0.85);
    this.staticGroup.add(this.staticHemi);
    this.staticGroup.add(this.lampGroup, this.skylights);

    // Live agent lighting: brighter, cleaner key + back-rim so agents stand out clearly from the office.
    this.liveKey = new DirectionalLight('#fff0e0', 1.9);
    this.liveGroup.add(this.liveKey, this.liveKey.target);

    this.liveRim = new DirectionalLight('#ffd9b8', 1.5);
    this.liveGroup.add(this.liveRim, this.liveRim.target);

    this.liveHemi = new HemisphereLight('#e2dcec', '#a08474', 1.1);
    this.liveGroup.add(this.liveHemi);
  }

  configure(
    bounds: OfficeBounds,
    lamps: readonly LampPoint[],
    quality: QualityConfig,
    preset: 'morning' | 'day' | 'evening' | 'night' = 'evening',
  ): void {
    const cx = (bounds.minX + bounds.maxX) * 0.5;
    const cz = (bounds.minZ + bounds.maxZ) * 0.5;
    const span = Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) * 0.8 + 3.5;

    this.sunTargetPos.set(cx, 0.8, cz);
    this.sun.target.position.copy(this.sunTargetPos);
    this.sunBasePos.copy(this.sunTargetPos).addScaledVector(BASE_SUN_DIR, 48);
    this.sun.position.copy(this.sunBasePos);

    if (preset === 'day') {
      this.sun.color.set('#fff0dc');
      this.sun.intensity = 9;
      this.staticHemi.color.set('#cfdcf2');
      this.staticHemi.intensity = 1.5;
    } else if (preset === 'morning') {
      this.sun.color.set('#ffc996');
      this.sun.intensity = 8.5;
      this.staticHemi.color.set('#c8bfd8');
      this.staticHemi.intensity = 1.1;
    } else if (preset === 'night') {
      this.sun.color.set('#7a8ec4');
      this.sun.intensity = 1.1;
      this.staticHemi.color.set('#4c5478');
      this.staticHemi.intensity = 0.55;
    } else {
      this.sun.color.set('#ffc08a');
      this.sun.intensity = 9;
      this.staticHemi.color.set('#c9b4cf');
      this.staticHemi.intensity = 0.85;
    }

    this.skylights.geometry.dispose();
    this.skylights.geometry = createSkylightRoof(bounds);
    this.skylights.castShadow = true;

    const cam = this.sun.shadow.camera;
    cam.left = -span;
    cam.right = span;
    cam.top = span;
    cam.bottom = -span;
    cam.near = 8;
    cam.far = 96;
    cam.updateProjectionMatrix();

    if (this.sun.shadow.mapSize.x !== quality.staticShadowSize) {
      this.sun.shadow.mapSize.set(quality.staticShadowSize, quality.staticShadowSize);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }

    this.staticFill.target.position.set(cx, 0.8, cz);
    this.staticFill.position.set(cx + 22, 26, cz + 26);

    // Live agent lights match the warm sun direction + crisp top-back rim.
    this.liveKey.target.position.set(cx, 0.7, cz);
    this.liveKey.position.set(cx + 14, 24, cz + 16);
    this.liveRim.target.position.set(cx, 0.7, cz);
    this.liveRim.position.copy(this.sunBasePos);

    // Rebuild static interior point lights (lamps, neon sign, wall screen).
    this.lampGroup.clear();
    const sorted = [...lamps].sort((a, b) => {
      const rank = (k: LampPoint['kind']): number =>
        k === 'lamp' ? 0 : k === 'neon' ? 1 : k === 'screen' ? 2 : 3;
      return rank(a.kind) - rank(b.kind);
    });
    const limit = Math.min(sorted.length, quality.maxInteriorPointLights);
    for (let i = 0; i < limit; i++) {
      const lp = sorted[i]!;
      let color = '#ffb76b';
      let intensity = lp.nx || lp.nz ? 1.5 : 3.2;
      let distance = 7.5;
      if (lp.kind === 'desk_lamp') {
        color = '#ffc47d';
        intensity = 1.55;
        distance = 3.8;
      } else if (lp.kind === 'neon') {
        color = '#ff6542';
        intensity = 1.6;
        distance = 4.6;
      } else if (lp.kind === 'screen') {
        color = '#5b9bff';
        intensity = 1.35;
        distance = 4.2;
      }
      const pt = new PointLight(color, intensity, distance, 1.7);
      // Off the wall: a light touching the surface burns a white spot into it.
      const off = lp.kind === 'desk_lamp' ? 0 : 0.7;
      pt.position.set(lp.x + lp.nx * off, lp.y, lp.z + lp.nz * off);
      this.lampGroup.add(pt);
    }
  }

  /** Puts the sun on one of `total` evenly spread points of its disc. */
  setSunPass(index: number, total: number): void {
    const r = Math.sqrt((index + 0.5) / total) * SUN_DISC_RADIUS;
    const a = index * 2.3999632;
    this.sun.position
      .copy(this.sunBasePos)
      .addScaledVector(SUN_RIGHT, Math.cos(a) * r)
      .addScaledVector(SUN_UP, Math.sin(a) * r);
  }

  getSunDirection(): Vector3 {
    return BASE_SUN_DIR;
  }

  dispose(): void {
    this.sun.shadow.map?.dispose();
    this.lampGroup.clear();
    this.skylights.geometry.dispose();
    this.skylights.material.dispose();
  }
}
