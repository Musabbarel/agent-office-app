import { Box3, InstancedMesh, Mesh, Object3D, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  AssetLibrary,
  AutoQualityController,
  CLIP_FALLBACKS,
  IsoViewportCamera,
  WALK_SPEED,
  isSoftwareRenderer,
  rawNodeName,
  resolveClipName,
  resolveEffects,
  targetFps,
  type AssetManifest,
} from '../web/scene/index.ts';
import { pictureKey } from '../web/scene/picture-store.ts';
import { evaluateWalkerLoop } from '../web/scene/loft-layout.ts';

const TEST_MANIFEST: AssetManifest = {
  version: 1,
  models: [
    {
      name: 'furniture/scandinavian/desk_a',
      file: 'furniture/scandinavian/missing.glb',
      node: 'desk_a',
      type: 'desk',
      style: 'scandinavian',
      variation: 'a',
      size: [1.85, 0.75, 0.92],
      triangles: 12,
      placement: ['floor'],
      anchors: ['seat_anchor', 'keyboard_anchor', 'monitor_anchor'],
    },
    {
      name: 'architecture/floors/wood_planks_a',
      file: 'architecture/floors/missing.glb',
      node: 'wood_planks_a',
      type: 'floor',
      style: null,
      variation: 'a',
      size: [1.0, 0.1, 1.0],
      triangles: 12,
      placement: ['floor'],
      anchors: [],
    },
    {
      name: 'decor/wall_art/poster_a',
      file: 'decor/wall_art/missing.glb',
      node: 'poster_a',
      type: 'wall_art',
      style: null,
      variation: 'a',
      size: [0.6, 0.8, 0.04],
      triangles: 12,
      placement: ['wall'],
      anchors: [],
    },
    {
      name: 'architecture/glass/wood_panel_a',
      file: 'architecture/glass/missing.glb',
      node: 'wood_panel_a',
      type: 'glass_wall',
      style: null,
      variation: 'a',
      size: [0.5, 2.5, 0.06],
      triangles: 12,
      placement: ['floor'],
      anchors: [],
    },
  ],
};

describe('web/scene asset loader, batching, clips, camera, and quality', () => {
  it('reads userData.name ahead of Three.js deduplicated node names', () => {
    const obj = new Object3D();
    obj.name = 'seat_anchor_1';
    obj.userData = { name: 'seat_anchor' };
    expect(rawNodeName(obj)).toBe('seat_anchor');
  });

  it('builds grey-box fallbacks of exact size and origin convention for missing models', async () => {
    const lib = new AssetLibrary('http://127.0.0.1:9/no-models', TEST_MANIFEST);

    const desk = await lib.loadModel('furniture/scandinavian/desk_a');
    expect(desk.isFallback).toBe(true);
    expect(desk.size).toEqual([1.85, 0.75, 0.92]);
    expect(desk.anchors.has('seat_anchor')).toBe(true);
    const deskBox = new Box3().setFromBufferAttribute(
      desk.parts[0]!.geometry.getAttribute('position') as never,
    );
    expect(deskBox.min.y).toBeCloseTo(0, 4);
    expect(deskBox.max.y).toBeCloseTo(0.75, 4);

    const floor = await lib.loadModel('architecture/floors/wood_planks_a');
    const floorBox = new Box3().setFromBufferAttribute(
      floor.parts[0]!.geometry.getAttribute('position') as never,
    );
    expect(floorBox.max.y).toBeCloseTo(0, 4);
    expect(floorBox.min.y).toBeCloseTo(-0.1, 4);

    const wallArt = await lib.loadModel('decor/wall_art/poster_a');
    const wallBox = new Box3().setFromBufferAttribute(
      wallArt.parts[0]!.geometry.getAttribute('position') as never,
    );
    expect(wallBox.min.z).toBeCloseTo(0, 4);
    expect(wallBox.max.z).toBeCloseTo(0.04, 4);

    const unknown = await lib.loadModel('tea_kitchen/counter_a');
    expect(unknown.isFallback).toBe(true);
    expect(unknown.parts.length).toBe(1);

    lib.dispose();
  });

  it('instances repeated models, merges unique static models by material, and separates glass', async () => {
    const lib = new AssetLibrary('http://127.0.0.1:9/no-models', TEST_MANIFEST);
    const batch = await lib.buildOfficeBatch(
      [
        { name: 'architecture/floors/wood_planks_a', x: 0.5, z: 0.5 },
        { name: 'architecture/floors/wood_planks_a', x: 1.5, z: 0.5 },
        { name: 'architecture/floors/wood_planks_a', x: 2.5, z: 0.5 },
        { name: 'furniture/scandinavian/desk_a', x: 2, z: 2 },
        { name: 'decor/wall_art/poster_a', x: 1, y: 1.8, z: 0.1 },
        { name: 'architecture/glass/wood_panel_a', x: 3, z: 3 },
        { name: 'architecture/glass/wood_panel_a', x: 3.5, z: 3 },
      ],
      undefined,
      2,
    );

    expect(batch.instancedCount).toBe(2); // 3 repeated floors + 2 repeated glass panels
    expect(batch.mergedMeshCount).toBe(1); // desk + poster share fallback grey material -> 1 merged mesh!

    const opaqueInstanced = batch.opaqueGroup.children.filter((c) => c instanceof InstancedMesh);
    const opaqueMerged = batch.opaqueGroup.children.filter(
      (c) => c instanceof Mesh && !(c instanceof InstancedMesh),
    );
    expect(opaqueInstanced.length).toBe(1);
    expect((opaqueInstanced[0] as InstancedMesh).count).toBe(3);
    expect(opaqueMerged.length).toBe(1);
    expect(batch.glassGroup.children.length).toBe(1);
    expect((batch.glassGroup.children[0] as InstancedMesh).count).toBe(2);

    batch.dispose();
    lib.dispose();
  });

  it('resolves all 18 spec B4 clips directly and falls back cleanly when clips are missing', () => {
    const all18 = new Set(Object.keys(CLIP_FALLBACKS));
    expect(all18.size).toBe(18);
    for (const clip of all18) {
      expect(resolveClipName(clip, all18)).toBe(clip);
    }

    const step1Only = new Set(['walk', 'sit_idle', 'write']);
    expect(resolveClipName('code', step1Only)).toBe('write');
    expect(resolveClipName('read', step1Only)).toBe('write');
    expect(resolveClipName('report_walk', step1Only)).toBe('walk');
    expect(resolveClipName('meeting_listen', step1Only)).toBe('sit_idle');
    expect(resolveClipName('nonexistent_clip', step1Only)).toBe('sit_idle');
  });

  it('chooses quality automatically from renderer string and measured frame times', () => {
    expect(isSoftwareRenderer('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device))')).toBe(true);
    expect(isSoftwareRenderer('llvmpipe (LLVM 19.1.0, 256 bits)')).toBe(true);
    expect(isSoftwareRenderer('Mesa Intel(R) Iris(R) Xe Graphics (ADL GT2)')).toBe(false);

    const swCtrl = new AutoQualityController('auto', 'llvmpipe (LLVM 19)');
    expect(swCtrl.level).toBe('low');

    const hwCtrl = new AutoQualityController('auto', 'Mesa Intel(R) Iris(R) Xe Graphics');
    expect(hwCtrl.level).toBe('medium');

    // Sustained fast frames (< 9.5 ms over 3 windows of 40 frames) promote medium -> high.
    let changed = false;
    for (let i = 0; i < 120; i++) {
      if (hwCtrl.recordFrame(7.2)) changed = true;
    }
    expect(changed).toBe(true);
    expect(hwCtrl.level).toBe('high');

    // Burn cooldown windows, then feed slow frames (> 23 ms) to step down high -> medium.
    for (let i = 0; i < 260; i++) hwCtrl.recordFrame(28);
    expect(hwCtrl.level).toBe('medium');
  });

  it('zooms to cursor while keeping ground point invariant and walks loops at 0.53 m/s', () => {
    const vp = new IsoViewportCamera();
    vp.resize(1200, 800);
    vp.focus(7, 5.5);

    const beforeProj = new Vector3(9.2, 0, 6.8).project(vp.camera);
    const px = beforeProj.x * 600;
    const py = -beforeProj.y * 400;

    vp.zoomAt(1.6, px, py, 100);
    expect(vp.isZoomActive(120)).toBe(true);
    // Advance easing until settled.
    for (let i = 0; i < 40; i++) vp.update(0.05);
    expect(vp.isZoomActive(400)).toBe(false);

    const afterProj = new Vector3(9.2, 0, 6.8).project(vp.camera);
    expect(afterProj.x * 600).toBeCloseTo(px, 1);
    expect(-afterProj.y * 400).toBeCloseTo(py, 1);

    const loop = {
      id: 'w',
      name: 'Walker',
      provider: 'google' as const,
      clip: 'walk' as const,
      waypoints: [
        [0, 0],
        [10, 0],
        [10, 10],
        [0, 10],
      ] as const,
      offsetMeters: 0,
    };
    const p0 = evaluateWalkerLoop(loop, 0);
    const p2 = evaluateWalkerLoop(loop, 2);
    expect(p2.x - p0.x).toBeCloseTo(2 * WALK_SPEED, 3);
  });
});

describe('frame rate, effects and stored pictures', () => {
  it('draws fast for movement, slowly for sitting agents and never for a still picture', () => {
    expect(targetFps('moving', 'medium')).toBe(60);
    expect(targetFps('moving', 'low')).toBe(30);
    expect(targetFps('critters', 'high')).toBe(30);
    expect(targetFps('critters', 'low')).toBe(20);
    expect(targetFps('animating', 'high')).toBeGreaterThanOrEqual(15);
    expect(targetFps('animating', 'high')).toBeLessThanOrEqual(20);
    expect(targetFps('still', 'high')).toBe(0);
  });

  it('lets an explicit effect win over every quality level', () => {
    expect(resolveEffects('medium', {})).toEqual({ glow: 'simple', agentShadows: false, particles: true });
    expect(resolveEffects('high', { agentShadows: false, particles: false, glow: 'off' })).toEqual({
      glow: 'off',
      agentShadows: false,
      particles: false,
    });
    expect(resolveEffects('low', { agentShadows: true }).agentShadows).toBe(true);
  });

  it('changes the picture key with everything that changes the picture', () => {
    const base = {
      office: { items: [{ name: 'desk', x: 1 }] },
      assets: 'a1',
      quality: 'medium',
      bakedGlow: true,
      width: 2100,
      height: 1710,
      dpr: 1,
      view: { x: 7, z: 5.5, zoom: 54 },
    };
    const variants = [
      base,
      { ...base, office: { items: [{ name: 'desk', x: 2 }] } },
      { ...base, assets: 'a2' },
      { ...base, quality: 'high' },
      { ...base, bakedGlow: false },
      { ...base, width: 2101 },
      { ...base, dpr: 1.25 },
      { ...base, view: { ...base.view, zoom: 55 } },
    ];
    expect(new Set(variants.map(pictureKey)).size).toBe(variants.length);
    expect(pictureKey(structuredClone(base))).toBe(pictureKey(base));
  });
});
