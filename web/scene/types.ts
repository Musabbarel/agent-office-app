import type { Weather } from '../weather.ts';
import type { Group, Matrix4 } from 'three';

export type QualityLevel = 'low' | 'medium' | 'high';
export type QualityMode = QualityLevel | 'auto';
/** 'simple': glow baked into the office picture plus soft sprites; 'full': real bloom every frame. */
export type GlowMode = 'off' | 'simple' | 'full';

/** Switches of the owner; what is left out follows the quality level (glow: 'simple'). */
export interface SceneEffects {
  glow?: GlowMode;
  agentShadows?: boolean;
  /** Dust in the light. */
  particles?: boolean;
}

export type AgentProvider = 'anthropic' | 'openai' | 'google' | 'opencode' | 'cursor';
export type AgentVisualStatus = 'working' | 'waiting' | 'error' | 'idle' | 'home';

export interface ColorSlots {
  primary?: string;
  secondary?: string;
  accent?: string;
}

export interface PlacedModel {
  id?: string;
  /** Asset name from manifest.json, e.g. 'furniture/industrial_loft/desk_a'. */
  name: string;
  x: number;
  y?: number;
  z: number;
  /** Rotation around +Y in radians (0 faces +Z). */
  rotation?: number;
  scale?: number;
  colors?: ColorSlots;
  /** Optional hinge angle in radians for models with a 'door' leaf node. */
  doorAngle?: number;
}

export interface OfficeBounds {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

export interface OfficeSceneData {
  /** An opening in an upper floor, down which the stairs show. */
  stairwell?: { x: number; z: number; w: number; d: number };
  bounds: OfficeBounds;
  walls?: readonly PlacedModel[];
  floors?: readonly PlacedModel[];
  items: readonly PlacedModel[];
  palette?: ColorSlots;
  lighting?: 'morning' | 'day' | 'evening' | 'night';
  surroundings?: 'city' | 'garden' | 'waterside' | 'none';
  /** Which storey this is (0 = ground floor): the landscape outside stays at ground level. */
  level?: number;
  /** Outer wall below the floor (default 'brick'). */
  facade?: 'brick' | 'plaster' | 'concrete' | 'planks';
}

export interface SceneAgentInput {
  /** The visiting child: half size, no ring, not counted and not picked. */
  child?: boolean;
  id: string;
  provider: AgentProvider;
  x: number;
  y?: number;
  z: number;
  /** Facing angle around +Y in radians (0 faces +Z). */
  rotation?: number;
  /** Animation clip name from spec B4; missing clips fall back to closest existing clip. */
  clip?: string;
  status?: AgentVisualStatus;
  /** Overheating reddening 0..1. */
  heat?: number;
  /** Optional custom ring/accent hex colour. */
  color?: string;
  /** Optional animation time offset in seconds. */
  phase?: number;
  /** Playback speed of the clip (default 1); walking faster than the clip was made for. */
  rate?: number;
}

export interface ManifestClip {
  name: string;
  seconds: number;
  loop: boolean;
}

export interface ManifestModel {
  name: string;
  file: string;
  node: string;
  type: string;
  style: string | null;
  variation: string | null;
  size: [number, number, number];
  triangles: number;
  placement: string[];
  anchors: string[];
  clips?: ManifestClip[];
  fps?: number;
}

export interface AssetManifest {
  version: number;
  models: ManifestModel[];
}

export interface LampPoint {
  x: number;
  y: number;
  z: number;
  /** Direction away from the wall it hangs on (0, 0 when free-standing). */
  nx: number;
  nz: number;
  kind: 'lamp' | 'desk_lamp' | 'neon' | 'screen';
}

export interface OfficeBatch {
  opaqueGroup: Group;
  glassGroup: Group;
  lamps: LampPoint[];
  anchorsByItem: Map<string, Map<string, Matrix4>>;
  instancedCount: number;
  mergedMeshCount: number;
  dispose: () => void;
}

export interface SceneStats {
  quality: QualityLevel;
  qualityMode: QualityMode;
  fps: number;
  cpuMs: number;
  gpuMs: number | null;
  staticRedraws: number;
  staticBuildMs: number;
  staticMaxSliceMs: number;
  firstPictureMs: number;
  /** The first picture came from the browser's store. */
  restored: boolean;
  effects: Required<SceneEffects>;
  lastInvalidation: string;
  drawCalls: number;
  triangles: number;
  staticDrawCalls: number;
  staticTriangles: number;
  agentCount: number;
  visibleAgents: number;
  renderer: string;
}

export interface OfficeSceneOptions {
  assetsBaseUrl?: string;
  quality?: QualityMode;
  effects?: SceneEffects;
  /** Ignore the frame rate caps (useful for raw FPS benchmarking). */
  uncappedFps?: boolean;
  /** Keep finished pictures in IndexedDB so a reload shows the office at once (default true). */
  storePictures?: boolean;
  /** Test hooks of the scene lab: another clock and made-up weather. Never a setting. */
  now?: () => Date;
  weather?: Weather;
}
