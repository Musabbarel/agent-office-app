// Walk grid, named targets and A*. Pure.
import { pieceOf } from './catalog.ts';
import * as C from './config.ts';
import { boxOfItem, boxOfRect, doorBox, extent, isSolid, pointInRect, seatsOf, stairFeet, wallsOf, type Box, type Wall } from './geometry.ts';
import type { Floor, Office, Rect, Zone } from './schema.ts';

export type Point = [x: number, z: number];

export interface Grid {
  x0: number;
  z0: number;
  cols: number;
  rows: number;
  /** 1 where an agent's centre may be. */
  free: Uint8Array;
}

export function makeGrid(bounds: Rect, floors: Rect[], obstacles: Box[], walls: Wall[]): Grid {
  const cols = Math.ceil(bounds.w / C.CELL);
  const rows = Math.ceil(bounds.d / C.CELL);
  const grid: Grid = { x0: bounds.x, z0: bounds.z, cols, rows, free: new Uint8Array(cols * rows) };
  for (const rect of floors) paint(grid, boxOfRect(rect), 0, 1);
  for (const box of obstacles) paint(grid, box, C.AGENT_RADIUS, 0);
  for (const w of walls) {
    paint(grid, { x: (w.x1 + w.x2) / 2, z: (w.z1 + w.z2) / 2, w: w.x2 - w.x1 || 0.1, d: w.z2 - w.z1 || 0.1, rot: 0 }, C.AGENT_RADIUS, 0);
  }
  return grid;
}

/** Sets every cell whose centre lies within the box grown by `grow`. */
export function paint(grid: Grid, box: Box, grow: number, value: 0 | 1): void {
  const [ex, ez] = extent(box);
  const angle = (box.rot * Math.PI) / 180;
  const sin = Math.sin(angle);
  const cos = Math.cos(angle);
  const clamp = (v: number, max: number): number => Math.min(max, Math.max(0, v));
  const c0 = clamp(Math.floor((box.x - ex - grow - grid.x0) / C.CELL), grid.cols);
  const c1 = clamp(Math.ceil((box.x + ex + grow - grid.x0) / C.CELL), grid.cols);
  const r0 = clamp(Math.floor((box.z - ez - grow - grid.z0) / C.CELL), grid.rows);
  const r1 = clamp(Math.ceil((box.z + ez + grow - grid.z0) / C.CELL), grid.rows);
  for (let r = r0; r < r1; r++) {
    const dz = grid.z0 + (r + 0.5) * C.CELL - box.z;
    for (let c = c0; c < c1; c++) {
      const dx = grid.x0 + (c + 0.5) * C.CELL - box.x;
      if (Math.abs(dx * cos - dz * sin) <= box.w / 2 + grow && Math.abs(dx * sin + dz * cos) <= box.d / 2 + grow) {
        grid.free[r * grid.cols + c] = value;
      }
    }
  }
}

const centre = (grid: Grid, index: number): Point => [
  grid.x0 + ((index % grid.cols) + 0.5) * C.CELL,
  grid.z0 + (Math.floor(index / grid.cols) + 0.5) * C.CELL,
];

/** Every cell connected to `start` (4-neighbour). */
export function flood(grid: Grid, start: number): Uint8Array {
  const seen = new Uint8Array(grid.free.length);
  if (start < 0 || !grid.free[start]) return seen;
  const queue = [start];
  seen[start] = 1;
  const { cols, free } = grid;
  while (queue.length) {
    const i = queue.pop()!;
    const column = i % cols;
    for (const next of [column > 0 ? i - 1 : -1, column < cols - 1 ? i + 1 : -1, i - cols, i + cols]) {
      if (next >= 0 && next < free.length && free[next] && !seen[next]) {
        seen[next] = 1;
        queue.push(next);
      }
    }
  }
  return seen;
}

/** Index of the allowed cell nearest to a point, within `reach` metres and `within`; -1 if none. */
export function nearest(grid: Grid, allowed: Uint8Array, x: number, z: number, reach: number, within?: Rect): number {
  let best = -1;
  let bestDistance = reach * reach;
  const c0 = Math.max(0, Math.floor((x - reach - grid.x0) / C.CELL));
  const c1 = Math.min(grid.cols - 1, Math.ceil((x + reach - grid.x0) / C.CELL));
  const r0 = Math.max(0, Math.floor((z - reach - grid.z0) / C.CELL));
  const r1 = Math.min(grid.rows - 1, Math.ceil((z + reach - grid.z0) / C.CELL));
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const i = r * grid.cols + c;
      if (!allowed[i]) continue;
      const [px, pz] = centre(grid, i);
      const distance = (px - x) ** 2 + (pz - z) ** 2;
      if (distance <= bestDistance && (!within || pointInRect(within, px, pz))) {
        best = i;
        bestDistance = distance;
      }
    }
  }
  return best;
}

export type TargetKind =
  | 'desk' | 'meeting' | 'lounge' | 'tea' | 'presenter' | 'entrance' | 'stairs' | 'door'
  | 'meeting_stand' | 'lounge_stand' | 'tea_stand';

export interface Target {
  kind: TargetKind;
  zone: string;
  /** Where the agent ends up (sitting or standing). */
  x: number;
  z: number;
  /** The way it faces there, degrees around Y. */
  rot: number;
  /** Walkable point to path to before settling; null if it cannot be reached. */
  approach: Point | null;
}

export interface Nav {
  grid: Grid;
  /** Names: `desk:<deskId>`, `meeting:<n>`, `lounge:<n>`, `tea:<n>`, `door:<zoneId>`, `presenter`, `entrance`, `stairs`, `*_stand:<n>`. */
  targets: Record<string, Target>;
}

const BREAK_ZONES = new Set<Zone['kind']>(['lounge', 'library', 'court']);

export function boundsOf(floor: Floor): Rect {
  return {
    x: 0,
    z: 0,
    w: Math.max(...floor.zones.map((z) => z.rect.x + z.rect.w)),
    d: Math.max(...floor.zones.map((z) => z.rect.z + z.rect.d)),
  };
}

export function navOf(floor: Floor): Nav {
  const stairsOpen = floor.items.some((i) => i.name.startsWith('architecture/stairs/'));
  const obstacles = floor.items.filter(isSolid).map(boxOfItem);
  const grid = makeGrid(boundsOf(floor), floor.zones.map((z) => z.rect), obstacles, wallsOf(floor));
  const zones = new Map(floor.zones.map((z) => [z.id, z]));

  // Ways in: the entrance on the ground floor, the low end of the stairs above it.
  const s = floor.stairs;
  const way = floor.entrance ?? null;
  const start: Point = way
    ? way.side === 'n' ? [way.at, 0.4] : way.side === 'w' ? [0.4, way.at] : [way.at, way.at]
    : stairFeet(s)[0]!;
  // Upstairs, take whichever side of the stairs opens onto the most floor.
  const starts: Point[] = way ? [start] : stairFeet(s);
  let startCell = -1;
  let reached: Uint8Array = new Uint8Array(grid.free.length);
  let size = 0;
  for (const [x, z] of starts) {
    const cell = nearest(grid, grid.free, x, z, way ? 1.2 : 0.5);
    if (cell < 0 || reached[cell]) continue;
    const seen = flood(grid, cell);
    const found = seen.reduce((sum, v) => sum + v, 0);
    if (found > size) [startCell, reached, size] = [cell, seen, found];
  }

  const targets: Record<string, Target> = {};
  const count: Record<string, number> = {};
  const add = (kind: TargetKind, zone: Zone, x: number, z: number, rot: number, reach: number, name?: string): void => {
    const i = nearest(grid, reached, x, z, reach, zone.rect);
    count[kind] ??= 0;
    targets[name ?? `${kind}:${count[kind]++}`] = { kind, zone: zone.id, x, z, rot, approach: i < 0 ? null : centre(grid, i) };
  };

  for (const item of floor.items) {
    const zone = zones.get(item.zone);
    if (!zone) continue;
    const piece = pieceOf(item.name);
    if (piece === 'office_chair' && item.parent) add('desk', zone, item.x, item.z, item.rot, 1.3, `desk:${item.parent}`);
    else if (piece === 'meeting_chair') add('meeting', zone, item.x, item.z, item.rot, 1.2);
    else if (piece === 'stool') add('tea', zone, item.x, item.z, item.rot, 1.2);
    else if (piece === 'sofa' && BREAK_ZONES.has(zone.kind)) {
      for (const [x, z] of seatsOf(item)) add('lounge', zone, x, z, item.rot, 1.2);
    } else if ((piece === 'armchair' || piece === 'pouf') && BREAK_ZONES.has(zone.kind)) {
      add('lounge', zone, item.x, item.z, item.rot, 1.2);
    }
  }
  if (startCell >= 0 && floor.entrance) {
    const zone = floor.zones.find((z) => pointInRect(z.rect, start[0], start[1]))!;
    add('entrance', zone, start[0], start[1], 0, 1.2, 'entrance');
  }
  if (stairsOpen) {
    const zone = floor.zones.find((z) => pointInRect(z.rect, s.x + s.w / 2, s.z + s.d / 2))!;
    const feet = stairFeet(s);
    let [x, z] = feet[0]!;
    let i = -1;
    for (const foot of feet) {
      i = nearest(grid, reached, foot[0], foot[1], 0.5);
      if (i >= 0) {
        [x, z] = foot;
        break;
      }
    }
    targets.stairs = { kind: 'stairs', zone: zone.id, x, z, rot: 0, approach: i < 0 ? null : centre(grid, i) };
  }
  for (const zone of floor.zones) {
    if (zone.door) {
      const box = doorBox(zone.rect, zone.door);
      const inward = zone.door.side === 'n' ? [0, 0.4] : zone.door.side === 's' ? [0, -0.4] : zone.door.side === 'w' ? [0.4, 0] : [-0.4, 0];
      add('door', zone, box.x + inward[0]!, box.z + inward[1]!, 0, 0.6, `door:${zone.id}`);
    }
    if (zone.presenter) add('presenter', zone, zone.presenter[0], zone.presenter[1], 0, 1.2, 'presenter');
    const stand: TargetKind | null = zone.kind === 'meeting' ? 'meeting_stand'
      : BREAK_ZONES.has(zone.kind) ? 'lounge_stand' : zone.kind === 'tea' ? 'tea_stand' : null;
    if (!stand) continue;
    // Spare standing room, so a crowd never runs out of places.
    const picked: Point[] = [];
    for (let z = zone.rect.z + 0.6; z < zone.rect.z + zone.rect.d - 0.3; z += 0.75) {
      for (let x = zone.rect.x + 0.6; x < zone.rect.x + zone.rect.w - 0.3 && picked.length < 24; x += 0.75) {
        const i = nearest(grid, reached, x, z, 0.3, zone.rect);
        if (i < 0) continue;
        const [px, pz] = centre(grid, i);
        picked.push([px, pz]);
        add(stand, zone, px, pz, 0, 0.1);
      }
    }
  }
  return { grid, targets };
}

// Buffers of the path search, kept between searches: a walk is planned while the office is drawn.
let cost = new Float64Array(0);
let previous = new Int32Array(0);
let done = new Uint8Array(0);
let estimates = new Float64Array(0);
let cells = new Int32Array(0);

/** A* over 8 neighbours without cutting corners. Returns cell centres from `from` to `to`, or null. */
export function findPath(grid: Grid, from: Point, to: Point): Point[] | null {
  const start = nearest(grid, grid.free, from[0], from[1], 1);
  const goal = nearest(grid, grid.free, to[0], to[1], 1);
  if (start < 0 || goal < 0) return null;
  const { cols, rows, free } = grid;
  const size = free.length;
  if (cost.length < size) {
    cost = new Float64Array(size);
    previous = new Int32Array(size);
    done = new Uint8Array(size);
    // A cell is pushed at most once per neighbour.
    estimates = new Float64Array(size * 8 + 1);
    cells = new Int32Array(size * 8 + 1);
  }
  cost.fill(Infinity, 0, size);
  previous.fill(-1, 0, size);
  done.fill(0, 0, size);
  const goalColumn = goal % cols;
  const goalRow = (goal - goalColumn) / cols;
  // A binary heap in two arrays, ordered by estimate.
  let count = 1;
  estimates[0] = 0;
  cells[0] = start;
  cost[start] = 0;
  while (count) {
    const i: number = cells[0]!;
    // The last entry takes the top and sinks to its place.
    const estimate = estimates[--count]!;
    const moved = cells[count]!;
    let hole = 0;
    for (let child = 1; child < count; child = 2 * hole + 1) {
      if (child + 1 < count && estimates[child + 1]! < estimates[child]!) child++;
      if (estimate <= estimates[child]!) break;
      estimates[hole] = estimates[child]!;
      cells[hole] = cells[child]!;
      hole = child;
    }
    estimates[hole] = estimate;
    cells[hole] = moved;
    if (i === goal) {
      const path: Point[] = [];
      for (let at = goal; at >= 0; at = previous[at]!) path.push(centre(grid, at));
      return path.reverse();
    }
    if (done[i]) continue;
    done[i] = 1;
    const c = i % cols;
    const r = (i - c) / cols;
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if ((!dr && !dc) || c + dc < 0 || c + dc >= cols || r + dr < 0 || r + dr >= rows) continue;
        const next = i + dr * cols + dc;
        if (!free[next] || (dr && dc && (!free[i + dc] || !free[i + dr * cols]))) continue;
        const total = cost[i]! + (dr && dc ? Math.SQRT2 : 1);
        if (total >= cost[next]!) continue;
        cost[next] = total;
        previous[next] = i;
        const dx = Math.abs(c + dc - goalColumn);
        const dz = Math.abs(r + dr - goalRow);
        // A hair over the true distance: of equally long ways only one is explored.
        const value = total + (Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz)) * 1.001;
        let at = count++;
        for (let up = (at - 1) >> 1; at > 0 && estimates[up]! > value; up = (at - 1) >> 1) {
          estimates[at] = estimates[up]!;
          cells[at] = cells[up]!;
          at = up;
        }
        estimates[at] = value;
        cells[at] = next;
      }
    }
  }
  return null;
}

/** The target an agent sits at, from its saved seat. */
export function seatTarget(office: Office, agentId: string): { floor: number; name: string; target: Target } | null {
  const seat = Object.hasOwn(office.seats, agentId) ? office.seats[agentId] : undefined;
  if (!seat) return null;
  const { targets } = navOf(office.floors[seat.floor]!);
  let name = `desk:${seat.desk}`;
  if (seat.desk === undefined) {
    const spots = Object.keys(targets).filter((n) => /^(lounge|tea)(_stand)?:/.test(n));
    name = spots[(seat.overflow ?? 0) % spots.length]!;
  }
  const target = targets[name];
  return target ? { floor: seat.floor, name, target } : null;
}
