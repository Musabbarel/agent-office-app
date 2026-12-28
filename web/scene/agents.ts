import {
  AnimationAction,
  AnimationClip,
  AnimationMixer,
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  LoopOnce,
  LoopRepeat,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  SkinnedMesh,
  Uint16BufferAttribute,
  Vector2,
  Vector3,
  type Texture,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { rawNodeName, type AssetLibrary, type LoadedRigData } from './assets.ts';
import type { VisitorPose } from '../chatgpt3.ts';
import { disposeSurpriseMeshes, visitorGear } from './surprises.ts';
import { DECAL_LAYER } from './layered-renderer.ts';
import type {
  AgentProvider,
  AgentVisualStatus,
  GlowMode,
  ManifestClip,
  SceneAgentInput,
} from './types.ts';

export const SEAT_HEIGHT = 0.46;
export const WALK_SPEED = 0.53;
const CHILD_SCALE = 0.5;
const CROSSFADE_SECONDS = 0.2;

const NON_LOOP_CLIPS = new Set(['sit_down', 'stand_up', 'wave_bye', 'done_jump']);

/** Ordered fallback candidates for every spec B4 clip so missing clips resolve to the closest match. */
export const CLIP_FALLBACKS: Record<string, readonly string[]> = {
  walk: ['walk', 'report_walk', 'sit_idle'],
  report_walk: ['report_walk', 'walk', 'sit_idle'],
  sit_down: ['sit_down', 'sit_idle', 'write'],
  stand_up: ['stand_up', 'walk', 'sit_idle'],
  sit_idle: ['sit_idle', 'meeting_listen', 'read', 'write'],
  think: ['think', 'assign_talk', 'wait_user', 'walk', 'sit_idle'],
  read: ['read', 'write', 'sit_idle'],
  write: ['write', 'code', 'read', 'sit_idle'],
  code: ['code', 'write', 'read', 'sit_idle'],
  run_wait: ['run_wait', 'sit_idle', 'write'],
  meeting_listen: ['meeting_listen', 'sit_idle', 'read'],
  assign_talk: ['assign_talk', 'report_talk', 'think', 'walk', 'sit_idle'],
  report_talk: ['report_talk', 'assign_talk', 'think', 'walk', 'sit_idle'],
  wait_user: ['wait_user', 'think', 'assign_talk', 'sit_idle'],
  wave_bye: ['wave_bye', 'wait_user', 'walk', 'sit_idle'],
  drink_tea: ['drink_tea', 'sit_idle', 'think'],
  done_jump: ['done_jump', 'wait_user', 'walk', 'sit_idle'],
  error_slump: ['error_slump', 'think', 'sit_idle'],
};

export function resolveClipName(requested: string | undefined, available: ReadonlySet<string>): string | null {
  if (available.size === 0) return null;
  const req = requested && requested.length > 0 ? requested : 'sit_idle';
  if (available.has(req)) return req;
  const candidates = CLIP_FALLBACKS[req];
  if (candidates) {
    for (const c of candidates) {
      if (available.has(c)) return c;
    }
  }
  for (const fallback of ['sit_idle', 'write', 'walk']) {
    if (available.has(fallback)) return fallback;
  }
  return available.values().next().value ?? null;
}

interface ProviderStyle {
  base: string;
  rim: string;
}

const PROVIDER_STYLES: Record<AgentProvider, ProviderStyle> = {
  anthropic: { base: '#f0481a', rim: '#ff8d55' },
  openai: { base: '#04a582', rim: '#3fe3ba' },
  google: { base: '#2c6cff', rim: '#7db2ff' },
  opencode: { base: '#8d877b', rim: '#d9cdb4' },
  cursor: { base: '#a9bad1', rim: '#d3e3fa' },
};

/** What a vertex of the merged agent mesh belongs to: the whole part of aPart, its fraction is the height. */
const PART_LIMB = 0;
const PART_BODY = 1;
const PART_RIM = 2;

/** Darker than the orange of the Claude body, so that it shows there too. */
const HEAT_RED = new Color('#d8001c');
const HEAT_RIM = new Color('#ffc05a');
const WAITING_RING = new Color('#ff9838');
const ERROR_RING = new Color('#ff4545');
const UP = new Vector3(0, 1, 0);

interface AgentInstance {
  id: string;
  provider: AgentProvider;
  root: Group;
  mesh: Mesh | null;
  labelAnchor: Object3D | null;
  mixer: AnimationMixer;
  actions: Map<string, AnimationAction>;
  activeClip: string | null;
  activeAction: AnimationAction | null;
  status: AgentVisualStatus;
  heat: number;
  visible: boolean;
  walking: boolean;
  child: boolean;
}

function disposeSkeleton(inst: AgentInstance): void {
  (inst.mesh as SkinnedMesh | null)?.skeleton?.dispose();
}

/** Copies a mesh into the agent vertex layout: indexed, skinned, coloured and tagged with its part. */
function agentPiece(
  src: BufferGeometry,
  matrix: Matrix4,
  tint: Color,
  part: number,
  /** Bone a rigid mesh hangs on; null keeps the mesh's own skin weights. */
  bone: number | null,
): BufferGeometry {
  const pos = src.getAttribute('position');
  const norm = src.getAttribute('normal');
  const col = src.getAttribute('color');
  const skinIndex = src.getAttribute('skinIndex');
  const skinWeight = src.getAttribute('skinWeight');
  const uv = src.getAttribute('uv');
  const n = pos.count;
  const t = new Float32Array(n * 2);
  const p = new Float32Array(n * 3);
  const nn = new Float32Array(n * 3);
  const c = new Float32Array(n * 3);
  const si = new Uint16Array(n * 4);
  const sw = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    p.set([pos.getX(i), pos.getY(i), pos.getZ(i)], i * 3);
    if (uv) t.set([uv.getX(i), uv.getY(i)], i * 2);
    if (norm) nn.set([norm.getX(i), norm.getY(i), norm.getZ(i)], i * 3);
    c.set(
      col ? [tint.r * col.getX(i), tint.g * col.getY(i), tint.b * col.getZ(i)] : [tint.r, tint.g, tint.b],
      i * 3,
    );
    if (bone === null && skinIndex && skinWeight) {
      for (let k = 0; k < 4; k++) {
        si[i * 4 + k] = skinIndex.getComponent(i, k);
        sw[i * 4 + k] = skinWeight.getComponent(i, k);
      }
    } else {
      si[i * 4] = bone ?? 0;
      sw[i * 4] = 1;
    }
  }
  const out = new BufferGeometry();
  out.setAttribute('position', new Float32BufferAttribute(p, 3));
  out.setAttribute('normal', new Float32BufferAttribute(nn, 3));
  out.setAttribute('uv', new Float32BufferAttribute(t, 2));
  out.setAttribute('color', new Float32BufferAttribute(c, 3));
  out.setAttribute('skinIndex', new Uint16BufferAttribute(si, 4));
  out.setAttribute('skinWeight', new Float32BufferAttribute(sw, 4));
  out.setAttribute('aPart', new Float32BufferAttribute(new Float32Array(n).fill(part), 1));
  out.setIndex(src.index ? Array.from(src.index.array) : Array.from({ length: n }, (_, i) => i));
  if (part !== PART_LIMB) {
    src.computeBoundingBox();
    const { min, max } = src.boundingBox!;
    const tag = out.getAttribute('aPart');
    for (let i = 0; i < n; i++) {
      tag.setX(i, part + (0.9 * (pos.getY(i) - min.y)) / Math.max(1e-6, max.y - min.y));
    }
  }
  if (!norm) out.computeVertexNormals();
  out.applyMatrix4(matrix);
  return out;
}

export class AgentLayer {
  readonly group = new Group();
  private rigData: LoadedRigData | null = null;
  private readonly availableClips = new Set<string>();
  private readonly clipMap = new Map<string, AnimationClip>();
  private readonly clipLoopMeta = new Map<string, boolean>();

  private readonly agents = new Map<string, AgentInstance>();
  private readonly materialPool = new Map<string, MeshStandardMaterial>();
  /** Rig and body merged per provider, so an agent is one skinned draw. */
  private readonly providerNormalMap = new Map<AgentProvider, { map: Texture; scale: Vector2 }>();
  private readonly providerGeometry = new Map<AgentProvider, BufferGeometry>();

  private shadowInst: InstancedMesh;
  private ringInst: InstancedMesh;
  private instCapacity = 64;
  private readonly shadowGeo: PlaneGeometry;
  private readonly ringGeo: PlaneGeometry;
  private readonly shadowMat: ShaderMaterial;
  private readonly ringMat: ShaderMaterial;

  private visibleCount = 0;
  private anyWalking = false;
  private lastSignature = '';

  private still = false;
  private visitor: AgentInstance | null = null;
  private gear: ReturnType<typeof visitorGear> | null = null;
  private visitorClip: VisitorPose['clip'] | null = null;
  private visitorHand: Object3D | null = null;
  private readonly broomGrip = new Vector3();

  constructor() {
    this.group.name = 'live_agents';

    this.shadowGeo = new PlaneGeometry(1.18, 1.18);
    this.shadowGeo.rotateX(-Math.PI * 0.5);
    const decal = {
      transparent: true,
      depthTest: true,
      depthWrite: false,
      polygonOffset: true,
      toneMapped: false,
    } as const;
    this.shadowMat = new ShaderMaterial({
      ...decal,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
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
          float a = pow(clamp(1.0 - length(vUv - 0.5) * 2.0, 0.0, 1.0), 1.7) * 0.6;
          gl_FragColor = vec4(0.05, 0.03, 0.05, a);
        }
      `,
    });

    this.ringGeo = new PlaneGeometry(2.0, 2.0);
    this.ringGeo.rotateX(-Math.PI * 0.5);
    this.ringMat = new ShaderMaterial({
      ...decal,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
      uniforms: { uGlow: { value: 1 } },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vColor;
        void main() {
          vUv = uv;
          vColor = instanceColor;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        }
      `,
      // Soft ring at 0.5 m; the wide falloff is the ready-made glow of 'simple' and 'full'.
      fragmentShader: `
        uniform float uGlow;
        varying vec2 vUv;
        varying vec3 vColor;
        void main() {
          float r = length(vUv - 0.5) * 2.0;
          float line = smoothstep(0.075, 0.02, abs(r - 0.5));
          float glow = (exp(-abs(r - 0.5) * 7.0) * 0.5 + smoothstep(0.5, 0.0, r) * 0.18) * uGlow;
          float alpha = min(1.0, line * 0.85 + glow) * smoothstep(1.0, 0.75, r);
          gl_FragColor = vec4(mix(vColor, vec3(1.0), line * 0.12), alpha);
          #include <colorspace_fragment>
        }
      `,
    });

    this.shadowInst = this.createFloorInst(this.shadowGeo, this.shadowMat, false);
    this.ringInst = this.createFloorInst(this.ringGeo, this.ringMat, true);
    this.group.add(this.shadowInst, this.ringInst);
  }

  private createFloorInst(
    geo: PlaneGeometry,
    mat: ShaderMaterial,
    withColor: boolean,
  ): InstancedMesh {
    const inst = new InstancedMesh(geo, mat, this.instCapacity);
    inst.count = 0;
    inst.frustumCulled = false;
    inst.renderOrder = withColor ? 3 : 2;
    inst.layers.set(DECAL_LAYER);
    if (withColor) {
      const c = new Color('#ffffff');
      for (let i = 0; i < this.instCapacity; i++) inst.setColorAt(i, c);
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    }
    return inst;
  }

  setGlow(mode: GlowMode): void {
    this.ringMat.uniforms['uGlow']!.value = mode === 'off' ? 0 : 1;
  }

  private ensureFloorCapacity(needed: number): void {
    if (needed <= this.instCapacity) return;
    this.group.remove(this.shadowInst, this.ringInst);
    this.shadowInst.dispose();
    this.ringInst.dispose();
    this.instCapacity = Math.max(needed + 16, this.instCapacity * 2);
    this.shadowInst = this.createFloorInst(this.shadowGeo, this.shadowMat, false);
    this.ringInst = this.createFloorInst(this.ringGeo, this.ringMat, true);
    this.group.add(this.shadowInst, this.ringInst);
  }

  async init(assets: AssetLibrary): Promise<void> {
    if (this.rigData) return;
    const manifestEntry = assets.getManifestEntry('agents/agent_rig');
    if (manifestEntry?.clips) {
      for (const c of manifestEntry.clips as ManifestClip[]) {
        this.clipLoopMeta.set(c.name, c.loop);
      }
    }

    try {
      this.rigData = await assets.loadAgentAssets();
      this.buildProviderGeometries(this.rigData);
      for (const clip of this.rigData.animations) {
        this.availableClips.add(clip.name);
        this.clipMap.set(clip.name, clip);
      }
    } catch {
      this.rigData = null;
    }
  }

  /** Merges the skinned rig meshes and each provider's rigid body into one skinned geometry per provider. */
  private buildProviderGeometries(rig: LoadedRigData): void {
    rig.rigScene.updateMatrixWorld(true);
    const skinned: SkinnedMesh[] = [];
    rig.rigScene.traverse((obj) => {
      if ((obj as SkinnedMesh).isSkinnedMesh) skinned.push(obj as SkinnedMesh);
    });
    const first = skinned[0];
    if (!first) return;
    const bones = first.skeleton.bones;
    const sameSkeleton = skinned.every(
      (s) =>
        s.skeleton.bones.length === bones.length &&
        s.skeleton.bones.every((b, i) => b === bones[i]),
    );
    if (!sameSkeleton) throw new Error('agent rig meshes use different skeletons');

    const colorOf = (mesh: Mesh): Color => {
      const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as MeshStandardMaterial;
      return mat?.color?.clone().add(mat.emissive ?? new Color(0)) ?? new Color('#ffffff');
    };
    // Every mesh has its own compression, undone by its own inverse bind matrices; the merged mesh
    // keeps those of the first, so the others have to be brought into its space.
    const inverse0 = first.skeleton.boneInverses[0]!;
    const limbs = skinned.map((sm) =>
      agentPiece(
        sm.geometry,
        inverse0.clone().invert().multiply(sm.skeleton.boneInverses[0]!),
        colorOf(sm),
        PART_LIMB,
        null,
      ),
    );
    const bodyBone = Math.max(0, bones.findIndex((b) => rawNodeName(b) === 'body'));
    // The same for the rigid body: at rest, bone * inverse * vertex must give back its place in the rig.
    const toSkin = bones[bodyBone]!.matrixWorld
      .clone()
      .multiply(first.skeleton.boneInverses[bodyBone]!)
      .invert();

    for (const provider of Object.keys(PROVIDER_STYLES) as AgentProvider[]) {
      const pieces = [...limbs, ...this.bodyPieces(rig.bodies.get(provider), provider, toSkin, bodyBone)];
      const merged = mergeGeometries(pieces, false);
      if (!merged) throw new Error(`cannot merge agent ${provider}`);
      this.providerGeometry.set(provider, merged);
      for (const p of pieces) if (!limbs.includes(p)) p.dispose();
    }
    for (const p of limbs) p.dispose();
    for (const extra of skinned.slice(1)) extra.removeFromParent();
  }

  private bodyPieces(
    src: Object3D | undefined,
    provider: AgentProvider,
    toSkin: Matrix4,
    bone: number,
  ): BufferGeometry[] {
    if (!src) {
      // Plain emblem while the body file is missing.
      const geo =
        provider === 'google'
          ? new BoxGeometry(0.58, 0.58, 0.3).rotateZ(Math.PI * 0.25)
          : new CylinderGeometry(0.39, 0.39, 0.32, provider === 'anthropic' ? 12 : 6).rotateX(Math.PI * 0.5);
      geo.translate(0, 0.71, 0);
      const piece = agentPiece(geo, toSkin, new Color('#ffffff'), PART_BODY, bone);
      geo.dispose();
      return [piece];
    }
    src.updateMatrixWorld(true);
    // Slightly larger silhouette around the body centre while the front stays flush with the eyes.
    const grow = new Matrix4().makeScale(1.08, 1.08, 1.02).setPosition(0, 0.71 * (1 - 1.08), 0);
    const toRig = toSkin.clone().multiply(grow).multiply(src.matrixWorld.clone().invert());
    const out: BufferGeometry[] = [];
    src.traverse((obj) => {
      const mesh = obj as Mesh;
      if (!mesh.isMesh) return;
      const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      const part = mat?.name === 'rim' ? PART_RIM : PART_BODY;
      const { normalMap, normalScale } = (mat ?? {}) as Partial<MeshStandardMaterial>;
      if (part === PART_BODY && normalMap && normalScale) {
        this.providerNormalMap.set(provider, { map: normalMap, scale: normalScale });
      }
      out.push(
        agentPiece(mesh.geometry, toRig.clone().multiply(mesh.matrixWorld), new Color('#ffffff'), part, bone),
      );
    });
    return out;
  }

  getAvailableClips(): ReadonlySet<string> {
    return this.availableClips;
  }

  hasWalkingAgents(): boolean {
    return this.anyWalking;
  }

  getVisibleCount(): number {
    return this.visibleCount;
  }

  getTotalCount(): number {
    return [...this.agents.values()].filter((a) => !a.child).length;
  }

  private getMaterial(provider: AgentProvider, status: AgentVisualStatus, heat: number, faded = false): MeshStandardMaterial {
    const qHeat = Math.round(Math.max(0, Math.min(1, heat)) * 10);
    const key = `${provider}|${status}|${qHeat}|${faded}`;
    const existing = this.materialPool.get(key);
    if (existing) return existing;

    const h = qHeat / 10;
    const body = new Color(faded ? '#a8a49c' : PROVIDER_STYLES[provider].base);
    const rim = new Color(faded ? '#b8b2a6' : PROVIDER_STYLES[provider].rim).lerp(HEAT_RIM, h * 0.7);
    // Own light: enough to stay readable in a dark corner, not enough to bleach the colour.
    const self = (status === 'idle' ? 0.16 : 0.24) + h * 0.2;

    const mat = new MeshStandardMaterial({ vertexColors: true, roughness: faded ? 0.94 : 0.42, metalness: 0 });
    const relief = this.providerNormalMap.get(provider);
    if (relief) {
      mat.normalMap = relief.map;
      mat.normalScale.copy(relief.scale);
    }
    mat.onBeforeCompile = (shader) => {
      shader.uniforms['uBody'] = { value: body };
      shader.uniforms['uRim'] = { value: rim };
      shader.uniforms['uSelf'] = { value: self };
      shader.uniforms['uHeat'] = { value: h };
      shader.uniforms['uHot'] = { value: HEAT_RED };
      shader.uniforms['uFaded'] = { value: faded ? 1 : 0 };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aPart;\nvarying float vPart;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPart = aPart;');
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nuniform vec3 uBody;\nuniform vec3 uRim;\nuniform float uSelf;\nuniform float uHeat;\nuniform vec3 uHot;\nuniform float uFaded;\nvarying float vPart;',
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
          float isRim = step(2.0, vPart);
          float isBody = step(0.5, vPart) - isRim;
          // Heat rises like in a thermometer: mixing red into a whole green body would only turn it grey.
          float level = 1.0 - uHeat * 1.2;
          vec3 bodyColor = mix(uBody, uHot, smoothstep(level - 0.12, level + 0.12, fract(vPart) / 0.9));
          diffuseColor.rgb *= mix(mix(vec3(1.0), bodyColor, isBody), uRim, isRim);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114))), uFaded);`,
        )
        // The relief belongs to the body only; limbs and rim share the draw but not the texture.
        .replace(
          '#include <normal_fragment_maps>',
          '#include <normal_fragment_maps>\nnormal = normalize(mix(nonPerturbedNormal, normal, isBody));',
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          totalEmissiveRadiance += diffuseColor.rgb * (1.0 - uFaded) * (uSelf * isBody + 0.45 * isRim + 0.06);`,
        )
        // The camera is orthographic: the view direction is the z axis everywhere.
        .replace(
          '#include <opaque_fragment>',
          `outgoingLight += (1.0 - uFaded) * uRim * pow(1.0 - clamp(normal.z, 0.0, 1.0), 3.0) * 0.55 * max(isBody, 0.25);
          #include <opaque_fragment>`,
        );
    };
    this.materialPool.set(key, mat);
    return mat;
  }

  private createAgentInstance(input: SceneAgentInput, faded = false): AgentInstance {
    const root = new Group();
    root.name = `agent_${input.id}`;

    let rig: Object3D;
    let labelAnchor: Object3D | null = null;

    if (this.rigData) {
      rig = cloneSkeleton(this.rigData.rigScene);
      rig.position.set(0, 0, 0);
      rig.quaternion.identity();
      rig.scale.set(1, 1, 1);
      rig.updateMatrixWorld(true);
    } else {
      rig = new Group();
    }

    let mesh: Mesh | null = null;
    rig.traverse((node) => {
      if (rawNodeName(node) === 'label_anchor') labelAnchor ??= node;
      if ((node as SkinnedMesh).isSkinnedMesh) mesh = node as SkinnedMesh;
    });
    const geometry = this.providerGeometry.get(input.provider);
    if (mesh && geometry) {
      (mesh as Mesh).geometry = geometry;
      (mesh as Mesh).frustumCulled = false;
    }

    root.add(rig);
    this.group.add(root);

    const mixer = new AnimationMixer(rig);
    const inst: AgentInstance = {
      id: input.id,
      provider: input.provider,
      root,
      mesh,
      labelAnchor,
      mixer,
      actions: new Map(),
      activeClip: null,
      activeAction: null,
      status: input.status ?? 'working',
      heat: input.heat ?? 0,
      visible: true,
      walking: false,
      child: input.child ?? false,
    };

    if (inst.mesh) inst.mesh.material = this.getMaterial(inst.provider, inst.status, inst.heat, faded);
    return inst;
  }

  private applyMaterials(inst: AgentInstance): void {
    if (inst.mesh) inst.mesh.material = this.getMaterial(inst.provider, inst.status, inst.heat);
  }

  private setAgentClip(inst: AgentInstance, requestedClip: string | undefined, phase?: number, rate = 1): void {
    const clipName = resolveClipName(requestedClip, this.availableClips);
    if (!clipName) return;

    inst.walking = clipName === 'walk' || clipName === 'report_walk';
    if (inst.activeClip === clipName) {
      inst.activeAction?.setEffectiveTimeScale(rate);
      return;
    }

    const clip = this.clipMap.get(clipName);
    if (!clip) return;

    let nextAction = inst.actions.get(clipName);
    if (!nextAction) {
      nextAction = inst.mixer.clipAction(clip);
      const loop = this.clipLoopMeta.get(clipName) ?? !NON_LOOP_CLIPS.has(clipName);
      if (loop) {
        nextAction.setLoop(LoopRepeat, Infinity);
        nextAction.clampWhenFinished = false;
      } else {
        nextAction.setLoop(LoopOnce, 1);
        nextAction.clampWhenFinished = true;
      }
      inst.actions.set(clipName, nextAction);
    }

    if (this.still) inst.mixer.stopAllAction();
    nextAction.reset();
    nextAction.enabled = true;
    nextAction.setEffectiveTimeScale(rate);
    nextAction.setEffectiveWeight(1);
    nextAction.play();

    if (this.still) {
      inst.mixer.update(clip.duration / 2);
    } else if (inst.activeAction && inst.activeAction !== nextAction) {
      inst.activeAction.crossFadeTo(nextAction, CROSSFADE_SECONDS, false);
    } else if (phase && phase > 0) {
      inst.mixer.update(phase % Math.max(0.1, clip.duration));
    }

    inst.activeClip = clipName;
    inst.activeAction = nextAction;
  }

  /** Returns true when something visible changed. */
  /** Reduced motion: every clip is held in one pose. */
  setStill(still: boolean): void {
    if (still === this.still) return;
    this.still = still;
    this.lastSignature = '';
    for (const inst of this.agents.values()) inst.activeClip = null;
    if (this.visitor) this.visitor.activeClip = null;
  }

  setAgents(inputs: readonly SceneAgentInput[]): boolean {
    const signature = inputs
      .map((a) =>
        [a.id, a.provider, a.x, a.y, a.z, a.rotation, a.clip, a.status, a.heat, a.color, a.rate, a.child].join('|'),
      )
      .join('\n');
    if (signature === this.lastSignature) return false;
    this.lastSignature = signature;

    const seen = new Set<string>();
    this.ensureFloorCapacity(inputs.length);

    const floorM = new Matrix4();
    const floorQ = new Quaternion();
    const floorS = new Vector3(1, 1, 1);
    const floorP = new Vector3();
    const ringColor = new Color();

    let visIdx = 0;
    let guests = 0;
    let walkingAny = false;

    for (const given of inputs) {
      // A page older than its server may not know a provider.
      const input = given.provider in PROVIDER_STYLES ? given : { ...given, provider: 'anthropic' as const };
      seen.add(input.id);
      let inst = this.agents.get(input.id);
      if (inst && inst.provider !== input.provider) {
        this.group.remove(inst.root);
        inst.mixer.stopAllAction();
        disposeSkeleton(inst);
        this.agents.delete(input.id);
        inst = undefined;
      }
      if (!inst) {
        inst = this.createAgentInstance(input);
        this.agents.set(input.id, inst);
      }

      const status = input.status ?? 'working';
      const heat = Math.max(0, Math.min(1, input.heat ?? 0));
      if (status === 'home') {
        inst.visible = false;
        inst.root.visible = false;
        continue;
      }

      inst.visible = true;
      inst.root.visible = true;
      if (inst.status !== status || Math.abs(inst.heat - heat) > 0.04) {
        inst.status = status;
        inst.heat = heat;
        this.applyMaterials(inst);
      }

      inst.root.position.set(input.x, input.y ?? 0, input.z);
      inst.root.scale.setScalar(inst.child ? CHILD_SCALE : 1);
      if (inst.child) guests++;
      inst.root.quaternion.setFromAxisAngle(UP, input.rotation ?? 0);
      this.setAgentClip(inst, input.clip, input.phase, input.rate);
      if (inst.walking) walkingAny = true;

      // Contact shadow & glowing ring stay flat on top of floor/rugs under (x, z).
      // A crouching child sinks; its shadow stays on the floor.
      const floorY = Math.max(0, input.y ?? 0);
      floorP.set(input.x, floorY + 0.014, input.z);
      floorS.setScalar(inst.child ? CHILD_SCALE : 1);
      floorM.compose(floorP, floorQ, floorS);
      this.shadowInst.setMatrixAt(visIdx, floorM);

      floorP.set(input.x, floorY + 0.016, input.z);
      const ringScale = status === 'working' ? 1.06 : status === 'waiting' ? 1.12 : 0.96;
      floorS.set(ringScale, 1, ringScale).multiplyScalar(inst.child ? 0 : 1);
      floorM.compose(floorP, floorQ, floorS);
      floorS.set(1, 1, 1);
      this.ringInst.setMatrixAt(visIdx, floorM);

      if (input.color) {
        ringColor.set(input.color);
      } else if (status === 'waiting') {
        ringColor.copy(WAITING_RING);
      } else if (status === 'error') {
        ringColor.copy(ERROR_RING);
      } else {
        // No blend: green and red would meet in a pale grey.
        if (heat >= 0.5) ringColor.copy(HEAT_RED);
        else ringColor.set(PROVIDER_STYLES[input.provider].rim);
      }
      const brightness = status === 'idle' ? 0.7 : 1;
      ringColor.multiplyScalar(brightness);
      this.ringInst.setColorAt(visIdx, ringColor);

      visIdx++;
    }

    for (const [id, inst] of this.agents) {
      if (!seen.has(id)) {
        this.group.remove(inst.root);
        inst.mixer.stopAllAction();
        disposeSkeleton(inst);
        this.agents.delete(id);
      }
    }

    this.visibleCount = visIdx - guests;
    this.anyWalking = walkingAny;
    this.shadowInst.count = visIdx;
    this.ringInst.count = visIdx;
    this.shadowInst.instanceMatrix.needsUpdate = true;
    this.ringInst.instanceMatrix.needsUpdate = true;
    if (this.ringInst.instanceColor) this.ringInst.instanceColor.needsUpdate = true;
    return true;
  }

  /** Reuses the rig and body without enrolling the visitor in the agent layer's roster. */
  setVisitor(pose: VisitorPose | null): void {
    if (!pose) {
      if (this.visitor) this.visitor.root.visible = false;
      this.visitorClip = null;
      return;
    }
    if (!this.visitor) {
      this.visitor = this.createAgentInstance({ id: 'visitor', provider: 'openai', status: 'idle', x: 0, z: 0 }, true);
      this.gear = visitorGear();
      let body: Object3D = this.visitor.root;
      this.visitor.root.traverse((node) => {
        const name = rawNodeName(node);
        if (name === 'body') body = node;
        if (name === 'hand_r') this.visitorHand = node;
      });
      body.add(this.gear.apron);
      this.visitor.root.add(this.gear.broom);
    }
    const { root } = this.visitor;
    const { apron, broom } = this.gear!;
    root.visible = true;
    root.position.set(pose.point[0], pose.y - (pose.clip === 'sit_idle' ? 0.31 : 0), pose.point[1]);
    root.rotation.y = pose.rotation;
    apron.visible = broom.visible = pose.cleaner;
    const sweep = pose.dust === null ? 0 : Math.sin(pose.dust * Math.PI * 2);
    broom.position.set(-0.32 + sweep * 0.12, pose.clip === 'sit_idle' ? 0.35 : 0.055, 0.31);
    broom.rotation.set(-0.24, 0, -0.31 + sweep * 0.27);
    if (this.visitorClip !== pose.clip || this.visitor.activeClip === null) {
      this.visitor.mixer.stopAllAction();
      this.visitor.activeAction = null;
      this.visitor.activeClip = null;
      this.setAgentClip(this.visitor, pose.clip, pose.clip === 'sit_idle' ? 1.5 : undefined, pose.cleaner ? 0.72 : 1);
      this.visitorClip = pose.clip;
    }
  }

  get visitorMoving(): boolean {
    return this.visitorClip !== null && this.visitorClip !== 'sit_idle';
  }

  visitorHead(out: Vector3): Vector3 | null {
    const visitor = this.visitor;
    if (!visitor?.root.visible) return null;
    if (visitor.labelAnchor) return visitor.labelAnchor.getWorldPosition(out);
    return out.copy(visitor.root.position).add(new Vector3(0, 1.1, 0));
  }

  update(dt: number): void {
    if (this.still) return;
    if (this.visitorMoving) this.visitor?.mixer.update(dt);
    const broom = this.gear?.broom;
    if (this.visitor?.root.visible && this.visitorHand && broom?.visible) {
      this.visitorHand.getWorldPosition(this.broomGrip);
      this.visitor.root.worldToLocal(this.broomGrip);
      // The bristles stay on the floor, with the handle tilted toward the rig's hand.
      broom.position.x = this.broomGrip.x + Math.sin(broom.rotation.z) * 0.48;
      broom.position.z = this.broomGrip.z - Math.sin(broom.rotation.x) * 0.48;
    }
    for (const inst of this.agents.values()) {
      if (inst.visible) {
        inst.mixer.update(dt);
      }
    }
  }

  *positions(): Generator<{ id: string; x: number; y: number; z: number }> {
    for (const inst of this.agents.values()) {
      const { x, y, z } = inst.root.position;
      if (inst.visible && !inst.child) yield { id: inst.id, x, y, z };
    }
  }

  getAgentPosition(id: string): { x: number; z: number } | null {
    const inst = this.agents.get(id);
    return inst?.visible ? { x: inst.root.position.x, z: inst.root.position.z } : null;
  }

  getAgentHeadWorld(id: string, out = new Vector3()): Vector3 | null {
    const inst = this.agents.get(id);
    if (!inst || !inst.visible) return null;
    if (inst.labelAnchor) {
      inst.labelAnchor.updateWorldMatrix(true, false);
      return out.setFromMatrixPosition(inst.labelAnchor.matrixWorld);
    }
    return out.copy(inst.root.position).setY(inst.root.position.y + 1.25);
  }

  dispose(): void {
    if (this.visitor && this.gear) {
      disposeSurpriseMeshes(this.gear.apron);
      disposeSurpriseMeshes(this.gear.broom);
      this.visitor.mixer.stopAllAction();
      disposeSkeleton(this.visitor);
      this.visitor.root.removeFromParent();
    }
    for (const inst of this.agents.values()) {
      inst.mixer.stopAllAction();
      disposeSkeleton(inst);
      this.group.remove(inst.root);
    }
    this.agents.clear();
    for (const mat of this.materialPool.values()) mat.dispose();
    this.materialPool.clear();
    for (const geo of this.providerGeometry.values()) geo.dispose();
    this.providerGeometry.clear();
    this.shadowInst.dispose();
    this.ringInst.dispose();
    this.shadowGeo.dispose();
    this.ringGeo.dispose();
    this.shadowMat.dispose();
    this.ringMat.dispose();
  }
}
