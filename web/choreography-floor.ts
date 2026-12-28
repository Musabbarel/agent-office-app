// What the choreography needs to know about a floor, and the geometry of a walk. Pure.
import { seatsOf } from '../src/office/geometry.ts';
import { findPath, flood, navOf, nearest, type Grid, type Nav, type Point, type Target } from '../src/office/nav.ts';
import { CELL } from '../src/office/config.ts';
import type { Floor, Office } from '../src/office/schema.ts';

export interface Anchor { item: string; name: string }

export interface FloorInfo {
  nav: Nav;
  /** Cells connected to the floor's way in. */
  reached: Uint8Array;
  /** Seat anchor by target name. */
  anchors: Map<string, Anchor>;
}

export const cellOf = (g: Grid, x: number, z: number): number => {
  const c = Math.floor((x - g.x0) / CELL);
  const r = Math.floor((z - g.z0) / CELL);
  return c < 0 || r < 0 || c >= g.cols || r >= g.rows ? -1 : r * g.cols + c;
};

const centreOf = (g: Grid, i: number): Point => [g.x0 + ((i % g.cols) + 0.5) * CELL, g.z0 + (Math.floor(i / g.cols) + 0.5) * CELL];

function floorInfo(floor: Floor): FloorInfo {
  const nav = navOf(floor);
  const first = nav.targets.entrance ?? nav.targets.stairs ?? Object.values(nav.targets).find((t) => t.approach);
  const reached = first?.approach ? flood(nav.grid, cellOf(nav.grid, ...first.approach)) : nav.grid.free;
  const seats: [number, number, Anchor][] = floor.items.flatMap((item) => seatsOf(item).map(([x, z], i): [number, number, Anchor] =>
    [x, z, { item: item.id, name: i ? `seat_anchor_${i + 1}` : 'seat_anchor' }]));
  const anchors = new Map<string, Anchor>();
  for (const [name, t] of Object.entries(nav.targets)) {
    const seat = seats.find(([x, z]) => Math.abs(x - t.x) < 0.01 && Math.abs(z - t.z) < 0.01);
    if (seat) anchors.set(name, seat[2]);
  }
  return { nav, reached, anchors };
}

const cache = new Map<string, FloorInfo>();

/** Walking data of every floor; worked out once per floor plan (tens of milliseconds), not per office message. */
export function floorsOf(office: Office): FloorInfo[] {
  return office.floors.map((floor) => {
    const key = JSON.stringify(floor);
    let known = cache.get(key);
    if (!known) {
      if (cache.size >= 16) cache.clear();
      cache.set(key, (known = floorInfo(floor)));
    }
    return known;
  });
}

/** The point itself if an agent may stand there, else the nearest place it may. */
export function standable(floor: FloorInfo, x: number, z: number): Point {
  const { grid } = floor.nav;
  const i = cellOf(grid, x, z);
  if (i >= 0 && floor.reached[i]) return [x, z];
  const near = nearest(grid, floor.reached, x, z, 1.5);
  return near < 0 ? [x, z] : centreOf(grid, near);
}

export function clear(grid: Grid, a: Point, b: Point): boolean {
  const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (CELL / 4));
  for (let k = 0; k <= steps; k++) {
    const u = steps ? k / steps : 0;
    const i = cellOf(grid, a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u);
    if (i < 0 || !grid.free[i]) return false;
  }
  return true;
}

/** A walk from `from` to `to` with the zigzags of the grid pulled straight. Null if there is no way. */
export function route(floor: FloorInfo, from: Point, to: Point): Point[] | null {
  const { grid } = floor.nav;
  if (clear(grid, from, to)) return [from, to];
  const cells = findPath(grid, from, to);
  if (!cells) return null;
  const all = [from, ...cells, to];
  const out: Point[] = [from];
  for (let i = 0; i < all.length - 1; ) {
    let next = i + 1;
    while (next + 1 < all.length && clear(grid, all[i]!, all[next + 1]!)) next++;
    out.push(all[next]!);
    i = next;
  }
  return out;
}

export interface Line {
  points: Point[];
  /** Distance walked up to each point. */
  at: number[];
  length: number;
}

export function lineOf(points: Point[]): Line {
  const at = [0];
  for (let i = 1; i < points.length; i++) {
    at.push(at[i - 1]! + Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]));
  }
  return { points, at, length: at[at.length - 1]! };
}

export function pointAt({ points, at, length }: Line, d: number): Point {
  const s = Math.min(length, Math.max(0, d));
  let i = 1;
  while (i < points.length - 1 && at[i]! < s) i++;
  const a = points[i - 1]!;
  const b = points[i] ?? a;
  const span = (at[i] ?? 0) - at[i - 1]!;
  const u = span > 0 ? (s - at[i - 1]!) / span : 0;
  return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
}

export type { Point, Target };
