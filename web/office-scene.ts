// Turns one floor of the generated office into what the 3D scene draws, and finds where an agent is. Pure.
import { pieceOf } from '../src/office/catalog.ts';
import { PALETTES } from '../src/office/config.ts';
import {
  boxOfItem, inRect, isSolid, offset, overlaps, pointInRect, seatsOf, TROPHY_SHELF, trophyWall, type Wall, wallsOf, windowsOf,
} from '../src/office/geometry.ts';
import { seatTarget } from '../src/office/nav.ts';
import type { Floor, Item, Office, Rect } from '../src/office/schema.ts';
import type { AgentState } from '../src/shared/states.ts';
import type { OfficeSceneData, PlacedModel } from './scene/types.ts';

const DEG = Math.PI / 180;
/** Half the thickness of the brick walls: their middle line lies this far outside the floor. */
const WALL = 0.19;
const GLASS_WOOD = new Set(['scandinavian', 'mid_century', 'rustic_wood', 'japanese_minimal', 'retro_seventies']);
const VARIED_FLOORS = new Set(['polished_concrete', 'wood_planks']);
/** Height the stair models climb. */
const STAIR_RISE = 3.7;
const STAIRS: Record<string, [width: number, depth: number]> = {
  straight_a: [0.99, 4.78], l_shape_a: [3.26, 3.26], spiral_a: [2.2, 2.28],
};

/** The outer wall of the storeys below matches the inner walls. */
const FACADES: Record<string, OfficeSceneData['facade']> = {
  brick: 'brick', plaster: 'plaster', painted: 'plaster', concrete: 'concrete', wood_panel: 'planks',
};

/** What the converter needs to know of manifest.json; `undefined` means there is no such model. */
export type ModelInfo = (name: string) => { placement: readonly string[] } | undefined;

export function sceneOf(office: Office, level: number, info: ModelInfo): OfficeSceneData {
  const floor = office.floors[level]!;
  const palette = PALETTES.find((p) => p.id === office.palette);
  const { timeOfDay, surroundings } = office.theme;
  return {
    bounds: {
      minX: 0,
      minZ: 0,
      maxX: Math.max(...floor.zones.map((z) => z.rect.x + z.rect.w)),
      maxZ: Math.max(...floor.zones.map((z) => z.rect.z + z.rect.d)),
    },
    floors: floorTiles(floor, office.theme.floorMaterial),
    walls: [...backWalls(floor, office.theme, info), ...partitions(floor, office.style)],
    items: [...furnishings(shelved(overWell(floor)), info), ...pendants(floor), ...railing(floor)],
    ...(stairwell(floor) ? { stairwell: floor.stairs } : {}),
    ...(palette ? { palette: { primary: palette.primary, secondary: palette.secondary, accent: palette.accent } } : {}),
    lighting: timeOfDay === 'morning' || timeOfDay === 'night' || timeOfDay === 'evening' ? timeOfDay : 'day',
    surroundings: surroundings === 'garden' || surroundings === 'waterside' ? surroundings : 'city',
    facade: FACADES[office.theme.wallMaterial] ?? 'brick',
    level,
  };
}

/** 1 m tiles where a whole square metre is floor, half-size ones along ragged edges. */
function floorTiles(floor: Floor, material: string): PlacedModel[] {
  const cells = new Map<string, boolean>();
  const well = stairwell(floor);
  for (const { kind, rect: r } of floor.zones) {
    for (let x = r.x * 2; x < (r.x + r.w) * 2; x++) {
      for (let z = r.z * 2; z < (r.z + r.d) * 2; z++) {
        if (well && pointInRect(well, (x + 0.5) / 2, (z + 0.5) / 2)) continue;
        cells.set(`${x},${z}`, kind === 'lead');
      }
    }
  }
  const tiles: PlacedModel[] = [];
  const done = new Set<string>();
  const tile = (x: number, z: number, boss: boolean, scale: number): void => {
    // The lead's office has its own floor.
    const used = boss && material !== 'carpet' ? 'herringbone' : material;
    const variant = VARIED_FLOORS.has(used) ? 'abc'[(Math.floor(x) + 2 * Math.floor(z)) % 3] : 'a';
    tiles.push({ name: `architecture/floors/${used}_${variant}`, x, y: 0, z, ...(scale === 1 ? {} : { scale }) });
  };
  for (const key of cells.keys()) {
    const [cx, cz] = key.split(',').map(Number) as [number, number];
    const bx = cx - (cx % 2);
    const bz = cz - (cz % 2);
    const block = `${bx},${bz}`;
    if (done.has(block)) continue;
    done.add(block);
    const inside = ([[0, 0], [1, 0], [0, 1], [1, 1]] as const).filter(([dx, dz]) => cells.has(`${bx + dx},${bz + dz}`));
    const boss = cells.get(key)!;
    if (inside.length === 4) tile(bx / 2 + 0.5, bz / 2 + 0.5, boss, 1);
    else for (const [dx, dz] of inside) tile((bx + dx) / 2 + 0.25, (bz + dz) / 2 + 0.25, cells.get(`${bx + dx},${bz + dz}`)!, 0.5);
  }
  // Down the stairwell one sees the floor of the storey below.
  if (well) {
    const y = -STAIR_RISE;
    for (let x = well.x + 0.5; x < well.x + well.w; x++) {
      for (let z = well.z + 0.5; z < well.z + well.d; z++) tiles.push({ name: `architecture/floors/${material}_a`, x, y, z });
    }
  }
  return tiles;
}

/** The hole in an upper floor over the stairs of the storey below; null on the ground floor. */
function stairwell(floor: Floor): Rect | null {
  return floor.level && floor.items.some((i) => i.name.startsWith('architecture/stairs/')) ? floor.stairs : null;
}

/** No rug may float over the stairwell. */
function overWell(floor: Floor): Floor {
  const well = stairwell(floor);
  if (!well) return floor;
  const hole = { x: well.x + well.w / 2, z: well.z + well.d / 2, w: well.w, d: well.d, rot: 0 };
  return { ...floor, items: floor.items.filter((i) => !(i.name.startsWith('decor/rugs/') && overlaps(boxOfItem(i), hole))) };
}

/** A waist-high railing of small glass panels round the stairwell, open where one steps off the flight. */
function railing(floor: Floor): PlacedModel[] {
  const well = stairwell(floor);
  if (!well) return [];
  const { x, z, w, d } = well;
  const SCALE = 0.42;
  const out: PlacedModel[] = [];
  /** The flight climbs to the north, or to the east when it runs along x. */
  const open = w > d ? 'e' : 'n';
  for (const [side, along, line, from, length] of [
    ['n', true, z, x, w], ['s', true, z + d, x, w], ['w', false, x, z, d], ['e', false, x + w, z, d],
  ] as const) {
    // A side on a back wall needs none.
    if (side === open || line < 0.1) continue;
    const panels = Math.round(length / (0.5 * SCALE));
    for (let i = 0; i < panels; i++) {
      const at = from + ((i + 0.5) * length) / panels;
      out.push({ name: 'architecture/glass/dark_panel_a', y: 0, scale: SCALE, ...(along ? { x: at, z: line } : { x: line, z: at, rotation: 90 * DEG }) });
    }
    for (const end of [from, from + length]) {
      out.push({ name: 'architecture/glass/dark_corner_a', y: 0, scale: SCALE, ...(along ? { x: end, z: line } : { x: line, z: end }) });
    }
  }
  return out;
}

/** The tall walls on the north and west edge, with their windows and the entrance. South and east stay open. */
function backWalls(floor: Floor, theme: Office['theme'], info: ModelInfo): PlacedModel[] {
  const out: PlacedModel[] = [];
  const model = (name: string): string => `architecture/walls/${theme.wallMaterial}_${name}`;
  const full = wallsOf(floor).filter((w) => w.kind === 'full');
  const windows = windowsOf(floor);
  const corner = full.some((w) => w.side === 'n' && w.x1 === 0) && full.some((w) => w.side === 'w' && w.z1 === 0);
  if (corner) out.push({ name: model('corner_a'), x: -WALL, z: -WALL });

  for (const wall of full) {
    const north = wall.side === 'n';
    const [from, to] = north ? [wall.x1, wall.x2] : [wall.z1, wall.z2];
    const put = (name: string, along: number, depth = -WALL, y = 0): void => {
      out.push(north ? { name, x: along, y, z: depth } : { name, x: depth, y, z: along, rotation: 90 * DEG });
    };
    let start = from;
    if (corner && from === 0) start = 0.5 - WALL;
    else {
      put(model(north ? 'end_b' : 'end_a'), from + 0.25);
      start = from + 0.5;
    }
    put(model(north ? 'end_a' : 'end_b'), to - 0.25);

    /** Stretches taken by a window or door module: [from, to, centre, model]. */
    const taken: [number, number, number, string][] = windows
      .filter((w) => w.side === wall.side && w.from >= from && w.to <= to)
      .map((w) => [w.from - 0.25, w.to + 0.25, (w.from + w.to) / 2, 'window_a']);
    const door = floor.entrance;
    if (door && door.side === wall.side && door.at > from && door.at < to) taken.push([door.at - 0.75, door.at + 0.75, door.at, 'door_a']);
    taken.sort((a, b) => a[0] - b[0]);

    let cursor = start;
    for (const [a, b, centre, name] of [...taken, [to - 0.5, to, 0, ''] as const]) {
      const pieces = Math.ceil((a - cursor) / 0.5 - 0.01);
      for (let i = 0; i < pieces; i++) {
        // The last piece may overlap its neighbour; a hair deeper, so the two faces do not flicker.
        const last = cursor + 0.25 + i * 0.5 > a - 0.25;
        // Not every material comes in three variations.
        const variant = model(`straight_${'abc'[i % 3]}`);
        put(info(variant) ? variant : model('straight_a'), last ? a - 0.25 : cursor + 0.25 + i * 0.5, last ? -WALL - 0.002 : -WALL);
      }
      cursor = Math.max(cursor, b);
      if (!name) continue;
      put(model(name), centre);
      // The glass sits a little behind the wall's middle, on the sill.
      if (name === 'window_a') put(`architecture/windows/${theme.windowType}_a`, centre, -WALL - 0.06, 0.76);
    }
  }
  return out;
}

/** Glass partitions of the enclosed rooms, with an open door leaf in every doorway. */
function partitions(floor: Floor, style: string): PlacedModel[] {
  const kit = GLASS_WOOD.has(style) ? 'wood' : 'dark';
  const out = new Map<string, PlacedModel>();
  const doors = floor.zones.flatMap((zone) => {
    const { door, rect: r, kind } = zone;
    if (!door || (kind !== 'lead' && kind !== 'meeting' && kind !== 'team')) return [];
    const along = door.side === 'n' || door.side === 's';
    const line = door.side === 'n' ? r.z : door.side === 's' ? r.z + r.d : door.side === 'w' ? r.x : r.x + r.w;
    return [{ along, line, at: door.at }];
  });
  const put = (name: string, along: boolean, line: number, at: number, extra: Partial<PlacedModel> = {}): void => {
    const where = along ? { x: at, z: line } : { x: line, z: at, rotation: 90 * DEG };
    out.set(`${along},${line},${at}`, { name: `architecture/glass/${kit}_${name}`, ...where, ...extra });
  };
  const glass: Wall[] = wallsOf(floor).filter((w) => w.kind === 'glass');
  for (const w of glass) {
    const along = w.z1 === w.z2;
    const line = along ? w.z1 : w.x1;
    const [from, to] = along ? [w.x1, w.x2] : [w.z1, w.z2];
    for (let at = from + 0.25; at < to; at += 0.5) {
      if (!doors.some((d) => d.along === along && d.line === line && Math.abs(d.at - at) < 0.74)) put('panel_a', along, line, at);
    }
    for (const at of [from, to]) {
      const post = along ? { x: at, z: line } : { x: line, z: at };
      out.set(`post,${post.x},${post.z}`, { name: `architecture/glass/${kit}_corner_a`, ...post });
    }
  }
  for (const d of doors) {
    put('door_a', d.along, d.line, d.at, { doorAngle: 60 * DEG });
    // The door is 1 m wide, the doorway 1.5 m.
    for (const side of [-0.75, 0.75]) put('panel_a', d.along, d.line, d.at + side);
  }
  return [...out.values()];
}

function furnishings(floor: Floor, info: ModelInfo): PlacedModel[] {
  return floor.items.flatMap((item): PlacedModel[] => {
    if (item.name.startsWith('architecture/stairs/')) return [stairs(floor, item)];
    const entry = info(item.name);
    if (!entry) return [];
    const [, height, depth] = item.size;
    let { x, y, z } = item;
    // Things on a wall hang by the middle of their back; the generator gives their underside and middle.
    if (item.wall && entry.placement.includes('wall')) {
      y += item.name.includes('hanging') ? height : height / 2;
      if (item.wall === 'n') z -= depth / 2;
      else x -= depth / 2;
    }
    if (pieceOf(item.name) === 'kilim' || item.name.startsWith('decor/rugs/')) y += 0.001;
    return [{ id: item.id, name: item.name, x, y, z, rotation: item.rot * DEG }];
  });
}

/** The trophy shelf as the picture has it. */
export const shelfOn = (floor: Floor): Item | undefined => shelved(floor).items.find((i) => pieceOf(i.name) === 'trophy_shelf');

/**
 * The floor with a trophy shelf on it. Offices saved without one get it in the picture only, on the
 * ground floor: nothing saved moves.
 */
const shelves = new WeakMap<Floor, Floor>();
function shelved(floor: Floor): Floor {
  let done = shelves.get(floor);
  if (!done) shelves.set(floor, (done = withShelf(floor)));
  return done;
}

function withShelf(floor: Floor): Floor {
  if (floor.level || floor.items.some((i) => pieceOf(i.name) === 'trophy_shelf')) return floor;
  const spot = trophyWall(floor);
  if (!spot) return floor;
  const depth = 0.23;
  const [x, z] = spot.side === 'n' ? [spot.at, depth / 2] : [depth / 2, spot.at];
  const shelf: Item = {
    id: 'trophy-shelf', name: TROPHY_SHELF.name, zone: '', x, y: TROPHY_SHELF.y, z,
    rot: spot.side === 'n' ? 0 : 90, size: [TROPHY_SHELF.width, TROPHY_SHELF.height, depth], wall: spot.side,
  };
  return { ...floor, items: [...floor.items.filter((i) => !spot.hides.includes(i.id)), shelf] };
}

/** The stairs, shrunk into the spot kept free for them; upstairs only their top shows. */
function stairs(floor: Floor, item: Item): PlacedModel {
  const s = floor.stairs;
  const [long, short] = s.w > s.d ? [s.w, s.d] : [s.d, s.w];
  let shape = item.name.slice(item.name.lastIndexOf('/') + 1);
  const fit = (name: string): number => Math.min(1, short / STAIRS[name]![0], long / STAIRS[name]![1]);
  // A shape that would come out doll-sized gives way to the straight flight.
  if (!(shape in STAIRS) || fit(shape) < 0.6) shape = 'straight_a';
  const scale = fit(shape);
  return {
    id: item.id,
    name: `architecture/stairs/${shape}`,
    x: item.x,
    y: floor.level ? -STAIR_RISE * scale : 0,
    z: item.z,
    // The low end faces the free landing: south, or west when the flight runs along x.
    rotation: s.w > s.d ? -90 * DEG : 0,
    scale,
  };
}

/** Lamps over the places where people gather. */
function pendants(floor: Floor): PlacedModel[] {
  return floor.items
    .filter((i) => i.name.includes('/meeting_table') || i.name.includes('/coffee_table') || i.name.includes('/desk_lead'))
    .map((i) => ({ name: 'decor/lights/pendant_a', x: i.x, y: 3.45, z: i.z }));
}

/**
 * A free place on a desk for a few documents: beside the keyboard, clear of everything that stands on
 * the desk. Null when the floor has no such desk.
 */
export function deskSpot(
  floor: Floor, deskId: string, book?: { width: number; depth: number; avoid: { x: number; z: number } },
): { x: number; y: number; z: number; rotation: number } | null {
  const desk = floor.items.find((i) => i.id === deskId);
  if (!desk) return null;
  const [width, height] = desk.size;
  const rotation = desk.rot * DEG;
  // The chair is a child of the desk too, but stands on the floor.
  const on = floor.items.filter((i) => i.parent === desk.id && i.y > 0.3);
  const things: { x: number; z: number; size: readonly number[] }[] = [...on];
  // The documents' place, when something else is to lie on the same desk.
  if (book) things.push({ ...book.avoid, size: [0.3, 0, 0.3] });
  const local = things.map((i) => {
    const [dx, dz] = [i.x - desk.x, i.z - desk.z];
    return {
      right: dx * Math.cos(rotation) - dz * Math.sin(rotation),
      front: dx * Math.sin(rotation) + dz * Math.cos(rotation),
      size: i.size,
    };
  });
  const [own, deep] = book ? [book.width, book.depth] : [0.23, 0.2];
  const overlap = (right: number, front: number): number => local.reduce((sum, i) =>
    sum + Math.max(0, (i.size[0]! + own) / 2 - Math.abs(right - i.right)) * Math.max(0, (i.size[2]! + deep) / 2 - Math.abs(front - i.front)), 0);
  let best: [number, number, number] = [width / 2 - 0.14, 0.1, Infinity];
  for (const front of [0.2, 0.08, 0.3, -0.04]) {
    for (const aside of [0.4, 0.5, 0.6, 0.72]) {
      for (const right of [aside, -aside]) {
        if (aside > width / 2 - own / 2 - 0.015) continue;
        const taken = overlap(right, front);
        if (taken < best[2]) best = [right, front, taken];
      }
    }
  }
  const [x, z] = offset(desk, best[0], best[1]);
  return { x, y: on[0]?.y ?? height, z, rotation };
}

/** Clips an agent performs on its feet. */
const STANDING = new Set(['think', 'assign_talk', 'report_talk', 'wait_user', 'done_jump', 'error_slump', 'drink_tea']);

const CLIP: Record<AgentState, string> = {
  idle: 'sit_idle', assigning: 'assign_talk', thinking: 'think', reading: 'read', writing: 'write', coding: 'code',
  running: 'run_wait', reporting: 'report_talk', waiting_for_user: 'wait_user', done: 'done_jump', error: 'error_slump',
  home: 'sit_idle', waiting_command: 'sit_idle', waiting_result: 'sit_idle',
};

export interface Pose {
  floor: number;
  x: number;
  z: number;
  rotation: number;
  clip: string;
  /** The seat of the piece it sits on: the scene knows its exact spot once the model is loaded. */
  anchor?: { item: string; name: string };
}

const found = new WeakMap<Office, Map<string, ReturnType<typeof seatTarget>>>();

/** Free floor next to a desk chair, on the side nearer to the camera if possible; null when both are taken. */
export function besideChair(floor: Floor, seat: { x: number; z: number; rot: number; zone: string }): [number, number] | null {
  const zone = floor.zones.find((z) => z.id === seat.zone);
  const sides = [-0.7, 0.7].map((dx) => offset(seat, dx, -0.05)).sort((a, b) => b[0] + b[1] - a[0] - a[1]);
  return sides.find(([x, z]) => {
    const box = { x, z, w: 0.6, d: 0.6, rot: seat.rot };
    return zone && inRect(zone.rect, box) && !floor.items.some((i) => isSolid(i) && overlaps(boxOfItem(i), box));
  }) ?? null;
}

/** Where an agent is and what it does there; null while the office has no seat for it. */
export function poseOf(office: Office, agentId: string, state: AgentState): Pose | null {
  let known = found.get(office);
  if (!known) found.set(office, (known = new Map()));
  // Finding a seat walks the whole floor, so once per office is enough.
  if (!known.has(agentId)) known.set(agentId, seatTarget(office, agentId));
  const seat = known.get(agentId);
  if (!seat) return null;
  const { floor, target } = seat;
  const rotation = target.rot * DEG;
  const pose: Pose = { floor, x: target.x, z: target.z, rotation, clip: CLIP[state] };
  /** Metres forward along the way the seat faces. */
  const step = (by: number): void => {
    pose.x += Math.sin(rotation) * by;
    pose.z += Math.cos(rotation) * by;
  };
  if (target.kind.endsWith('_stand')) {
    if (!STANDING.has(pose.clip)) pose.clip = state === 'idle' ? 'drink_tea' : 'think';
  } else if (STANDING.has(pose.clip)) {
    // Never inside the chair: beside a desk chair, where its back does not hide the agent; in front of anything else.
    const spot = target.kind === 'desk' && besideChair(office.floors[floor]!, target);
    if (spot) [pose.x, pose.z] = spot;
    else step(target.kind === 'desk' ? -0.6 : 0.45);
  } else {
    for (const item of office.floors[floor]!.items) {
      const at = seatsOf(item).findIndex(([x, z]) => Math.abs(x - target.x) < 0.01 && Math.abs(z - target.z) < 0.01);
      if (at < 0) continue;
      pose.anchor = { item: item.id, name: at ? `seat_anchor_${at + 1}` : 'seat_anchor' };
      break;
    }
  }
  return pose;
}
