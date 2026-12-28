// Draws the mascots and the office cats on the live layer: one draw for all mascots, one per cat,
// one for their shadows.
import {
  AnimationMixer,
  Bone,
  BufferGeometry,
  Color,
  Euler,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  LoopOnce,
  Matrix4,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  SkinnedMesh,
  Uint16BufferAttribute,
  Vector3,
  type AnimationAction,
  type AnimationClip,
  type Object3D,
  type Texture,
} from 'three';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Critter } from '../critters.ts';
import { DECAL_LAYER } from './layered-renderer.ts';

// The mascot, 16 x 10 pixels: eight rows of body, two of legs.
const BODY_ROWS = [
  '..############..',
  '..############..',
  '..##.######.##..',
  '..##.######.##..',
  '################',
  '################',
  '..############..',
  '..############..',
];
const LEG_COLUMNS = [3, 5, 10, 12];
/** Metres per pixel: ten rows make 0.35 m. */
const PX = 0.035;
/** Slabs along z, in pixels: the eye holes are one deep, the legs sit in the middle. */
const Z = [-2.5, -1.5, 1.5, 2.5];
const ROWS = 10;
const MASCOT_HEIGHT = ROWS * PX;
const COLOUR = new Color('#D97757');
const EYE = new Color('#1c100d');
const MAX_MASCOTS = 8;
const STEP_METRES = 0.16;
const MAX_CATS = 5;
/** Seconds between skeleton updates of a sleeping cat. */
const SLEEP_TICK = 0.2;

/** Voxel faces that touch air, merged into as few rectangles as a greedy sweep finds. */
export function mascotGeometry(): BufferGeometry {
  // Cells: x 0..15, y 0..9 (up), z slab 0..2. Value: 0 air, 1 body, 2..5 leg.
  const size = [16, ROWS, Z.length - 1] as const;
  const cell = (x: number, y: number, z: number): number => {
    if (x < 0 || y < 0 || z < 0 || x >= size[0] || y >= size[1] || z >= size[2]) return 0;
    if (y < 2) return z === 1 && LEG_COLUMNS.includes(x) ? 2 + LEG_COLUMNS.indexOf(x) : 0;
    const row = BODY_ROWS[ROWS - 1 - y]!;
    if (row[x] === '#') return 1;
    // An eye: open in the front slab only.
    return z < 2 && row[x - 1] === '#' && row[x + 1] === '#' ? 1 : 0;
  };
  const isEye = (x: number, y: number): boolean => y >= 2 && BODY_ROWS[ROWS - 1 - y]![x] === '.' && cell(x, y, 0) === 1;
  const edge = (axis: number, i: number): number => (axis === 0 ? i - 8 : axis === 1 ? i : Z[i]!) * PX;

  const positions: number[] = [];
  const normals: number[] = [];
  const colours: number[] = [];
  const legs: number[] = [];
  const index: number[] = [];
  for (let axis = 0; axis < 3; axis++) {
    const u = (axis + 1) % 3;
    const v = (axis + 2) % 3;
    for (const dir of [-1, 1]) {
      for (let s = 0; s < size[axis]!; s++) {
        // What is visible in this slice: 0 nothing, else part and shade packed into one number.
        const mask: number[] = [];
        for (let j = 0; j < size[v]!; j++) {
          for (let i = 0; i < size[u]!; i++) {
            const at = [0, 0, 0];
            at[axis] = s;
            at[u] = i;
            at[v] = j;
            const [x, y, z] = at as [number, number, number];
            const part = cell(x, y, z);
            at[axis] = s + dir;
            const open = part && !cell(at[0]!, at[1]!, at[2]!);
            mask.push(open ? part * 2 + (axis === 2 && dir === 1 && isEye(x, y) ? 1 : 0) : 0);
          }
        }
        for (let j = 0; j < size[v]!; j++) {
          for (let i = 0; i < size[u]!; i++) {
            const key = mask[j * size[u]! + i]!;
            if (!key) continue;
            let w = 1;
            while (i + w < size[u]! && mask[j * size[u]! + i + w] === key) w++;
            let h = 1;
            while (j + h < size[v]! && mask.slice((j + h) * size[u]! + i, (j + h) * size[u]! + i + w).every((m) => m === key)) h++;
            for (let b = 0; b < h; b++) mask.fill(0, (j + b) * size[u]! + i, (j + b) * size[u]! + i + w);
            const colour = key & 1 ? EYE : COLOUR;
            const first = positions.length / 3;
            for (const [du, dv] of [[0, 0], [w, 0], [w, h], [0, h]] as const) {
              const p = [0, 0, 0];
              const n = [0, 0, 0];
              p[axis] = edge(axis, s + (dir > 0 ? 1 : 0));
              p[u] = edge(u, i + du);
              p[v] = edge(v, j + dv);
              n[axis] = dir;
              positions.push(...p);
              normals.push(...n);
              colours.push(colour.r, colour.g, colour.b);
              legs.push(Math.max(0, (key >> 1) - 1));
            }
            const quad = dir > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
            index.push(...quad.map((q) => first + q));
          }
        }
      }
    }
  }
  const out = new BufferGeometry();
  out.setAttribute('position', new Float32BufferAttribute(positions, 3));
  out.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  out.setAttribute('color', new Float32BufferAttribute(colours, 3));
  out.setAttribute('aLeg', new Float32BufferAttribute(legs, 1));
  out.setIndex(index);
  return out;
}

/** A flat soft disc under every critter, like the agents' contact shadow. */
function shadowMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthTest: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
    toneMapped: false,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      void main() {
        float a = pow(clamp(1.0 - length(vUv - 0.5) * 2.0, 0.0, 1.0), 1.5) * 0.55;
        gl_FragColor = vec4(0.05, 0.03, 0.05, a);
      }
    `,
  });
}

/** Own light, as the agents have: readable in a dark corner. */
function selfLit(material: MeshStandardMaterial, amount: number): void {
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      totalEmissiveRadiance += diffuseColor.rgb * ${amount.toFixed(2)};`,
    );
  };
}

interface Cat {
  root: Object3D;
  mesh: SkinnedMesh;
  head: Bone | null;
  mixer: AnimationMixer;
  actions: Map<string, AnimationAction>;
  clip: string;
  coat: Color;
  headBefore: Quaternion;
  headTilted: boolean;
  /** Time not yet given to the mixer (sleeping). */
  owed: number;
}

/** What all cats share: the model, merged to one mesh, and its clips. */
interface CatModel {
  scene: Object3D;
  geometry: BufferGeometry;
  clips: AnimationClip[];
}

/** The coat colour of each cat tints only the vertices marked `aCoat`. */
function catMaterial(coat: Color): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uCoat = { value: coat };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aCoat;\nuniform vec3 uCoat;')
      .replace('#include <color_vertex>', '#include <color_vertex>\nif (aCoat > 0.5) vColor.rgb *= uCoat;');
  };
  selfLit(material, 0.18);
  return material;
}

export class CritterLayer {
  readonly group = new Group();
  private readonly mascots: InstancedMesh;
  private readonly lifts = new InstancedBufferAttribute(new Float32Array(MAX_MASCOTS * 4), 4);
  private readonly shadows: InstancedMesh;
  private model: CatModel | null = null;
  /** By critter id; those of the other floor are hidden. */
  private readonly cats = new Map<string, Cat>();
  private critters: readonly Critter[] = [];
  private signature = '';
  private still = false;
  private disposed = false;

  constructor() {
    this.group.name = 'live_critters';

    const geometry = mascotGeometry();
    geometry.setAttribute('aLift', this.lifts);
    const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0 });
    material.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aLeg;\nattribute vec4 aLift;')
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nif (aLeg > 0.5) transformed.y += aLift[int(aLeg + 0.5) - 1];',
        );
    };
    selfLit(material, 0.22);
    this.mascots = new InstancedMesh(geometry, material, MAX_MASCOTS);
    this.mascots.count = 0;
    this.mascots.frustumCulled = false;

    const plane = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.shadows = new InstancedMesh(plane, shadowMaterial(), MAX_MASCOTS + MAX_CATS);
    this.shadows.count = 0;
    this.shadows.frustumCulled = false;
    this.shadows.renderOrder = 2;
    this.shadows.layers.set(DECAL_LAYER);
    this.group.add(this.mascots, this.shadows);
  }

  /** Loads the cat; the mascots need no file. */
  async init(baseUrl = `${import.meta.env.BASE_URL}assets/models`): Promise<void> {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    await MeshoptDecoder.ready;
    let gltf;
    try {
      gltf = await loader.loadAsync(`${baseUrl}/decor/leisure/office_cat.glb`);
    } catch {
      return; // No cat then.
    }
    if (this.disposed) return;
    const skinned: SkinnedMesh[] = [];
    gltf.scene.traverse((node) => {
      if ((node as SkinnedMesh).isSkinnedMesh) skinned.push(node as SkinnedMesh);
    });
    // The coat (slot `primary`) first.
    skinned.sort((a, b) => Number((b.material as MeshStandardMaterial).name === 'primary') - Number((a.material as MeshStandardMaterial).name === 'primary'));
    const first = skinned[0];
    if (!first) return;

    const pieces = skinned.map((mesh) => {
      const source = mesh.geometry;
      const material = mesh.material as MeshStandardMaterial;
      const n = source.getAttribute('position').count;
      const out = new BufferGeometry();
      for (const [name, items] of [['position', 3], ['normal', 3], ['color', 3], ['skinIndex', 4], ['skinWeight', 4]] as const) {
        const from = source.getAttribute(name);
        const array = name === 'skinIndex' ? new Uint16Array(n * items) : new Float32Array(n * items);
        for (let i = 0; i < n; i++) {
          for (let k = 0; k < items; k++) array[i * items + k] = from ? from.getComponent(i, k) : 1;
        }
        out.setAttribute(name, array instanceof Uint16Array ? new Uint16BufferAttribute(array, items) : new Float32BufferAttribute(array, items));
      }
      out.setAttribute('aCoat', new Float32BufferAttribute(new Float32Array(n).fill(material.name === 'primary' ? 1 : 0), 1));
      out.setIndex(Array.from(source.index!.array));
      // shortcut: the coat's fur texture is left out so that a cat stays one draw.
      for (const map of [material.map, material.normalMap, material.roughnessMap] as (Texture | null)[]) map?.dispose();
      material.dispose();
      source.dispose();
      return out;
    });
    const geometry = mergeGeometries(pieces, false);
    if (!geometry) return;
    first.geometry = geometry;
    first.name = 'cat';
    first.frustumCulled = false;
    for (const extra of skinned.slice(1)) extra.removeFromParent();
    this.model = { scene: gltf.scene, geometry, clips: gltf.animations };
    this.signature = '';
    this.set(this.critters);
  }

  private cat(id: string): Cat | null {
    let cat = this.cats.get(id);
    if (cat || !this.model) return cat ?? null;
    const root = cloneSkeleton(this.model.scene);
    let mesh!: SkinnedMesh;
    let head: Bone | null = null;
    root.traverse((node) => {
      if ((node as SkinnedMesh).isSkinnedMesh) mesh = node as SkinnedMesh;
      if ((node as Bone).isBone && node.name === 'head') head = node as Bone;
    });
    const coat = new Color();
    mesh.material = catMaterial(coat);
    const mixer = new AnimationMixer(root);
    const actions = new Map<string, AnimationAction>();
    for (const clip of this.model.clips) {
      const action = mixer.clipAction(clip);
      if (clip.name === 'cat_stretch') {
        action.setLoop(LoopOnce, 1);
        action.clampWhenFinished = true;
      }
      actions.set(clip.name, action);
    }
    this.group.add(root);
    cat = { root, mesh, head, mixer, actions, clip: '', coat, headBefore: new Quaternion(), headTilted: false, owed: 0 };
    this.cats.set(id, cat);
    return cat;
  }

  /** Reduced motion: the cats hold one pose. */
  setStill(still: boolean): void {
    this.still = still;
  }

  /** The critters of the floor on show. Returns true when something visible changed. */
  set(critters: readonly Critter[]): boolean {
    this.critters = critters;
    const signature = critters
      .map((c) => [c.id, c.x, c.y, c.z, c.rotation, c.clip, c.moving ? c.phase : '', c.coat, c.scale].join('|'))
      .join('\n');
    if (signature === this.signature) return false;
    this.signature = signature;

    const matrix = new Matrix4();
    const place = new Vector3();
    const turn = new Quaternion();
    const scale = new Vector3(1, 1, 1);
    const euler = new Euler(0, 0, 0, 'YXZ');
    let mascots = 0;
    let shadows = 0;
    for (const cat of this.cats.values()) cat.root.visible = false;
    for (const c of critters) {
      // The shadow lies on what is under the critter.
      place.set(c.x, c.ground + 0.014, c.z);
      turn.setFromEuler(euler.set(0, c.rotation, 0));
      if (c.kind === 'cat') scale.set(0.4, 1, 0.75);
      else scale.set(0.66, 1, 0.34).multiplyScalar(c.scale ?? 1);
      if (shadows < MAX_MASCOTS + MAX_CATS) this.shadows.setMatrixAt(shadows++, matrix.compose(place, turn, scale));
      scale.set(1, 1, 1);

      if (c.kind === 'mascot') {
        if (mascots >= MAX_MASCOTS) continue;
        const sitting = c.clip === 'sit';
        const flip = c.clip === 'somersault' ? c.phase : 0;
        const lift = [0, 1, 2, 3].map((leg) => {
          if (sitting) return 2 * PX;
          if (c.clip === 'somersault') return Math.sin(flip * Math.PI) * PX;
          // Tucked in while in the air.
          if (c.clip === 'jump') return Math.sin(c.phase * Math.PI) * 1.5 * PX;
          if (c.clip !== 'walk') return 0;
          return Math.max(0, Math.sin((c.phase / STEP_METRES) * Math.PI * 2 + (leg % 2) * Math.PI)) * 1.5 * PX;
        });
        this.lifts.set(lift, mascots * 4);
        // A landing squashes it for a moment; the feet stay down.
        const squash = c.clip === 'land' ? Math.sin(c.phase * Math.PI) * 0.3 : 0;
        scale.set(1 + squash * 0.6, 1 - squash, 1 + squash * 0.6).multiplyScalar(c.scale ?? 1);
        // Turns over about its middle, going up and coming down again.
        const middle = MASCOT_HEIGHT / 2;
        place.set(c.x, c.y + middle * scale.y + Math.sin(flip * Math.PI) * 0.4 - (sitting ? 2 * PX : 0), c.z);
        turn.setFromEuler(euler.set(flip * Math.PI * 2, c.rotation, 0));
        matrix.compose(place, turn, scale).multiply(new Matrix4().makeTranslation(0, -middle, 0));
        scale.set(1, 1, 1);
        this.mascots.setMatrixAt(mascots++, matrix);
      } else {
        const cat = this.cat(c.id);
        if (!cat) continue;
        cat.root.visible = true;
        cat.root.position.set(c.x, c.y, c.z);
        cat.root.rotation.y = c.rotation;
        cat.coat.set(c.coat ?? '#d9822b');
        this.pose(cat, c);
      }
    }
    this.mascots.count = mascots;
    this.shadows.count = shadows;
    this.mascots.instanceMatrix.needsUpdate = true;
    this.shadows.instanceMatrix.needsUpdate = true;
    this.lifts.needsUpdate = true;
    return true;
  }

  private pose(cat: Cat, c: Critter): void {
    const clip = c.clip === 'purr' ? 'cat_sit' : c.clip;
    const action = cat.actions.get(clip);
    if (!action) return;
    const changed = cat.clip !== clip;
    if (changed) {
      cat.clip = clip;
      cat.mixer.stopAllAction();
      action.reset().play();
    } else if (!c.moving) return;
    // Moving clips follow the logic's clock; the looping rest clips are left to update().
    if (c.moving) action.time = c.phase % action.getClip().duration;
    else action.time = action.getClip().duration / 2;
    if (clip === 'cat_stretch') action.time = Math.min(c.phase, action.getClip().duration - 0.001);
    this.animate(cat, 0, c.clip === 'purr');
  }

  /** Advances the mixer and, while purring, lifts the head on top of the clip. */
  private animate(cat: Cat, dt: number, lookUp: boolean): void {
    // The mixer only writes values that changed, so take the tilt off first.
    if (cat.headTilted) cat.head!.quaternion.copy(cat.headBefore);
    cat.mixer.update(dt);
    cat.headTilted = lookUp && cat.head !== null;
    if (cat.headTilted) {
      cat.headBefore.copy(cat.head!.quaternion);
      cat.head!.rotateX(-0.45);
    }
  }

  update(dt: number): void {
    if (this.still) return;
    // A moving cat was posed by set(); here only the resting loops breathe along.
    for (const c of this.critters) {
      const cat = c.kind === 'cat' && !c.moving ? this.cats.get(c.id) : undefined;
      if (!cat) continue;
      cat.owed += dt;
      if (c.clip === 'cat_sleep' && cat.owed < SLEEP_TICK) continue;
      this.animate(cat, cat.owed, false);
      cat.owed = 0;
    }
  }

  hasMoving(): boolean {
    return this.critters.some((c) => c.moving);
  }

  /** Middles of the critters, for picking. */
  *positions(): Generator<{ id: string; x: number; y: number; z: number }> {
    for (const c of this.critters) {
      // The giant takes no clicks: whoever stands behind it keeps them.
      if ((c.kind === 'cat' && !this.model) || c.scale) continue;
      yield { id: c.id, x: c.x, y: c.y + (c.kind === 'cat' ? 0.18 : MASCOT_HEIGHT / 2), z: c.z };
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const mesh of [this.mascots, this.shadows]) {
      mesh.geometry.dispose();
      (mesh.material as MeshStandardMaterial).dispose();
      mesh.dispose();
    }
    for (const cat of this.cats.values()) {
      cat.mixer.stopAllAction();
      (cat.mesh.material as MeshStandardMaterial).dispose();
      cat.mesh.skeleton.dispose();
    }
    this.cats.clear();
    this.model?.geometry.dispose();
    this.group.clear();
  }
}
