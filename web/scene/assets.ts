import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Cache,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Material,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  ShaderMaterial,
  Texture,
  Vector3,
  type AnimationClip,
} from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { hashText } from './picture-store.ts';
import type {
  AssetManifest,
  ColorSlots,
  LampPoint,
  ManifestModel,
  OfficeBatch,
  PlacedModel,
} from './types.ts';
import { stripHands } from './clock-hands.ts';

export interface ModelPart {
  geometry: BufferGeometry;
  material: Material;
  slotName: string;
  localMatrix: Matrix4;
  isGlass: boolean;
  isDoorLeaf: boolean;
  doorPivot: Vector3 | null;
}

export interface LoadedModel {
  name: string;
  entry: ManifestModel | null;
  isFallback: boolean;
  size: [number, number, number];
  parts: ModelPart[];
  anchors: Map<string, Matrix4>;
}

export interface LoadedRigData {
  rigScene: Group;
  animations: AnimationClip[];
  bodies: Map<string, Object3D>;
}

const COLOR_SLOTS = new Set(['primary', 'secondary', 'accent']);
const UP = new Vector3(0, 1, 0);
/** Brighter than this, the tone curve turns the colour of a lamp or sign into plain white. */
const EMISSIVE_LIMITS: Record<string, number> = { neon: 1.7, bulb: 2.2, opal: 1.5, led: 1.6 };

/** Reads the brief's original node name before Three.js uniqueness renaming. */
export function rawNodeName(node: Object3D): string {
  const ud = node.userData as { name?: unknown } | undefined;
  return typeof ud?.name === 'string' && ud.name.length > 0 ? ud.name : node.name;
}

/** Infers reasonable grey-box fallback dimensions and placement when a model is not in manifest.json yet. */
export function inferFallbackSpec(name: string): {
  size: [number, number, number];
  placement: string;
  type: string;
} {
  const lower = name.toLowerCase();
  if (lower.includes('floors/')) return { size: [1.0, 0.1, 1.0], placement: 'floor', type: 'floor' };
  if (lower.includes('desk_lead')) return { size: [2.3, 0.75, 1.05], placement: 'floor', type: 'desk_lead' };
  if (lower.includes('/desk_lamp')) return { size: [0.18, 0.42, 0.3], placement: 'desk', type: 'desk_lamp' };
  if (lower.includes('/desk')) return { size: [1.8, 0.75, 0.9], placement: 'floor', type: 'desk' };
  if (lower.includes('meeting_table')) return { size: [2.6, 0.75, 1.2], placement: 'floor', type: 'meeting_table' };
  if (lower.includes('sofa')) return { size: [2.3, 0.82, 0.9], placement: 'floor', type: 'sofa' };
  if (lower.includes('armchair')) return { size: [0.82, 0.84, 0.8], placement: 'floor', type: 'armchair' };
  if (lower.includes('chair')) return { size: [0.62, 0.95, 0.65], placement: 'floor', type: 'chair' };
  if (lower.includes('bookshelf')) return { size: [1.25, 2.0, 0.36], placement: 'floor', type: 'bookshelf' };
  if (lower.includes('cabinet')) return { size: [1.4, 0.85, 0.5], placement: 'floor', type: 'cabinet' };
  if (lower.includes('coffee_table')) return { size: [1.2, 0.41, 0.7], placement: 'floor', type: 'coffee_table' };
  if (lower.includes('side_table')) return { size: [0.48, 0.56, 0.48], placement: 'floor', type: 'side_table' };
  if (lower.includes('floor_lamp')) return { size: [0.6, 1.7, 0.5], placement: 'floor', type: 'floor_lamp' };
  if (lower.includes('walls/') && lower.includes('window')) {
    return { size: [2.0, 3.67, 0.48], placement: 'floor', type: 'wall_window' };
  }
  if (lower.includes('walls/') && lower.includes('door')) {
    return { size: [1.5, 3.67, 0.38], placement: 'floor', type: 'wall_door' };
  }
  if (lower.includes('walls/') && lower.includes('corner')) {
    return { size: [0.69, 3.67, 0.69], placement: 'floor', type: 'wall_corner' };
  }
  if (lower.includes('walls/')) return { size: [0.5, 3.67, 0.38], placement: 'floor', type: 'wall' };
  if (lower.includes('windows/')) return { size: [1.5, 2.44, 0.12], placement: 'wall', type: 'window' };
  if (lower.includes('glass/') && lower.includes('door')) {
    return { size: [1.0, 2.5, 0.11], placement: 'floor', type: 'glass_door' };
  }
  if (lower.includes('glass/')) return { size: [0.5, 2.5, 0.06], placement: 'floor', type: 'glass_wall' };
  if (lower.includes('rugs/')) return { size: [3.2, 0.012, 2.1], placement: 'floor', type: 'rug' };
  if (lower.includes('pendant')) return { size: [0.4, 1.0, 0.4], placement: 'ceiling', type: 'light' };
  if (lower.includes('wall_art') || lower.includes('boards/') || lower.includes('clocks/')) {
    return { size: [0.8, 0.7, 0.05], placement: 'wall', type: 'wall_item' };
  }
  return { size: [0.45, 0.45, 0.45], placement: 'floor', type: 'prop' };
}

/** Returns a function that gives the page a turn whenever about 12 ms of work have passed. */
function createPauser(): () => Promise<void> {
  let sliceStart = performance.now();
  return async () => {
    if (performance.now() - sliceStart < 12) return;
    await new Promise((resolve) => setTimeout(resolve, 0));
    sliceStart = performance.now();
  };
}

/** Same attributes (position, normal, uv, colour with alpha) and an index for every part, so all of them can be merged. */
export function normalizeGeometryForMerge(source: BufferGeometry, worldMatrix: Matrix4): BufferGeometry {
  const pos = source.getAttribute('position');
  const norm = source.getAttribute('normal');
  const uv = source.getAttribute('uv');
  const col = source.getAttribute('color');
  const n = pos?.count ?? 0;
  const positions = new Float32Array(n * 3);
  const normals = new Float32Array(n * 3);
  const uvs = new Float32Array(n * 2);
  const colors = new Float32Array(n * 4).fill(1);
  const alpha = (col?.itemSize ?? 0) >= 4;
  for (let i = 0; i < n; i++) {
    positions[i * 3] = pos!.getX(i);
    positions[i * 3 + 1] = pos!.getY(i);
    positions[i * 3 + 2] = pos!.getZ(i);
    if (norm) {
      normals[i * 3] = norm.getX(i);
      normals[i * 3 + 1] = norm.getY(i);
      normals[i * 3 + 2] = norm.getZ(i);
    }
    if (uv) {
      uvs[i * 2] = uv.getX(i);
      uvs[i * 2 + 1] = uv.getY(i);
    }
    if (col) {
      colors[i * 4] = col.getX(i);
      colors[i * 4 + 1] = col.getY(i);
      colors[i * 4 + 2] = col.getZ(i);
      if (alpha) colors[i * 4 + 3] = col.getW(i);
    }
  }
  const out = new BufferGeometry();
  out.setAttribute('position', new BufferAttribute(positions, 3));
  out.setAttribute('normal', new BufferAttribute(normals, 3));
  out.setAttribute('uv', new BufferAttribute(uvs, 2));
  out.setAttribute('color', new BufferAttribute(colors, 4));
  const start = source.drawRange.start;
  const total = source.index?.count ?? n;
  const count = Math.min(source.drawRange.count, total - start);
  const index = new Uint32Array(count);
  for (let i = 0; i < count; i++) index[i] = source.index ? source.index.getX(start + i) : start + i;
  out.setIndex(new BufferAttribute(index, 1));
  if (!norm) out.computeVertexNormals();
  out.applyMatrix4(worldMatrix);
  return out;
}

export function composePlacementMatrix(item: PlacedModel, target = new Matrix4()): Matrix4 {
  const pos = new Vector3(item.x, item.y ?? 0, item.z);
  const quat = new Quaternion().setFromAxisAngle(UP, item.rotation ?? 0);
  const scl = item.scale ?? 1;
  const scale = new Vector3(scl, scl, scl);
  return target.compose(pos, quat, scale);
}

export class AssetLibrary {
  readonly baseUrl: string;
  private readonly loader: GLTFLoader;
  private manifest: AssetManifest | null = null;
  private readonly entriesByName = new Map<string, ManifestModel>();
  private readonly shortNameAliases = new Map<string, string>();
  private readonly filePromises = new Map<string, Promise<GLTF>>();
  private readonly models = new Map<string, LoadedModel>();
  private readonly sharedTextures = new Map<string, Texture>();
  private readonly canonicalMaterials = new Map<string, Material>();
  private readonly coloredMaterials = new Map<string, Material>();
  private readonly ownedGeometries: BufferGeometry[] = [];
  private readonly ownedMaterials: Material[] = [];
  private readonly fallbackMaterial: MeshStandardMaterial;
  private readonly glassMaterial: ShaderMaterial;

  constructor(baseUrl = `${import.meta.env.BASE_URL}assets/models`, preloadedManifest?: AssetManifest) {
    Cache.enabled = true;
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.loader = new GLTFLoader();
    this.loader.setMeshoptDecoder(MeshoptDecoder);
    this.fallbackMaterial = new MeshStandardMaterial({
      name: 'fallback_grey',
      color: '#8a8f98',
      roughness: 0.78,
      metalness: 0.06,
      vertexColors: true,
    });
    // Drawn over the agents every frame: a faint tint, soft slanted reflections, no lighting.
    this.glassMaterial = new ShaderMaterial({
      name: 'glass',
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      side: DoubleSide,
      vertexShader: `
        varying vec3 vWorld;
        void main() {
          vec4 p = vec4(position, 1.0);
          #ifdef USE_INSTANCING
            p = instanceMatrix * p;
          #endif
          p = modelMatrix * p;
          vWorld = p.xyz;
          gl_Position = projectionMatrix * viewMatrix * p;
        }
      `,
      fragmentShader: `
        varying vec3 vWorld;
        void main() {
          float s = (vWorld.x + vWorld.z) * 0.62 - vWorld.y * 0.42;
          float a = fract(s);
          float wide = smoothstep(0.10, 0.16, a) * smoothstep(0.42, 0.36, a);
          float thin = smoothstep(0.50, 0.53, a) * smoothstep(0.60, 0.57, a);
          float streak = (wide * 0.6 + thin * 0.45) * (0.55 + 0.45 * sin(s * 2.3));
          float alpha = 0.045 + 0.085 * streak * smoothstep(-0.2, 2.2, vWorld.y);
          gl_FragColor = vec4(mix(vec3(0.62, 0.70, 0.78), vec3(1.0, 0.90, 0.78), streak), alpha);
        }
      `,
    });
    this.ownedMaterials.push(this.fallbackMaterial, this.glassMaterial);
    if (preloadedManifest) this.indexManifest(preloadedManifest);
  }

  private indexManifest(manifest: AssetManifest): void {
    this.manifest = manifest;
    this.entriesByName.clear();
    this.shortNameAliases.clear();
    const shortCounts = new Map<string, number>();
    for (const m of manifest.models) {
      this.entriesByName.set(m.name, m);
      shortCounts.set(m.node, (shortCounts.get(m.node) ?? 0) + 1);
    }
    for (const m of manifest.models) {
      if (shortCounts.get(m.node) === 1) {
        this.shortNameAliases.set(m.node, m.name);
      }
    }
  }

  async loadManifest(): Promise<AssetManifest> {
    if (this.manifest) return this.manifest;
    try {
      const res = await fetch(`${this.baseUrl}/manifest.json`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as AssetManifest;
      this.indexManifest(data);
      return data;
    } catch {
      const empty: AssetManifest = { version: 1, models: [] };
      this.indexManifest(empty);
      return empty;
    }
  }

  /** Changes with every rebuild of the models. */
  get version(): string {
    return hashText(JSON.stringify(this.manifest));
  }

  resolveName(name: string): string {
    if (this.entriesByName.has(name)) return name;
    return this.shortNameAliases.get(name) ?? name;
  }

  getManifestEntry(name: string): ManifestModel | null {
    return this.entriesByName.get(this.resolveName(name)) ?? null;
  }

  getSharedTexture(prefixName: string): Texture | null {
    for (const [key, tex] of this.sharedTextures) {
      if (key.startsWith(`${prefixName}|`)) return tex;
    }
    return null;
  }

  textures(): Iterable<Texture> {
    return this.sharedTextures.values();
  }

  getSharedTextureCount(): number {
    return this.sharedTextures.size;
  }

  private deduplicateTexturesOnMaterial(mat: Material): void {
    const std = mat as MeshStandardMaterial;
    const slots = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'] as const;
    for (const slot of slots) {
      const tex = std[slot];
      if (!tex) continue;
      const img = tex.image as { currentSrc?: string; src?: string } | undefined;
      const srcId = tex.name || img?.currentSrc || img?.src || tex.uuid;
      const key = `${srcId}|${tex.colorSpace}|${tex.flipY ? 1 : 0}|${tex.wrapS}|${tex.wrapT}`;
      const existing = this.sharedTextures.get(key);
      if (existing && existing !== tex) {
        std[slot] = existing;
        tex.dispose();
      } else if (!existing) {
        tex.anisotropy = 4;
        this.sharedTextures.set(key, tex);
      }
    }
  }

  private canonicalizeMaterial(mat: Material): Material {
    this.deduplicateTexturesOnMaterial(mat);
    const std = mat as MeshStandardMaterial;
    std.vertexColors = true;
    if (mat.name in EMISSIVE_LIMITS) {
      std.emissiveIntensity = Math.min(std.emissiveIntensity, EMISSIVE_LIMITS[mat.name]!);
    }
    const isGlass = mat.transparent || mat.opacity < 0.99 || mat.name === 'glass';
    if (isGlass) {
      std.transparent = true;
      std.depthWrite = false;
      std.side = DoubleSide;
    }
    const sig = [
      mat.type,
      mat.name,
      std.color ? std.color.getHexString() : '',
      std.emissive ? std.emissive.getHexString() : '',
      (std.emissiveIntensity ?? 1).toFixed(3),
      (std.roughness ?? 1).toFixed(3),
      (std.metalness ?? 0).toFixed(3),
      mat.opacity.toFixed(3),
      mat.transparent ? '1' : '0',
      mat.side,
      std.map?.uuid ?? '-',
      std.normalMap?.uuid ?? '-',
      std.roughnessMap?.uuid ?? '-',
      std.aoMap?.uuid ?? '-',
      std.emissiveMap?.uuid ?? '-',
    ].join('|');

    const existing = this.canonicalMaterials.get(sig);
    if (existing) {
      if (existing !== mat) mat.dispose();
      return existing;
    }
    this.canonicalMaterials.set(sig, mat);
    this.ownedMaterials.push(mat);
    return mat;
  }

  private loadGlbFile(file: string): Promise<GLTF> {
    let promise = this.filePromises.get(file);
    if (!promise) {
      promise = MeshoptDecoder.ready.then(() => this.loader.loadAsync(`${this.baseUrl}/${file}`));
      this.filePromises.set(file, promise);
    }
    return promise;
  }

  /** Preloads every model needed for a list of placed items concurrently by distinct .glb file. */
  async preloadModels(names: readonly string[]): Promise<void> {
    await this.loadManifest();
    const unique = new Set<string>();
    for (const n of names) unique.add(this.resolveName(n));
    await Promise.all([...unique].map((n) => this.loadModel(n)));
  }

  async loadModel(name: string): Promise<LoadedModel> {
    await this.loadManifest();
    const canonical = this.resolveName(name);
    const cached = this.models.get(canonical);
    if (cached) return cached;

    const entry = this.entriesByName.get(canonical) ?? null;
    if (!entry) {
      const fb = this.createFallbackModel(canonical, null);
      this.models.set(canonical, fb);
      return fb;
    }

    try {
      const gltf = await this.loadGlbFile(entry.file);
      // Parse all top-level nodes from this GLB at once so sibling models are ready immediately.
      for (const child of gltf.scene.children) {
        const nodeName = rawNodeName(child);
        const siblingEntry =
          this.manifest?.models.find((m) => m.file === entry.file && m.node === nodeName) ?? null;
        const modelKey = siblingEntry ? siblingEntry.name : nodeName;
        if (!this.models.has(modelKey)) {
          this.models.set(modelKey, this.extractModelFromNode(modelKey, child, siblingEntry));
        }
      }
      const loaded = this.models.get(canonical);
      if (loaded) return loaded;
    } catch {
      // Fall through to grey box of matching manifest size.
    }

    const fb = this.createFallbackModel(canonical, entry);
    this.models.set(canonical, fb);
    return fb;
  }

  private extractModelFromNode(
    name: string,
    rootNode: Object3D,
    entry: ManifestModel | null,
  ): LoadedModel {
    const savedPos = rootNode.position.clone();
    const savedQuat = rootNode.quaternion.clone();
    const savedScale = rootNode.scale.clone();

    rootNode.position.set(0, 0, 0);
    rootNode.quaternion.identity();
    rootNode.scale.set(1, 1, 1);
    rootNode.updateMatrixWorld(true);

    const anchors = new Map<string, Matrix4>();
    const parts: ModelPart[] = [];
    const expectedAnchors = new Set(entry?.anchors ?? []);

    const visit = (obj: Object3D, doorPivot: Vector3 | null): void => {
      const rName = rawNodeName(obj);
      let nextDoorPivot = doorPivot;
      if (rName === 'door' && !nextDoorPivot) {
        nextDoorPivot = new Vector3().setFromMatrixPosition(obj.matrixWorld);
      }

      const isMesh = (obj as Mesh).isMesh === true;
      if (
        (!isMesh && obj !== rootNode) ||
        expectedAnchors.has(rName) ||
        rName.endsWith('_anchor') ||
        rName.startsWith('surface_') ||
        rName.startsWith('chair_')
      ) {
        anchors.set(rName, obj.matrixWorld.clone());
      }

      if (isMesh) {
        const mesh = obj as Mesh;
        const all = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        // A rack is dark until a server uses it; props.ts draws the lights of the busy ones.
        const rawMats = name.includes('server_rack') && all[0]?.name === 'led' ? [] : all;
        const geo = mesh.geometry;
        if (!geo.attributes['color']) {
          const count = geo.attributes['position']?.count ?? 0;
          const white = new Float32Array(count * 4).fill(1.0);
          geo.setAttribute('color', new Float32BufferAttribute(white, 4));
        }
        this.ownedGeometries.push(geo);

        if (rawMats.length > 1 && geo.groups.length > 0) {
          for (const grp of geo.groups) {
            const subMat = rawMats[grp.materialIndex ?? 0];
            if (!subMat) continue;
            const canonMat = this.canonicalizeMaterial(subMat);
            const subGeo = this.sliceGroupGeometry(geo, grp.start, grp.count);
            this.ownedGeometries.push(subGeo);
            parts.push({
              geometry: subGeo,
              material: canonMat,
              slotName: canonMat.name,
              localMatrix: mesh.matrixWorld.clone(),
              isGlass: canonMat.transparent || canonMat.name === 'glass',
              isDoorLeaf: nextDoorPivot !== null,
              doorPivot: nextDoorPivot,
            });
          }
        } else if (rawMats[0]) {
          const canonMat = this.canonicalizeMaterial(rawMats[0]);
          parts.push({
            geometry: geo,
            material: canonMat,
            slotName: canonMat.name,
            localMatrix: mesh.matrixWorld.clone(),
            isGlass: canonMat.transparent || canonMat.name === 'glass',
            isDoorLeaf: nextDoorPivot !== null,
            doorPivot: nextDoorPivot,
          });
        }
      }

      for (const ch of obj.children) visit(ch, nextDoorPivot);
    };

    visit(rootNode, null);

    rootNode.position.copy(savedPos);
    rootNode.quaternion.copy(savedQuat);
    rootNode.scale.copy(savedScale);
    rootNode.updateMatrixWorld(true);
    // Wall clocks get live hands (clock-hands.ts).
    stripHands(name, parts);

    return {
      name,
      entry,
      isFallback: false,
      size: entry?.size ?? [1, 1, 1],
      parts,
      anchors,
    };
  }

  private sliceGroupGeometry(geo: BufferGeometry, start: number, count: number): BufferGeometry {
    const sub = geo.clone();
    if (sub.index) {
      const src = sub.index.array.slice(start, start + count);
      sub.setIndex(Array.from(src));
    } else {
      sub.setDrawRange(start, count);
    }
    sub.clearGroups();
    return sub;
  }

  createFallbackModel(name: string, entry: ManifestModel | null): LoadedModel {
    const inferred = inferFallbackSpec(name);
    const size = entry?.size ?? inferred.size;
    const placement = entry?.placement[0] ?? inferred.placement;
    const type = entry?.type ?? inferred.type;
    const [w, h, d] = size;

    const geo = new BoxGeometry(w, h, d);
    let dy = h / 2;
    let dz = 0;
    if (type === 'floor') {
      dy = -h / 2;
    } else if (placement === 'wall') {
      dy = 0;
      dz = d / 2;
    } else if (placement === 'ceiling') {
      dy = -h / 2;
    }
    geo.translate(0, dy, dz);
    const count = geo.attributes['position']?.count ?? 0;
    geo.setAttribute('color', new Float32BufferAttribute(new Float32Array(count * 4).fill(1.0), 4));
    this.ownedGeometries.push(geo);

    const isGlass = type.startsWith('glass_') && type !== 'glass_corner';
    const mat = isGlass ? this.glassMaterial : this.fallbackMaterial;

    const anchors = new Map<string, Matrix4>();
    if (type === 'desk' || type === 'desk_lead') {
      anchors.set('seat_anchor', new Matrix4().makeTranslation(0, 0.46, d / 2 + 0.35));
      anchors.set('keyboard_anchor', new Matrix4().makeTranslation(0, h, d * 0.2));
      anchors.set('monitor_anchor', new Matrix4().makeTranslation(0, h, -d * 0.2));
      anchors.set('surface_1', new Matrix4().makeTranslation(-w * 0.32, h, 0));
      anchors.set('surface_2', new Matrix4().makeTranslation(w * 0.32, h, 0));
    } else if (type.includes('chair') || type === 'sofa' || type === 'armchair' || type === 'pouf') {
      anchors.set('seat_anchor', new Matrix4().makeTranslation(0, 0.46, 0));
    } else if (type === 'wall_window') {
      anchors.set('window_anchor', new Matrix4().makeTranslation(0, 1.95, 0));
      anchors.set('surface_1', new Matrix4().makeTranslation(-0.4, 0.85, 0.16));
      anchors.set('surface_2', new Matrix4().makeTranslation(0, 0.85, 0.16));
      anchors.set('surface_3', new Matrix4().makeTranslation(0.4, 0.85, 0.16));
    } else if (entry) {
      for (const a of entry.anchors) {
        anchors.set(a, new Matrix4().makeTranslation(0, a.includes('seat') ? 0.46 : h, 0));
      }
    }

    return {
      name,
      entry,
      isFallback: true,
      size,
      parts: [
        {
          geometry: geo,
          material: mat,
          slotName: isGlass ? 'glass' : 'primary',
          localMatrix: new Matrix4(),
          isGlass,
          isDoorLeaf: false,
          doorPivot: null,
        },
      ],
      anchors,
    };
  }

  async loadAgentAssets(): Promise<LoadedRigData> {
    await this.loadManifest();
    const rigGltf = await this.loadGlbFile('agents/agent_rig.glb');
    rigGltf.scene.traverse((obj) => {
      if ((obj as Mesh).isMesh) {
        const mesh = obj as Mesh;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const m of mats) if (m) this.deduplicateTexturesOnMaterial(m);
      }
    });

    const bodies = new Map<string, Object3D>();
    for (const provider of ['anthropic', 'openai', 'google', 'opencode', 'cursor'] as const) {
      try {
        const bodyGltf = await this.loadGlbFile(`agents/body_${provider}.glb`);
        const node =
          bodyGltf.scene.children.find((c) => rawNodeName(c) === `body_${provider}`) ??
          bodyGltf.scene.children[0] ??
          bodyGltf.scene;
        bodies.set(provider, node);
      } catch {
        // Fallback emblem is built by AgentLayer when a body file is absent.
      }
    }

    return {
      rigScene: rigGltf.scene,
      animations: rigGltf.animations,
      bodies,
    };
  }

  /** Computes world-space anchor matrices for a placed model. */
  getWorldAnchors(model: LoadedModel, item: PlacedModel): Map<string, Matrix4> {
    const world = composePlacementMatrix(item);
    const out = new Map<string, Matrix4>();
    for (const [aName, localMat] of model.anchors) {
      out.set(aName, new Matrix4().multiplyMatrices(world, localMat));
    }
    return out;
  }

  private resolveSlotMaterial(base: Material, slotName: string, slots?: ColorSlots): Material {
    if (!slots || !COLOR_SLOTS.has(slotName)) return base;
    const hex = slots[slotName as keyof ColorSlots];
    if (!hex) return base;

    const col = new Color(hex);
    const key = `${base.uuid}|${col.getHexString()}`;
    let variant = this.coloredMaterials.get(key);
    if (!variant) {
      const cloned = base.clone() as MeshStandardMaterial;
      cloned.color.copy(col);
      variant = cloned;
      this.coloredMaterials.set(key, variant);
      this.ownedMaterials.push(variant);
    }
    return variant;
  }

  /**
   * Builds the static opaque group and transparent glass group for an office:
   * - Repeated models (>= instancingThreshold with matching model + palette + door angle) use InstancedMesh.
   * - Low-count models (< instancingThreshold) are merged by shared Material into one BufferGeometry per material.
   */
  async buildOfficeBatch(
    items: readonly PlacedModel[],
    defaultPalette?: ColorSlots,
    instancingThreshold = 8,
  ): Promise<OfficeBatch> {
    await this.preloadModels(items.map((i) => i.name));
    const pause = createPauser();

    interface ResolvedItem {
      index: number;
      item: PlacedModel;
      model: LoadedModel;
      worldMatrix: Matrix4;
      slots: ColorSlots | undefined;
      groupKey: string;
    }

    const resolved: ResolvedItem[] = [];
    const anchorsByItem = new Map<string, Map<string, Matrix4>>();
    const lamps: LampPoint[] = [];

    for (let i = 0; i < items.length; i++) {
      const item = items[i]!;
      const model = await this.loadModel(item.name);
      const worldMatrix = composePlacementMatrix(item);
      const slots: ColorSlots | undefined =
        defaultPalette || item.colors ? { ...defaultPalette, ...item.colors } : undefined;
      const colorKey = slots
        ? `${slots.primary ?? ''}|${slots.secondary ?? ''}|${slots.accent ?? ''}`
        : '';
      const doorKey = item.doorAngle ? item.doorAngle.toFixed(3) : '0';
      const groupKey = `${model.name}::${colorKey}::${doorKey}`;

      const itemAnchors = new Map<string, Matrix4>();
      for (const [aName, localA] of model.anchors) {
        itemAnchors.set(aName, new Matrix4().multiplyMatrices(worldMatrix, localA));
      }
      anchorsByItem.set(item.id ?? String(i), itemAnchors);

      const lightAnchor = itemAnchors.get('light_anchor');
      const kind: LampPoint['kind'] | null = lightAnchor
        ? model.name.includes('desk_lamp')
          ? 'desk_lamp'
          : 'lamp'
        : model.name.includes('neon_')
          ? 'neon'
          : model.name.includes('wall_screen')
            ? 'screen'
            : null;
      if (kind) {
        const p = new Vector3().setFromMatrixPosition(lightAnchor ?? worldMatrix);
        const onWall = kind === 'neon' || kind === 'screen' || model.entry?.placement[0] === 'wall';
        const yaw = item.rotation ?? 0;
        lamps.push({
          x: p.x,
          y: p.y,
          z: p.z,
          nx: onWall ? Math.sin(yaw) : 0,
          nz: onWall ? Math.cos(yaw) : 0,
          kind,
        });
      }

      resolved.push({ index: i, item, model, worldMatrix, slots, groupKey });
    }

    const groups = new Map<string, ResolvedItem[]>();
    for (const r of resolved) {
      let arr = groups.get(r.groupKey);
      if (!arr) {
        arr = [];
        groups.set(r.groupKey, arr);
      }
      arr.push(r);
    }

    const opaqueGroup = new Group();
    opaqueGroup.name = 'office_static_opaque';
    const glassGroup = new Group();
    glassGroup.name = 'office_glass_overlay';

    const batchDisposables: Array<{ dispose: () => void }> = [];
    const opaqueMergeBuckets = new Map<Material, BufferGeometry[]>();
    const glassMergeBuckets = new Map<Material, BufferGeometry[]>();

    let instancedCount = 0;
    let mergedMeshCount = 0;

    const partTransform = new Matrix4();
    const hingeMat = new Matrix4();
    const hingeBack = new Matrix4();
    const hingeRot = new Matrix4();

    const computePartWorld = (
      itemWorld: Matrix4,
      part: ModelPart,
      doorAngle: number | undefined,
    ): Matrix4 => {
      if (part.isDoorLeaf && part.doorPivot && doorAngle) {
        hingeBack.makeTranslation(-part.doorPivot.x, -part.doorPivot.y, -part.doorPivot.z);
        hingeRot.makeRotationY(doorAngle);
        hingeMat.makeTranslation(part.doorPivot.x, part.doorPivot.y, part.doorPivot.z);
        hingeMat.multiply(hingeRot).multiply(hingeBack);
        return partTransform.copy(itemWorld).multiply(hingeMat).multiply(part.localMatrix);
      }
      return partTransform.multiplyMatrices(itemWorld, part.localMatrix);
    };

    const threshold = Math.max(2, instancingThreshold);
    for (const groupItems of groups.values()) {
      await pause();
      const first = groupItems[0]!;
      if (groupItems.length >= threshold) {
        // High-repetition model: instance each primitive sub-mesh across all occurrences.
        for (const part of first.model.parts) {
          const mat = part.isGlass
            ? this.glassMaterial
            : this.resolveSlotMaterial(part.material, part.slotName, first.slots);
          const inst = new InstancedMesh(part.geometry, mat, groupItems.length);
          for (let idx = 0; idx < groupItems.length; idx++) {
            const entry = groupItems[idx]!;
            const m = computePartWorld(entry.worldMatrix, part, entry.item.doorAngle);
            inst.setMatrixAt(idx, m);
          }
          inst.instanceMatrix.needsUpdate = true;
          inst.computeBoundingBox();
          inst.computeBoundingSphere();
          if (part.isGlass) {
            inst.castShadow = false;
            inst.receiveShadow = false;
            inst.renderOrder = 10;
            glassGroup.add(inst);
          } else {
            inst.castShadow = true;
            inst.receiveShadow = true;
            opaqueGroup.add(inst);
          }
          batchDisposables.push(inst);
          instancedCount++;
        }
      } else {
        // Low-count occurrences: normalize and merge into shared per-material buckets.
        for (const entry of groupItems) {
          for (const part of entry.model.parts) {
            const mat = part.isGlass
              ? this.glassMaterial
              : this.resolveSlotMaterial(part.material, part.slotName, entry.slots);
            const m = computePartWorld(entry.worldMatrix, part, entry.item.doorAngle);
            const normGeo = normalizeGeometryForMerge(part.geometry, m);
            const targetBuckets = part.isGlass ? glassMergeBuckets : opaqueMergeBuckets;
            let bucket = targetBuckets.get(mat);
            if (!bucket) {
              bucket = [];
              targetBuckets.set(mat, bucket);
            }
            bucket.push(normGeo);
          }
        }
      }
    }

    const flushBuckets = async (
      buckets: Map<Material, BufferGeometry[]>,
      isGlass: boolean,
    ): Promise<void> => {
      for (const [mat, geos] of buckets) {
        await pause();
        const merged = geos.length === 1 ? geos[0]! : mergeGeometries(geos, false);
        if (geos.length > 1) {
          for (const g of geos) g.dispose();
        }
        if (!merged) continue;
        merged.computeBoundingBox();
        merged.computeBoundingSphere();
        const mesh = new Mesh(merged, mat);
        if (isGlass) {
          mesh.castShadow = false;
          mesh.receiveShadow = false;
          mesh.renderOrder = 10;
          glassGroup.add(mesh);
        } else {
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          opaqueGroup.add(mesh);
        }
        batchDisposables.push(merged);
        mergedMeshCount++;
      }
    };

    await flushBuckets(opaqueMergeBuckets, false);
    await flushBuckets(glassMergeBuckets, true);

    return {
      opaqueGroup,
      glassGroup,
      lamps,
      anchorsByItem,
      instancedCount,
      mergedMeshCount,
      dispose: () => {
        for (const d of batchDisposables) d.dispose();
        opaqueGroup.clear();
        glassGroup.clear();
      },
    };
  }

  dispose(): void {
    for (const g of this.ownedGeometries) g.dispose();
    for (const m of this.ownedMaterials) m.dispose();
    for (const t of this.sharedTextures.values()) t.dispose();
    this.ownedGeometries.length = 0;
    this.ownedMaterials.length = 0;
    this.sharedTextures.clear();
    this.canonicalMaterials.clear();
    this.coloredMaterials.clear();
    this.models.clear();
    this.filePromises.clear();
  }
}
