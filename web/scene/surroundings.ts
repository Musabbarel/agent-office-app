import {
  AdditiveBlending,
  BoxGeometry,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Points,
  RepeatWrapping,
  ShaderMaterial,
  Texture,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { AssetLibrary } from './assets.ts';
import type { OfficeBounds } from './types.ts';

function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function setWorldBoxUvs(geo: BoxGeometry, w: number, h: number, d: number, tu: number, tv: number): void {
  const pos = geo.getAttribute('position');
  const norm = geo.getAttribute('normal');
  const uv = geo.getAttribute('uv');
  if (!pos || !norm || !uv) return;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + w * 0.5;
    const y = pos.getY(i) + h * 0.5;
    const z = pos.getZ(i) + d * 0.5;
    const nx = Math.abs(norm.getX(i));
    const ny = Math.abs(norm.getY(i));
    if (ny > 0.5) {
      uv.setXY(i, x / tu, z / tv);
    } else if (nx > 0.5) {
      uv.setXY(i, z / tu, y / tv);
    } else {
      uv.setXY(i, x / tu, y / tv);
    }
  }
  uv.needsUpdate = true;
}

function cloneRepeatTexture(src: Texture | null): Texture | null {
  if (!src) return null;
  src.wrapS = RepeatWrapping;
  src.wrapT = RepeatWrapping;
  return src;
}

export interface SurroundingsHandle {
  group: Group;
  dispose: () => void;
}

export type FacadeMaterial = 'brick' | 'plaster' | 'concrete' | 'planks';

/** Tints of the outer wall over its texture; also the plain colour when no model brought the texture along. */
const FACADE_COLORS: Record<FacadeMaterial, string> = {
  brick: '#a8746a',
  plaster: '#cdbfb2',
  concrete: '#a6a3a6',
  planks: '#a88a70',
};

/**
 * Builds the cutaway building shell below Y = 0 with glowing
 * lower-storey windows and the calm hazy evening city skyline outside.
 */
export function buildSurroundings(
  bounds: OfficeBounds,
  assets: AssetLibrary,
  kind: 'city' | 'garden' | 'waterside' | 'none' = 'city',
  facade: FacadeMaterial = 'brick',
  /** The landscape is a model among the office's items: build only the building shell. */
  modelled = false,
  well?: { x: number; z: number; w: number; d: number },
): SurroundingsHandle {
  const group = new Group();
  group.name = 'surroundings';
  const disposables: Array<{ dispose: () => void }> = [];

  if (kind === 'none') {
    return { group, dispose: () => {} };
  }

  const w = Math.max(2, bounds.maxX - bounds.minX);
  const d = Math.max(2, bounds.maxZ - bounds.minZ);
  const cx = (bounds.minX + bounds.maxX) * 0.5;
  const cz = (bounds.minZ + bounds.maxZ) * 0.5;

  // 1. Cutaway exterior brick facade below the office floor + stone coping ledge.
  // The modelled city lies far below; the building has to reach down to it.
  const facadeH = modelled && kind === 'city' ? 22 : 8.5;
  // The building under the floor is solid, except down a stairwell.
  const slab = (width: number, height: number, depth: number, tileU: number, tileV: number): BufferGeometry => {
    const block = (x0: number, x1: number, z0: number, z1: number): BufferGeometry => {
      const geo = new BoxGeometry(x1 - x0, height, z1 - z0);
      setWorldBoxUvs(geo, x1 - x0, height, z1 - z0, tileU, tileV);
      return geo.translate((x0 + x1) / 2 - cx, 0, (z0 + z1) / 2 - cz);
    };
    const [left, right, back, front] = [cx - width / 2, cx + width / 2, cz - depth / 2, cz + depth / 2];
    if (!well) return block(left, right, back, front);
    const parts = [
      block(left, right, back, well.z), block(left, right, well.z + well.d, front),
      block(left, well.x, well.z, well.z + well.d), block(well.x + well.w, right, well.z, well.z + well.d),
    ];
    const merged = mergeGeometries(parts, false);
    for (const part of parts) part.dispose();
    return merged;
  };
  const facadeGeo = slab(w + 0.3, facadeH, d + 0.3, 1.5, 1.2);
  const wallMap = cloneRepeatTexture(assets.getSharedTexture(`${facade}_color`));
  const wallNrm = cloneRepeatTexture(assets.getSharedTexture(`${facade}_normal`));
  const wallOrm = cloneRepeatTexture(assets.getSharedTexture(`${facade}_orm`));
  const facadeMat = new MeshStandardMaterial({
    color: FACADE_COLORS[facade],
    map: wallMap,
    normalMap: wallNrm,
    roughnessMap: wallOrm,
    metalnessMap: wallOrm,
    aoMap: wallOrm,
    roughness: 0.92,
    metalness: 0.04,
  });
  const facadeMesh = new Mesh(facadeGeo, facadeMat);
  facadeMesh.position.set(cx, -facadeH * 0.5 - 0.12, cz);
  facadeMesh.receiveShadow = true;
  group.add(facadeMesh);
  disposables.push(facadeGeo, facadeMat);

  const copingGeo = slab(w + 0.62, 0.22, d + 0.62, 1.0, 1.0);
  const copingMat = new MeshStandardMaterial({
    color: '#5a6076',
    map: cloneRepeatTexture(assets.getSharedTexture('metal_color')),
    normalMap: cloneRepeatTexture(assets.getSharedTexture('metal_normal')),
    roughness: 0.62,
    metalness: 0.45,
  });
  const copingMesh = new Mesh(copingGeo, copingMat);
  copingMesh.position.set(cx, -0.22, cz);
  copingMesh.castShadow = true;
  copingMesh.receiveShadow = true;
  group.add(copingMesh);
  disposables.push(copingGeo, copingMat);

  // Lower-storey glowing loft windows along the two cutaway front faces (+Z and +X).
  const glowGeos: BufferGeometry[] = [];
  const frameGeos: BufferGeometry[] = [];
  const sillGeos: BufferGeometry[] = [];
  const addFacadeWindow = (wx: number, wy: number, wz: number, rotY: number): void => {
    const m = new Matrix4().makeRotationY(rotY).setPosition(wx, wy, wz);
    const pane = new BoxGeometry(1.05, 1.9, 0.04);
    pane.applyMatrix4(m);
    glowGeos.push(pane);

    for (let i = 0; i < 5; i++) {
      const bar = new BoxGeometry(0.05, 1.95, 0.09);
      bar.translate(-0.525 + i * 0.2625, 0, 0.015);
      bar.applyMatrix4(m);
      frameGeos.push(bar);
    }
    for (let i = 0; i < 6; i++) {
      const bar = new BoxGeometry(1.1, 0.05, 0.08);
      bar.translate(0, -0.95 + i * 0.38, 0.015);
      bar.applyMatrix4(m);
      frameGeos.push(bar);
    }
    const sill = new BoxGeometry(1.35, 0.1, 0.28);
    sill.translate(0, -1.02, 0.05);
    sill.applyMatrix4(m);
    sillGeos.push(sill);
  };

  const countX = Math.max(1, Math.floor(w / 2.0));
  const stepX = w / countX;
  for (let k = 0; k < countX; k++) {
    addFacadeWindow(bounds.minX + (k + 0.5) * stepX, -2.35, bounds.maxZ + 0.15, 0);
    addFacadeWindow(bounds.minX + (k + 0.5) * stepX, -5.35, bounds.maxZ + 0.15, 0);
  }
  const countZ = Math.max(1, Math.floor(d / 2.15));
  const stepZ = d / countZ;
  for (let k = 0; k < countZ; k++) {
    addFacadeWindow(bounds.maxX + 0.15, -2.35, bounds.minZ + (k + 0.5) * stepZ, Math.PI * 0.5);
    addFacadeWindow(bounds.maxX + 0.15, -5.35, bounds.minZ + (k + 0.5) * stepZ, Math.PI * 0.5);
  }

  const mergedGlow = mergeGeometries(glowGeos, false);
  const mergedFrames = mergeGeometries(frameGeos, false);
  const mergedSills = mergeGeometries(sillGeos, false);
  for (const g of [...glowGeos, ...frameGeos, ...sillGeos]) g.dispose();

  const winGlowMat = new MeshStandardMaterial({
    color: '#ffe2ad',
    emissive: '#ffcf8a',
    emissiveIntensity: 0.95,
    roughness: 0.35,
  });
  const winFrameMat = new MeshStandardMaterial({
    color: '#1b1c22',
    roughness: 0.55,
    metalness: 0.55,
  });

  if (mergedGlow) {
    group.add(new Mesh(mergedGlow, winGlowMat));
    disposables.push(mergedGlow);
  }
  if (mergedFrames) {
    group.add(new Mesh(mergedFrames, winFrameMat));
    disposables.push(mergedFrames);
  }
  if (mergedSills) {
    group.add(new Mesh(mergedSills, copingMat));
    disposables.push(mergedSills);
  }
  disposables.push(winGlowMat, winFrameMat);

  if (modelled) {
    return {
      group,
      dispose: () => {
        for (const item of disposables) item.dispose();
        group.clear();
      },
    };
  }

  // 2. Calm hazy evening city outside.
  const rng = mulberry32(6031);
  const cityTowerGeo = new BoxGeometry(1, 1, 1);
  const cityMat = new MeshStandardMaterial({
    color: kind === 'waterside' ? '#5b6a86' : kind === 'garden' ? '#66705f' : '#80586f',
    roughness: 1,
    metalness: 0,
  });
  // Windows are laid out in metres on the walls, so they stay square on every block size.
  cityMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCity;\nvarying vec3 vCityN;')
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vCity = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        vCityN = objectNormal;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vCity;
        varying vec3 vCityN;
        float cityHash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }`,
      )
      .replace(
        '#include <opaque_fragment>',
        `
        float far = smoothstep(12.0, 60.0, length(vCity.xz - vec2(${cx.toFixed(1)}, ${cz.toFixed(1)})));
        float low = smoothstep(-8.0, -30.0, vCity.y);
        float haze = clamp(far * 0.5 + low * 0.6, 0.0, 0.9);
        if (abs(vCityN.y) < 0.5) {
          vec2 w = vec2(abs(vCityN.x) > 0.5 ? vCity.z : vCity.x, vCity.y) / vec2(0.42, 0.52);
          vec2 cell = floor(w);
          vec2 f = abs(fract(w) - 0.5);
          float pane = step(f.x, 0.26) * step(f.y, 0.27);
          float r = cityHash(vec3(cell, dot(vCityN, vec3(3.0, 5.0, 7.0))));
          float lit = step(0.62, r);
          outgoingLight = mix(outgoingLight, outgoingLight * 0.62, pane);
          outgoingLight += vec3(1.0, 0.74, 0.42) * pane * lit * (0.18 + 0.5 * fract(r * 17.0)) * (1.0 - haze * 0.75);
        }
        outgoingLight = mix(outgoingLight, vec3(0.13, 0.062, 0.105), haze);
        #include <opaque_fragment>
        `,
      );
  };

  const roofMat = new MeshStandardMaterial({
    color: '#8a5f70',
    roughness: 0.94,
    metalness: 0.02,
  });

  const towerMatrices: Matrix4[] = [];
  const roofMatrices: Matrix4[] = [];
  const tmpM = new Matrix4();
  const tmpScale = new Vector3();
  const tmpPos = new Vector3();
  const baseFloorY = -34;

  for (let ix = -11; ix <= 11; ix++) {
    for (let iz = -11; iz <= 11; iz++) {
      const bx = cx + ix * 4.7 + (rng() - 0.5) * 1.3;
      const bz = cz + iz * 4.7 + (rng() - 0.5) * 1.3;
      if (
        bx > bounds.minX - 5.8 &&
        bx < bounds.maxX + 5.8 &&
        bz > bounds.minZ - 5.8 &&
        bz < bounds.maxZ + 5.8
      ) {
        continue;
      }
      const bw = 2.4 + rng() * 1.1;
      const bd = 2.4 + rng() * 1.1;
      const bh = 9 + rng() * 18;
      tmpPos.set(bx, baseFloorY + bh * 0.5, bz);
      tmpScale.set(bw, bh, bd);
      tmpM.makeScale(tmpScale.x, tmpScale.y, tmpScale.z).setPosition(tmpPos);
      towerMatrices.push(tmpM.clone());

      tmpPos.set(bx + (rng() - 0.5) * 0.7, baseFloorY + bh + 0.35, bz + (rng() - 0.5) * 0.7);
      tmpM.makeScale(0.85, 0.7, 0.85).setPosition(tmpPos);
      roofMatrices.push(tmpM.clone());
    }
  }

  const towers = new InstancedMesh(cityTowerGeo, cityMat, towerMatrices.length);
  for (let i = 0; i < towerMatrices.length; i++) towers.setMatrixAt(i, towerMatrices[i]!);
  towers.instanceMatrix.needsUpdate = true;
  towers.receiveShadow = false;
  towers.castShadow = false;
  towers.computeBoundingSphere();
  group.add(towers);

  const roofGeo = new BoxGeometry(1, 1, 1);
  const roofs = new InstancedMesh(roofGeo, roofMat, roofMatrices.length);
  for (let i = 0; i < roofMatrices.length; i++) roofs.setMatrixAt(i, roofMatrices[i]!);
  roofs.instanceMatrix.needsUpdate = true;
  roofs.computeBoundingSphere();
  group.add(roofs);

  const groundGeo = new BoxGeometry(280, 1, 280);
  const groundMat = new MeshStandardMaterial({ color: '#4a2f45', roughness: 1.0 });
  const ground = new Mesh(groundGeo, groundMat);
  ground.position.set(cx, baseFloorY - 0.5, cz);
  group.add(ground);

  disposables.push(cityTowerGeo, cityMat, roofGeo, roofMat, towers, roofs, groundGeo, groundMat);

  return {
    group,
    dispose: () => {
      for (const item of disposables) item.dispose();
      group.clear();
    },
  };
}

/** Lightweight warm golden dust motes floating lazily inside the window sunbeams. */
export class SunbeamParticles {
  readonly points: Points;
  private readonly geometry: BufferGeometry;
  private readonly material: ShaderMaterial;
  private count = 0;
  private bounds: OfficeBounds = { minX: 0, minZ: 0, maxX: 14, maxZ: 11 };

  constructor(maxCount = 120) {
    this.geometry = new BufferGeometry();
    const positions = new Float32Array(maxCount * 3);
    const seeds = new Float32Array(maxCount);
    const rng = mulberry32(991);
    for (let i = 0; i < maxCount; i++) {
      seeds[i] = rng();
    }
    this.geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
    this.geometry.setAttribute('aSeed', new Float32BufferAttribute(seeds, 1));

    this.material = new ShaderMaterial({
      transparent: true,
      depthTest: true,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: false,
      uniforms: {
        uTime: { value: 0 },
      },
      vertexShader: `
        attribute float aSeed;
        uniform float uTime;
        varying float vAlpha;
        void main() {
          vec3 p = position;
          p.x += sin(uTime * 0.35 + aSeed * 19.0) * 0.16;
          p.y += mod(uTime * 0.045 + aSeed * 2.2, 2.2) - 1.1;
          p.z += cos(uTime * 0.28 + aSeed * 13.0) * 0.16;
          vAlpha = (0.28 + 0.45 * sin(uTime * 1.1 + aSeed * 31.0)) * smoothstep(0.15, 0.7, p.y) * smoothstep(3.2, 2.2, p.y);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = 3.2 + aSeed * 2.4;
        }
      `,
      fragmentShader: `
        varying float vAlpha;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          float r = dot(d, d);
          if (r > 0.25) discard;
          float soft = pow(1.0 - r * 4.0, 1.8);
          gl_FragColor = vec4(vec3(1.25, 0.88, 0.52) * soft * max(0.0, vAlpha), soft * max(0.0, vAlpha));
        }
      `,
    });

    this.points = new Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 20;
    this.setBounds(this.bounds, 44);
  }

  setBounds(bounds: OfficeBounds, activeCount = this.count): void {
    this.bounds = bounds;
    const pos = this.geometry.getAttribute('position') as Float32BufferAttribute;
    const maxCount = pos.count;
    this.count = Math.max(0, Math.min(maxCount, activeCount));
    const rng = mulberry32(417);
    const w = Math.max(2, bounds.maxX - bounds.minX - 1.2);
    const d = Math.max(2, Math.min(5.5, (bounds.maxZ - bounds.minZ) * 0.65));
    for (let i = 0; i < maxCount; i++) {
      pos.setXYZ(
        i,
        bounds.minX + 0.6 + rng() * w,
        1.25 + (rng() - 0.5) * 0.9,
        bounds.minZ + 0.5 + rng() * d,
      );
    }
    pos.needsUpdate = true;
    this.geometry.setDrawRange(0, this.count);
    this.points.visible = this.count > 0;
  }

  setCount(activeCount: number): void {
    this.setBounds(this.bounds, activeCount);
  }

  update(timeSeconds: number): void {
    this.material.uniforms['uTime']!.value = timeSeconds;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
