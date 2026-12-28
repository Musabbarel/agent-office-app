import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { SEAT_HEIGHT, WALK_SPEED } from './agents.ts';
import { composePlacementMatrix, type AssetLibrary } from './assets.ts';
import type {
  AgentProvider,
  AgentVisualStatus,
  OfficeSceneData,
  PlacedModel,
  SceneAgentInput,
} from './types.ts';

const DEG = Math.PI / 180;
const UP = new Vector3(0, 1, 0);

function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function yawFromMatrix(m: Matrix4): number {
  const e = new Euler().setFromRotationMatrix(m, 'YXZ');
  return e.y;
}

export interface SeatSpot {
  id: string;
  x: number;
  y: number;
  z: number;
  rotation: number;
  kind: 'desk' | 'lead' | 'meeting' | 'lounge';
}

export interface WalkerLoop {
  id: string;
  name: string;
  provider: AgentProvider;
  clip: 'walk' | 'report_walk';
  waypoints: readonly (readonly [number, number])[];
  offsetMeters: number;
}

export interface BrickLoftPreset {
  office: OfficeSceneData;
  seats: SeatSpot[];
  baseAgents12: SceneAgentInput[];
  extraAgents18: SceneAgentInput[];
  walkers: WalkerLoop[];
}

/**
 * Hand-placed 14 x 11 m evening brick loft matching tools/blender/test_office.py
 * and docs/reference/target-look.jpg, snapped accurately via each model's GLTF anchors.
 */
export async function buildBrickLoftPreset(assets: AssetLibrary): Promise<BrickLoftPreset> {
  const W = 14;
  const D = 11;
  const floors: PlacedModel[] = [];
  const walls: PlacedModel[] = [];
  const items: PlacedModel[] = [];
  const seats: SeatSpot[] = [];

  await assets.loadManifest();
  // Preload the models whose anchors we query while assembling the room.
  await assets.preloadModels([
    'architecture/walls/brick_window_a',
    'furniture/industrial_loft/desk_a',
    'furniture/industrial_loft/desk_b',
    'furniture/industrial_loft/desk_lead_a',
    'furniture/industrial_loft/office_chair_a',
    'furniture/industrial_loft/office_chair_b',
    'furniture/industrial_loft/meeting_table_a',
    'furniture/industrial_loft/meeting_chair_a',
    'furniture/industrial_loft/sofa_a',
    'furniture/industrial_loft/coffee_table_a',
    'furniture/industrial_loft/armchair_a',
    'furniture/industrial_loft/armchair_b',
    'decor/soft/pouf_a',
    'decor/shelves/wall_shelf_a',
  ]);

  const anchorsOf = async (item: PlacedModel): Promise<Map<string, Matrix4>> => {
    const model = await assets.loadModel(item.name);
    return assets.getWorldAnchors(model, item);
  };

  const placeOnAnchor = (
    name: string,
    anchorMat: Matrix4,
    rotDeg = 0,
    dx = 0,
    dz = 0,
    dy = 0,
  ): PlacedModel => {
    const pos = new Vector3().setFromMatrixPosition(anchorMat);
    const yaw = yawFromMatrix(anchorMat);
    const offset = new Vector3(dx, dy, dz).applyAxisAngle(UP, yaw);
    pos.add(offset);
    const placed: PlacedModel = {
      name,
      x: pos.x,
      y: pos.y,
      z: pos.z,
      rotation: yaw + rotDeg * DEG,
    };
    items.push(placed);
    return placed;
  };

  // 1. Floors: herringbone in the 5 x 4 m corner lead office, concrete tiles elsewhere.
  for (let i = 0; i < W; i++) {
    for (let j = 0; j < D; j++) {
      const boss = i < 5 && j < 4;
      const v = 'abc'[(i + 2 * j) % 3]!;
      floors.push({
        name: boss
          ? 'architecture/floors/herringbone_a'
          : `architecture/floors/polished_concrete_${v}`,
        x: i + 0.5,
        y: 0,
        z: j + 0.5,
        rotation: boss ? 0 : (((i * 7 + j * 3) % 4) * 90) * DEG,
      });
    }
  }

  // 2. Brick walls & tall loft windows along the back (Z = 0) and left (X = 0) edges.
  walls.push({ name: 'architecture/walls/brick_corner_a', x: 0, y: 0, z: 0, rotation: 0 });

  const windowWalls: Array<Map<string, Matrix4>> = [];
  const runWall = async (seq: string, isLeft: boolean): Promise<void> => {
    let cursor = 0.5;
    let straightIdx = 0;
    for (const ch of seq) {
      const segW = ch === 'w' ? 2.0 : 0.5;
      let modelName: string;
      if (ch === 'w') {
        modelName = 'architecture/walls/brick_window_a';
      } else if (ch === 'e') {
        modelName = isLeft ? 'architecture/walls/brick_end_b' : 'architecture/walls/brick_end_a';
      } else {
        const v = 'abc'[straightIdx % 3]!;
        straightIdx++;
        modelName = `architecture/walls/brick_straight_${v}`;
      }
      const c = cursor + segW * 0.5;
      const seg: PlacedModel = isLeft
        ? { name: modelName, x: 0, y: 0, z: c, rotation: 90 * DEG }
        : { name: modelName, x: c, y: 0, z: 0, rotation: 0 };
      walls.push(seg);

      if (ch === 'w') {
        const wAnchors = await anchorsOf(seg);
        const winA = wAnchors.get('window_anchor');
        if (winA) {
          const p = new Vector3().setFromMatrixPosition(winA);
          walls.push({
            name: 'architecture/windows/loft_grid_a',
            x: p.x,
            y: p.y,
            z: p.z,
            rotation: yawFromMatrix(winA),
          });
        }
        windowWalls.push(wAnchors);
      }
      cursor += segW;
    }
  };

  await runWall('sswssswssswsssssse', false);
  await runWall('swssswsssssssse', true);

  // Helper for glass partition rows (0.5 m panels, doors replace two panels and swing open).
  const addGlassRow = (
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    doors: readonly number[] = [],
    doorAngleDeg = 58,
  ): void => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    // In Blender (x, y) -> glTF (x, z = -y): atan2(-dz, dx) around +Y aligns panel +X along (dx, dz).
    const rot = Math.atan2(-(z1 - z0), x1 - x0);
    const dirX = (x1 - x0) / len;
    const dirZ = (z1 - z0) / len;
    const n = Math.round(len / 0.5);
    let i = 0;
    while (i < n) {
      const isDoor = doors.includes(i);
      const span = isDoor ? 2 : 1;
      const t = (i + span * 0.5) * 0.5;
      walls.push({
        name: isDoor ? 'architecture/glass/dark_door_a' : 'architecture/glass/dark_panel_a',
        x: x0 + dirX * t,
        y: 0,
        z: z0 + dirZ * t,
        rotation: rot,
        doorAngle: isDoor ? doorAngleDeg * DEG : 0,
      });
      i += span;
    }
    walls.push({ name: 'architecture/glass/dark_corner_a', x: x0, y: 0, z: z0, rotation: 0 });
    walls.push({ name: 'architecture/glass/dark_corner_a', x: x1, y: 0, z: z1, rotation: 0 });
  };

  // Helper to place a cluttered desk + chair + record its seat spot.
  const addDesk = async (
    id: string,
    deskName: string,
    x: number,
    z: number,
    rotDeg: number,
    seed: number,
    chairName: string,
    occupied: boolean,
    withLamp = false,
  ): Promise<void> => {
    const rng = mulberry32(seed);
    const deskItem: PlacedModel = {
      id,
      name: `furniture/industrial_loft/${deskName}`,
      x,
      y: 0,
      z,
      rotation: rotDeg * DEG,
    };
    items.push(deskItem);
    const A = await anchorsOf(deskItem);

    const mon = A.get('monitor_anchor');
    if (mon) placeOnAnchor('decor/desk_items/monitor_a', mon, (rng() - 0.5) * 12);
    const kb = A.get('keyboard_anchor');
    if (kb) placeOnAnchor('decor/desk_items/keyboard_a', kb, 0);

    const surfaces = [...A.entries()]
      .filter(([k, m]) => k.startsWith('surface') && new Vector3().setFromMatrixPosition(m).y > 0.7)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, m]) => m);

    for (let i = surfaces.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = surfaces[i]!;
      surfaces[i] = surfaces[j]!;
      surfaces[j] = tmp;
    }

    const clutter = [
      ...(withLamp ? ['furniture/industrial_loft/desk_lamp_a'] : []),
      'decor/desk_items/papers_a',
      'decor/desk_items/mug_a',
      'decor/desk_items/pencil_cup_a',
      'decor/plants/succulent_a',
      'decor/desk_items/headphones_a',
      'decor/books/book_stack_a',
    ];
    for (let s = 0; s < Math.min(surfaces.length, clutter.length); s++) {
      placeOnAnchor(clutter[s]!, surfaces[s]!, (rng() - 0.5) * 45);
    }

    const seatA = A.get('seat_anchor');
    if (seatA) {
      const away = occupied ? 0 : -0.12;
      const chairYawJitter = occupied ? 0 : (rng() - 0.5) * 28;
      const pos = new Vector3().setFromMatrixPosition(seatA);
      const yaw = yawFromMatrix(seatA);
      const shift = new Vector3(0, -SEAT_HEIGHT, away).applyAxisAngle(UP, yaw);
      pos.add(shift);
      const chairItem: PlacedModel = {
        name: `furniture/industrial_loft/${chairName}`,
        x: pos.x,
        y: Math.max(0, pos.y),
        z: pos.z,
        rotation: yaw + chairYawJitter * DEG,
      };
      items.push(chairItem);
      const chairAnchors = await anchorsOf(chairItem);
      const cs = chairAnchors.get('seat_anchor') ?? composePlacementMatrix(chairItem);
      const sp = new Vector3().setFromMatrixPosition(cs);
      seats.push({
        id,
        x: sp.x,
        y: Math.max(0, sp.y - SEAT_HEIGHT),
        z: sp.z,
        rotation: yawFromMatrix(cs),
        kind: deskName.includes('lead') ? 'lead' : 'desk',
      });
    }
  };

  const backWallItem = (name: string, x: number, y: number): void => {
    items.push({ name, x, y, z: 0.15, rotation: 0 });
  };
  const leftWallItem = (name: string, z: number, y: number): void => {
    items.push({ name, x: 0.15, y, z, rotation: 90 * DEG });
  };

  // 3. Lead agent's corner glass office (top corner).
  items.push({ name: 'decor/rugs/kilim_a', x: 2.7, y: 0.001, z: 2.35, rotation: 0, scale: 0.86 });
  await addDesk('lead_desk', 'desk_lead_a', 2.6, 2.1, 180, 3, 'office_chair_a', true, true);
  const leadArmchair: PlacedModel = {
    name: 'furniture/industrial_loft/armchair_b',
    x: 3.5,
    y: 0,
    z: 3.55,
    rotation: 150 * DEG,
  };
  items.push(leadArmchair);
  items.push({ name: 'decor/plants/fiddle_leaf_a', x: 0.75, y: 0, z: 0.75, rotation: 0 });
  leftWallItem('decor/wall_art/framed_arches_a', 0.85, 2.2);
  backWallItem('decor/wall_art/framed_shapes_a', 0.95, 2.2);
  leftWallItem('decor/lights/wall_lamp_a', 0.45, 2.75);
  items.push({ name: 'furniture/industrial_loft/cabinet_a', x: 4.2, y: 0, z: 0.45, rotation: 0 });
  items.push({ name: 'decor/boxes_bags/cardboard_boxes_a', x: 0.75, y: 0, z: 3.4, rotation: 60 * DEG });
  addGlassRow(5.0, 0.15, 5.0, 4.15);
  addGlassRow(0.15, 4.15, 5.15, 4.15, [6], 62);

  // 4. Meeting room (left wing).
  items.push({ name: 'decor/rugs/stripe_a', x: 2.6, y: 0.001, z: 7.6, rotation: 90 * DEG, scale: 1.18 });
  const meetingTable: PlacedModel = {
    id: 'meeting_table',
    name: 'furniture/industrial_loft/meeting_table_a',
    x: 2.6,
    y: 0,
    z: 7.6,
    rotation: 90 * DEG,
  };
  items.push(meetingTable);
  const T = await anchorsOf(meetingTable);
  const chairKeys = [...T.keys()]
    .filter((k) => k.startsWith('chair_'))
    .sort((a, b) => Number(a.split('_')[1]) - Number(b.split('_')[1]));
  for (let i = 0; i < chairKeys.length; i++) {
    const cm = T.get(chairKeys[i]!)!;
    const cp = new Vector3().setFromMatrixPosition(cm);
    const chair: PlacedModel = {
      name: 'furniture/industrial_loft/meeting_chair_a',
      x: cp.x,
      y: cp.y,
      z: cp.z,
      rotation: yawFromMatrix(cm),
    };
    items.push(chair);
    const ca = await anchorsOf(chair);
    const sa = ca.get('seat_anchor') ?? cm;
    const sp = new Vector3().setFromMatrixPosition(sa);
    seats.push({
      id: `meeting_${i}`,
      x: sp.x,
      y: Math.max(0, sp.y - SEAT_HEIGHT),
      z: sp.z,
      rotation: yawFromMatrix(sa),
      kind: 'meeting',
    });
  }
  const tableSurfaces = [...T.entries()]
    .filter(([k]) => k.startsWith('surface_'))
    .sort(([a], [b]) => a.localeCompare(b));
  const tableProps = [
    'decor/desk_items/papers_a',
    'decor/desk_items/laptop_a',
    'decor/desk_items/mug_a',
    'decor/desk_items/papers_a',
    'decor/desk_items/mug_a',
    'decor/desk_items/laptop_a',
    'decor/books/book_stack_a',
    'decor/plants/succulent_a',
  ];
  for (let i = 0; i < tableSurfaces.length; i++) {
    placeOnAnchor(tableProps[i % tableProps.length]!, tableSurfaces[i]![1], 35 * i);
  }
  leftWallItem('decor/boards/wall_screen_a', 8.6, 1.75);
  items.push({ name: 'decor/lights/pendant_a', x: 2.6, y: 3.45, z: 7.6, rotation: 0 });
  items.push({ name: 'decor/plants/monstera_a', x: 0.8, y: 0, z: 10.2, rotation: 20 * DEG });
  items.push({ name: 'decor/plants/palm_a', x: 4.1, y: 0, z: 10.15, rotation: 70 * DEG, scale: 0.8 });
  addGlassRow(5.15, 4.65, 5.15, 10.65, [2], -58);

  // 5. Team work area (6-desk island, right wing).
  items.push({ name: 'decor/rugs/kilim_a', x: 9.3, y: 0.001, z: 2.95, rotation: 0, scale: 1.5 });
  const deskXs = [7.5, 9.35, 11.2] as const;
  for (let i = 0; i < deskXs.length; i++) {
    const x = deskXs[i]!;
    await addDesk(
      `desk_back_${i}`,
      i !== 1 ? 'desk_a' : 'desk_b',
      x,
      2.42,
      180,
      10 + i,
      i !== 1 ? 'office_chair_b' : 'office_chair_a',
      i >= 1,
      i === 0 || i === 2,
    );
    await addDesk(
      `desk_front_${i}`,
      i !== 1 ? 'desk_b' : 'desk_a',
      x,
      3.36,
      0,
      20 + i,
      i !== 1 ? 'office_chair_a' : 'office_chair_b',
      i === 0 || i === 2,
      i === 1,
    );
  }
  items.push({ name: 'decor/lights/pendant_a', x: 8.4, y: 3.5, z: 2.9, rotation: 0 });
  items.push({ name: 'decor/lights/pendant_a', x: 10.4, y: 3.5, z: 2.9, rotation: 0 });
  items.push({ name: 'decor/machines/printer_a', x: 5.75, y: 0, z: 0.65, rotation: 0 });
  items.push({ name: 'furniture/industrial_loft/floor_lamp_b', x: 5.7, y: 0, z: 1.6, rotation: 0 });
  backWallItem('decor/boards/pin_board_a', 7.75, 1.75);
  backWallItem('decor/clocks/wall_clock_a', 11.0, 2.6);
  backWallItem('decor/wall_art/framed_shapes_a', 11.0, 1.75);
  backWallItem('decor/wall_art/neon_idea_code_a', 12.45, 2.65);
  items.push({ name: 'furniture/industrial_loft/bookshelf_a', x: 12.3, y: 0, z: 0.42, rotation: 0 });
  items.push({ name: 'decor/machines/server_rack_a', x: 13.5, y: 0, z: 0.75, rotation: 0 });
  items.push({ name: 'decor/plants/monstera_a', x: 13.2, y: 0, z: 2.2, rotation: 40 * DEG });
  items.push({ name: 'decor/bins/paper_bin_a', x: 12.6, y: 0, z: 3.6, rotation: 0 });
  items.push({ name: 'decor/boxes_bags/backpack_a', x: 12.45, y: 0, z: 4.3, rotation: 30 * DEG });
  items.push({ name: 'decor/plants/palm_a', x: 6.1, y: 0, z: 5.35, rotation: 15 * DEG, scale: 0.95 });
  addGlassRow(8.0, 5.65, 13.5, 5.65, [3], 64);

  // 6. Lounge (front corner nearest camera).
  items.push({ name: 'decor/rugs/kilim_a', x: 9.9, y: 0.001, z: 8.2, rotation: 0, scale: 1.12 });
  const sofa: PlacedModel = {
    id: 'lounge_sofa',
    name: 'furniture/industrial_loft/sofa_a',
    x: 9.9,
    y: 0,
    z: 6.65,
    rotation: 0,
  };
  items.push(sofa);
  const F = await anchorsOf(sofa);
  for (const [idx, key] of (['seat_anchor', 'seat_anchor_2', 'seat_anchor_3'] as const).entries()) {
    const sa = F.get(key);
    if (!sa) continue;
    if (idx === 2) {
      placeOnAnchor('decor/soft/cushion_a', sa, 12, 0.12, -0.16);
    }
    const sp = new Vector3().setFromMatrixPosition(sa);
    seats.push({
      id: `sofa_${idx}`,
      x: sp.x,
      y: Math.max(0, sp.y - SEAT_HEIGHT),
      z: sp.z,
      rotation: yawFromMatrix(sa),
      kind: 'lounge',
    });
  }

  const coffee: PlacedModel = {
    name: 'furniture/industrial_loft/coffee_table_a',
    x: 9.9,
    y: 0,
    z: 8.1,
    rotation: 0,
  };
  items.push(coffee);
  const K = await anchorsOf(coffee);
  const coffeeSurfs = [...K.entries()]
    .filter(([k, m]) => k.startsWith('surface') && new Vector3().setFromMatrixPosition(m).y > 0.3)
    .sort(([a], [b]) => a.localeCompare(b));
  const coffeeItems = ['decor/books/book_stack_a', 'decor/desk_items/mug_a', 'decor/desk_items/laptop_a'];
  for (let i = 0; i < Math.min(coffeeSurfs.length, coffeeItems.length); i++) {
    placeOnAnchor(coffeeItems[i]!, coffeeSurfs[i]![1], 20);
  }

  const arm1: PlacedModel = {
    name: 'furniture/industrial_loft/armchair_a',
    x: 7.55,
    y: 0,
    z: 8.3,
    rotation: 80 * DEG,
  };
  const arm2: PlacedModel = {
    name: 'furniture/industrial_loft/armchair_b',
    x: 12.2,
    y: 0,
    z: 8.5,
    rotation: -75 * DEG,
  };
  items.push(arm1, arm2);
  for (const [idx, arm] of [arm1, arm2, leadArmchair].entries()) {
    const aa = await anchorsOf(arm);
    const sa = aa.get('seat_anchor');
    if (sa) {
      const sp = new Vector3().setFromMatrixPosition(sa);
      seats.push({
        id: `armchair_${idx}`,
        x: sp.x,
        y: Math.max(0, sp.y - SEAT_HEIGHT),
        z: sp.z,
        rotation: yawFromMatrix(sa),
        kind: 'lounge',
      });
    }
  }

  items.push({ name: 'furniture/industrial_loft/floor_lamp_a', x: 7.7, y: 0, z: 6.6, rotation: 0 });
  items.push({ name: 'furniture/industrial_loft/side_table_a', x: 11.75, y: 0, z: 6.75, rotation: 0 });
  items.push({ name: 'decor/machines/arcade_a', x: 5.85, y: 0, z: 6.6, rotation: 90 * DEG });
  items.push({ name: 'decor/plants/olive_tree_a', x: 6.1, y: 0, z: 9.9, rotation: 0 });
  items.push({ name: 'decor/leisure/umbrella_stand_a', x: 5.75, y: 0, z: 8.6, rotation: 0 });
  items.push({ name: 'decor/plants/fern_a', x: 6.75, y: 0, z: 7.1, rotation: 0 });
  items.push({ name: 'decor/leisure/guitar_a', x: 11.4, y: 0, z: 10.2, rotation: -20 * DEG });
  const pouf1: PlacedModel = { name: 'decor/soft/pouf_a', x: 9.0, y: 0, z: 10.2, rotation: 0 };
  const pouf2: PlacedModel = {
    name: 'decor/soft/pouf_a',
    x: 9.75,
    y: 0,
    z: 10.4,
    rotation: 40 * DEG,
    scale: 0.92,
  };
  items.push(pouf1, pouf2);
  for (const [idx, pf] of [pouf1, pouf2].entries()) {
    const pa = await anchorsOf(pf);
    const sa = pa.get('seat_anchor');
    if (sa) {
      const sp = new Vector3().setFromMatrixPosition(sa);
      seats.push({
        id: `pouf_${idx}`,
        x: sp.x,
        y: Math.max(0, sp.y - SEAT_HEIGHT),
        z: sp.z,
        rotation: yawFromMatrix(sa),
        kind: 'lounge',
      });
    }
  }
  items.push({ name: 'decor/books/book_stack_a', x: 12.0, y: 0, z: 10.0, rotation: 30 * DEG });
  items.push({ name: 'decor/machines/robot_vacuum_a', x: 12.9, y: 0, z: 9.6, rotation: 0 });
  items.push({ name: 'decor/plants/palm_a', x: 13.0, y: 0, z: 7.1, rotation: 120 * DEG, scale: 0.85 });
  items.push({ name: 'decor/plants/fern_a', x: 13.3, y: 0, z: 10.4, rotation: 0 });

  // 7. Window sills & wall shelves with hanging pothos plants.
  const sillSmall = [
    'decor/plants/succulent_a',
    'decor/desk_items/mug_a',
    'decor/books/book_stack_a',
    'decor/plants/succulent_a',
    'decor/desk_items/pencil_cup_a',
    'decor/plants/succulent_a',
  ];
  for (let i = 0; i < windowWalls.length; i++) {
    const wA = windowWalls[i]!;
    for (const j of [1, 2, 3]) {
      if ((i * 3 + j) % 4 !== 0) {
        const surf = wA.get(`surface_${j}`);
        if (surf) placeOnAnchor(sillSmall[(i * 2 + j) % 6]!, surf, 40 * j + i * 20);
      }
    }
  }

  const shelfSpecs: PlacedModel[] = [
    { name: 'decor/shelves/wall_shelf_a', x: 4.3, y: 2.3, z: 0.15, rotation: 0 },
    { name: 'decor/shelves/wall_shelf_a', x: 7.75, y: 2.75, z: 0.15, rotation: 0 },
    { name: 'decor/shelves/wall_shelf_a', x: 0.15, y: 2.4, z: 3.6, rotation: 90 * DEG },
  ];
  for (const sh of shelfSpecs) {
    items.push(sh);
    const sA = await anchorsOf(sh);
    const s1 = sA.get('surface_1');
    const s3 = sA.get('surface_3');
    if (s1) placeOnAnchor('decor/plants/pothos_a', s1, 0, 0, 0.05);
    if (s3) placeOnAnchor('decor/books/book_stack_a', s3, 10);
  }

  const seatById = (id: string): SeatSpot =>
    seats.find((s) => s.id === id) ?? { id, x: 7, y: 0, z: 5, rotation: 0, kind: 'desk' };

  const seated = (
    id: string,
    provider: AgentProvider,
    spot: SeatSpot,
    clip: string,
    status: AgentVisualStatus,
    phase: number,
    heat = 0,
  ): SceneAgentInput => ({
    id,
    provider,
    x: spot.x,
    y: spot.y,
    z: spot.z,
    rotation: spot.rotation,
    clip,
    status,
    phase,
    heat,
  });

  // 12 default agents: 9 seated/standing showcasing real clips + 3 walking loops behind & in front of desks/glass.
  const baseAgents12: SceneAgentInput[] = [
    // Lead office (behind two glass partitions)
    seated('opus-lead-desk', 'anthropic', seatById('lead_desk'), 'code', 'working', 0.3),
    // Standing presenter at meeting room wall screen (-X points right at wall_screen_a!)
    {
      id: 'opus-presenter',
      provider: 'anthropic',
      x: 0.85,
      y: 0,
      z: 7.15,
      rotation: 52 * DEG,
      clip: 'assign_talk',
      status: 'working',
      phase: 0.8,
    },
    // Meeting room listeners (behind meeting glass wall & behind meeting table)
    seated('gemini-meet-1', 'google', seatById('meeting_1'), 'meeting_listen', 'working', 1.1),
    seated('codex-meet-4', 'openai', seatById('meeting_4'), 'write', 'working', 0.5),
    seated('sonnet-meet-5', 'anthropic', seatById('meeting_5'), 'meeting_listen', 'working', 2.4),
    // Work island: back row (agents sit BEHIND the desks & monitors from camera view!) + front row
    seated('gpt-desk-b1', 'openai', seatById('desk_back_1'), 'code', 'working', 0.2, 0.35),
    seated('gemini-desk-b2', 'google', seatById('desk_back_2'), 'read', 'working', 1.7),
    seated('sonnet-desk-f0', 'anthropic', seatById('desk_front_0'), 'run_wait', 'working', 0.9, 0.65),
    // Lounge sofa idle agent
    seated('gpt-lounge', 'openai', seatById('sofa_1'), 'sit_idle', 'idle', 2.1),
  ];

  // 3 walking agents moving at 0.53 m/s behind and in front of desks, glass partitions, and door frames.
  const walkers: WalkerLoop[] = [
    {
      id: 'walker-glass-desks',
      name: 'Neon · Walker',
      provider: 'google',
      clip: 'walk',
      // Passes IN FRONT of work glass (z=6.15), turns through open glass doorway (x=9.8),
      // walks BEHIND glass (z=4.75), BEHIND the back row of desks (z=1.35), and back around.
      waypoints: [
        [7.1, 6.15],
        [9.85, 6.15],
        [9.85, 4.75],
        [6.65, 4.75],
        [6.65, 1.35],
        [11.75, 1.35],
        [11.75, 4.75],
        [7.1, 4.75],
      ],
      offsetMeters: 0,
    },
    {
      id: 'walker-lead-corridor',
      name: 'Sonnet · Report',
      provider: 'anthropic',
      clip: 'report_walk',
      // Walks through the lead office glass doorway (behind glass wall), out past arcade & meeting glass door.
      waypoints: [
        [3.45, 3.35],
        [3.45, 4.85],
        [5.55, 4.85],
        [5.55, 5.75],
        [4.55, 5.75],
        [4.55, 4.85],
        [3.45, 4.85],
      ],
      offsetMeters: 2.6,
    },
    {
      id: 'walker-lounge-loop',
      name: 'Astra · Patrol',
      provider: 'openai',
      clip: 'walk',
      // Loops around lounge sofa/coffee table, behind front armchairs and in front of work glass wall.
      waypoints: [
        [6.95, 6.15],
        [11.05, 6.15],
        [11.05, 9.25],
        [8.45, 9.25],
        [6.95, 8.95],
      ],
      offsetMeters: 5.2,
    },
  ];

  // Additional 18 agents to reach 30 total for the 30-agent stress benchmark.
  const providers: readonly AgentProvider[] = ['anthropic', 'openai', 'google'];
  const extraSpots: Array<{
    spot?: SeatSpot;
    pos?: [number, number, number];
    clip: string;
    status: AgentVisualStatus;
    heat?: number;
  }> = [
    { spot: seatById('desk_back_0'), clip: 'code', status: 'working', heat: 0.85 },
    { spot: seatById('desk_front_1'), clip: 'write', status: 'working', heat: 0.2 },
    { spot: seatById('desk_front_2'), clip: 'code', status: 'working', heat: 0.5 },
    { spot: seatById('meeting_0'), clip: 'meeting_listen', status: 'working' },
    { spot: seatById('meeting_2'), clip: 'read', status: 'working' },
    { spot: seatById('meeting_3'), clip: 'meeting_listen', status: 'working' },
    { spot: seatById('meeting_6'), clip: 'write', status: 'working' },
    { spot: seatById('meeting_7'), clip: 'run_wait', status: 'working' },
    { spot: seatById('sofa_0'), clip: 'sit_idle', status: 'idle' },
    { spot: seatById('armchair_0'), clip: 'sit_idle', status: 'idle' },
    { spot: seatById('armchair_1'), clip: 'read', status: 'idle' },
    { spot: seatById('armchair_2'), clip: 'sit_idle', status: 'idle' },
    { spot: seatById('pouf_0'), clip: 'sit_idle', status: 'idle' },
    { spot: seatById('pouf_1'), clip: 'sit_idle', status: 'idle' },
    { pos: [7.8, 1.05, -20 * DEG], clip: 'think', status: 'working' },
    { pos: [11.6, 5.05, 15 * DEG], clip: 'wait_user', status: 'waiting' },
    { pos: [1.55, 2.85, 35 * DEG], clip: 'report_talk', status: 'working' },
    { pos: [6.8, 9.85, -45 * DEG], clip: 'drink_tea', status: 'idle' },
  ];

  const extraAgents18: SceneAgentInput[] = extraSpots.map((spec, idx) => {
    const provider = providers[idx % 3]!;
    if (spec.spot) {
      return seated(
        `extra-${idx + 1}`,
        provider,
        spec.spot,
        spec.clip,
        spec.status,
        idx * 0.43,
        spec.heat ?? 0,
      );
    }
    const [px, pz, prot] = spec.pos ?? [8, 8, 0];
    return {
      id: `extra-${idx + 1}`,
      provider,
      x: px,
      y: 0,
      z: pz,
      rotation: prot,
      clip: spec.clip,
      status: spec.status,
      phase: idx * 0.37,
      heat: spec.heat ?? 0,
    };
  });

  return {
    office: {
      bounds: { minX: 0, minZ: 0, maxX: W, maxZ: D },
      floors,
      walls,
      items,
      lighting: 'evening',
      surroundings: 'city',
    },
    seats,
    baseAgents12,
    extraAgents18,
    walkers,
  };
}

/** Evaluates position and smooth facing yaw along a closed polyline loop at WALK_SPEED (0.53 m/s). */
export function evaluateWalkerLoop(
  loop: WalkerLoop,
  timeSec: number,
): { x: number; z: number; rotation: number } {
  const pts = loop.waypoints;
  const n = pts.length;
  if (n === 0) return { x: 7, z: 5, rotation: 0 };
  if (n === 1) return { x: pts[0]![0], z: pts[0]![1], rotation: 0 };

  const segLens: number[] = [];
  let total = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % n]!;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    segLens.push(l);
    total += l;
  }
  if (total < 1e-4) return { x: pts[0]![0], z: pts[0]![1], rotation: 0 };

  let dist = (timeSec * WALK_SPEED + loop.offsetMeters) % total;
  if (dist < 0) dist += total;

  let segIdx = 0;
  while (segIdx < n - 1 && dist > segLens[segIdx]!) {
    dist -= segLens[segIdx]!;
    segIdx++;
  }

  const a = pts[segIdx]!;
  const b = pts[(segIdx + 1) % n]!;
  const c = pts[(segIdx + 2) % n]!;
  const segLen = Math.max(1e-4, segLens[segIdx]!);
  const t = dist / segLen;

  const x = a[0] + (b[0] - a[0]) * t;
  const z = a[1] + (b[1] - a[1]) * t;

  // Smoothly turn heading near corners (within 0.25 m of waypoint b).
  const yawCurr = Math.atan2(b[0] - a[0], b[1] - a[1]);
  const yawNext = Math.atan2(c[0] - b[0], c[1] - b[1]);
  let diff = yawNext - yawCurr;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;

  const turnZone = Math.min(0.28, segLen * 0.4);
  const rem = segLen - dist;
  const turnBlend = rem < turnZone ? 0.5 * (1 - rem / turnZone) : 0;

  let prevDiff = 0;
  const prevA = pts[(segIdx - 1 + n) % n]!;
  const yawPrev = Math.atan2(a[0] - prevA[0], a[1] - prevA[1]);
  prevDiff = yawCurr - yawPrev;
  while (prevDiff > Math.PI) prevDiff -= Math.PI * 2;
  while (prevDiff < -Math.PI) prevDiff += Math.PI * 2;
  const enterBlend = dist < turnZone ? -0.5 * (1 - dist / turnZone) : 0;

  return {
    x,
    z,
    rotation: yawCurr + diff * turnBlend + prevDiff * enterBlend,
  };
}
