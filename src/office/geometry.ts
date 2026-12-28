// Footprints, visibility and walls. Pure.
import { groupOf, pieceOf } from './catalog.ts';
import * as C from './config.ts';
import type { Door, Floor, Item, Rect, Side, Zone } from './schema.ts';

/** A rectangle on the floor: centre, size and rotation in degrees. */
export interface Box {
  x: number;
  z: number;
  w: number;
  d: number;
  rot: number;
}

export const round = (value: number): number => Math.round(value * 1000) / 1000 || 0;
export const boxOfItem = (item: Item): Box => ({ x: item.x, z: item.z, w: item.size[0], d: item.size[2], rot: item.rot });
export const boxOfRect = (r: Rect): Box => ({ x: r.x + r.w / 2, z: r.z + r.d / 2, w: r.w, d: r.d, rot: 0 });

const directions = new Map<number, ReturnType<typeof axes>>();

/** Unit vectors of a rotated piece: `front` is its local +Z, `right` its local +X. */
export function axes(rot: number): { front: [number, number]; right: [number, number] } {
  let known = directions.get(rot);
  if (!known) {
    const angle = (rot * Math.PI) / 180;
    const sin = Math.sin(angle);
    const cos = Math.cos(angle);
    directions.set(rot, (known = { front: [sin, cos], right: [cos, -sin] }));
  }
  return known;
}

/** World position of a point given in a piece's local frame. */
export function offset(box: { x: number; z: number; rot: number }, right: number, front: number): [number, number] {
  const a = axes(box.rot);
  return [round(box.x + a.right[0] * right + a.front[0] * front), round(box.z + a.right[1] * right + a.front[1] * front)];
}

/** Half extents of the axis-aligned bounds. */
export function extent(box: Box): [number, number] {
  const { front, right } = axes(box.rot);
  return [
    (Math.abs(right[0]) * box.w + Math.abs(front[0]) * box.d) / 2,
    (Math.abs(right[1]) * box.w + Math.abs(front[1]) * box.d) / 2,
  ];
}

export const inRect = (rect: Rect, box: Box, slack = 0.001): boolean => {
  const [ex, ez] = extent(box);
  return box.x - ex >= rect.x - slack && box.x + ex <= rect.x + rect.w + slack
    && box.z - ez >= rect.z - slack && box.z + ez <= rect.z + rect.d + slack;
};

export const pointInRect = (rect: Rect, x: number, z: number): boolean =>
  x >= rect.x && x <= rect.x + rect.w && z >= rect.z && z <= rect.z + rect.d;

/** Separating axis test. Touching is not overlapping. */
export function overlaps(a: Box, b: Box, slack = 0.01): boolean {
  // Most pairs are far apart: compare the circles around them first.
  const reach = (Math.sqrt(a.w * a.w + a.d * a.d) + Math.sqrt(b.w * b.w + b.d * b.d)) / 2;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  if (dx * dx + dz * dz > reach * reach) return false;
  const pa = axes(a.rot);
  const pb = axes(b.rot);
  const radius = (box: Box, p: ReturnType<typeof axes>, n: [number, number]): number =>
    (Math.abs(p.right[0] * n[0] + p.right[1] * n[1]) * box.w + Math.abs(p.front[0] * n[0] + p.front[1] * n[1]) * box.d) / 2;
  return [pa.right, pa.front, pb.right, pb.front].every(
    (n) => Math.abs(dx * n[0] + dz * n[1]) < radius(a, pa, n) + radius(b, pb, n) - slack,
  );
}

export const isRug = (item: Item): boolean => groupOf(item.name) === 'rugs';
/** Stands on the floor and cannot be walked through. */
export const isSolid = (item: Item): boolean => item.y === 0 && !isRug(item);

const SEAT_PIECES = new Set(['office_chair', 'meeting_chair', 'sofa', 'armchair', 'stool', 'pouf']);

/** The places to sit on a piece: three on a sofa, one on any other seat, none elsewhere. */
export function seatsOf(item: Item): [number, number][] {
  const piece = pieceOf(item.name);
  if (!SEAT_PIECES.has(piece)) return [];
  return piece === 'sofa' ? [-0.6, 0, 0.6].map((shift) => offset(item, shift, 0)) : [[item.x, item.z]];
}

/** Tall enough to hide an agent. A chair or armchair is where one sits, even if its back ends just above an agent. */
export const canHide = (name: string, height: number): boolean =>
  height > C.AGENT_HEIGHT && !pieceOf(name).endsWith('chair');

/**
 * Whether a piece of height `height` hides an agent seated at (x, z). The camera ray rises one metre
 * for every metre in +X and +Z. Only pieces taller than an agent count.
 */
export function hides(box: Box, height: number, x: number, z: number): boolean {
  if (height <= C.AGENT_HEIGHT) return false;
  const [ex, ez] = extent(box);
  return [-0.2, 0, 0.2].some((shift) => {
    const sx = x + shift;
    const sz = z - shift;
    const near = Math.max(box.x - ex - sx, box.z - ez - sz, 0.01);
    const far = Math.min(box.x + ex - sx, box.z + ez - sz, height - C.SIGHT_HEIGHT);
    return near < far;
  });
}

/** Places to step off the stairs: the low end first, then beside it. */
export const stairFeet = (s: Rect): [number, number][] => (s.w < s.d
  ? [[s.x + s.w / 2, s.z + s.d + 0.4], [s.x + s.w + 0.4, s.z + s.d - 0.5], [s.x - 0.4, s.z + s.d - 0.5]]
  : [[s.x - 0.4, s.z + s.d / 2], [s.x + s.w - 0.5, s.z + s.d + 0.4], [s.x + s.w + 0.4, s.z + s.d / 2]]);

/** The floor kept free at the low end of the stairs. */
export function landingBox(s: Rect): Box {
  const [x, z] = stairFeet(s)[0]!;
  return { x, z: s.w < s.d ? z + 0.15 : z, w: s.w < s.d ? s.w : 1.1, d: s.w < s.d ? 1.1 : s.d, rot: 0 };
}

/** The floor kept free in front of a door, on both sides. */
export function doorBox(rect: Rect, door: Door): Box {
  const depth = C.DOOR_CLEARANCE * 2;
  const width = C.DOOR_WIDTH;
  if (door.side === 'n') return { x: door.at, z: rect.z, w: width, d: depth, rot: 0 };
  if (door.side === 's') return { x: door.at, z: rect.z + rect.d, w: width, d: depth, rot: 0 };
  const x = door.side === 'w' ? rect.x : rect.x + rect.w;
  return { x, z: door.at, w: depth, d: width, rot: 0 };
}

export const isEnclosed = (zone: Zone): boolean => zone.kind === 'lead' || zone.kind === 'meeting' || zone.kind === 'team';

export interface Wall {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  /** `full`: tall back wall (on x=0 or z=0). `cut`: outer wall lowered for the camera. `glass`: room partition. */
  kind: 'full' | 'cut' | 'glass';
  side: Side;
}

const STEP = 0.5;

/** Height of the surface things stand on. */
export const surfaceOf = (item: Item): number =>
  pieceOf(item.name) === 'wall_shelf' ? round(item.y + item.size[1] / 2 + C.SHELF_BOARD) : round(item.y + item.size[1]);

const cache = new Map<string, Wall[]>();

/** Walls follow from the zones, so they are never saved. Zone rectangles sit on a 0.5 m grid. */
export function wallsOf(floor: Floor): Wall[] {
  // Asked for constantly while furnishing, and the zones rarely change.
  const key = floor.zones.map((z) => `${isEnclosed(z) ? 1 : 0},${z.rect.x},${z.rect.z},${z.rect.w},${z.rect.d},${z.door?.side},${z.door?.at}`).join(';');
  let walls = cache.get(key);
  if (!walls) {
    if (cache.size > 200) cache.clear();
    cache.set(key, (walls = buildWalls(floor)));
  }
  return walls;
}

function buildWalls(floor: Floor): Wall[] {
  const cols = Math.max(...floor.zones.map((z) => z.rect.x + z.rect.w)) / STEP;
  const rows = Math.max(...floor.zones.map((z) => z.rect.z + z.rect.d)) / STEP;
  const cells = new Uint8Array(cols * rows);
  for (const { rect: r } of floor.zones) {
    for (let z = r.z / STEP; z < (r.z + r.d) / STEP; z++) cells.fill(1, z * cols + r.x / STEP, z * cols + (r.x + r.w) / STEP);
  }
  const inside = (x: number, z: number): boolean => x >= 0 && z >= 0 && x < cols && z < rows && cells[z * cols + x] === 1;
  const walls: Wall[] = [];
  const edges = new Map<string, number[]>();
  const edge = (kind: Wall['kind'], side: Side, line: number, at: number): void => {
    const key = `${kind}|${side}|${line}`;
    if (!edges.has(key)) edges.set(key, []);
    edges.get(key)!.push(at);
  };
  for (let z = 0; z < rows; z++) {
    for (let x = 0; x < cols; x++) {
      if (!inside(x, z)) continue;
      if (!inside(x, z - 1)) edge(z === 0 ? 'full' : 'cut', 'n', z, x);
      if (!inside(x, z + 1)) edge('cut', 's', z + 1, x);
      if (!inside(x - 1, z)) edge(x === 0 ? 'full' : 'cut', 'w', x, z);
      if (!inside(x + 1, z)) edge('cut', 'e', x + 1, z);
    }
  }
  for (const zone of floor.zones.filter(isEnclosed)) {
    const r = zone.rect;
    for (const side of ['n', 's', 'w', 'e'] as const) {
      const along = side === 'n' || side === 's';
      const line = (side === 'n' ? r.z : side === 's' ? r.z + r.d : side === 'w' ? r.x : r.x + r.w) / STEP;
      const start = (along ? r.x : r.z) / STEP;
      const end = start + (along ? r.w : r.d) / STEP;
      for (let at = start; at < end; at++) {
        const out = side === 'n' ? [at, line - 1] : side === 's' ? [at, line] : side === 'w' ? [line - 1, at] : [line, at];
        const isDoor = zone.door?.side === side && Math.abs((at + 0.5) * STEP - zone.door.at) < C.DOOR_WIDTH / 2;
        if (!isDoor && inside(out[0]!, out[1]!)) edge('glass', side, line, at);
      }
    }
  }
  for (const [key, list] of edges) {
    const [kind, side, lineText] = key.split('|') as [Wall['kind'], Side, string];
    const line = Number(lineText) * STEP;
    list.sort((a, b) => a - b);
    let start = list[0]!;
    for (let i = 0; i < list.length; i++) {
      if (list[i + 1] !== undefined && list[i + 1]! <= list[i]! + 1) continue;
      const from = start * STEP;
      const to = (list[i]! + 1) * STEP;
      walls.push(
        side === 'n' || side === 's'
          ? { x1: from, z1: line, x2: to, z2: line, kind, side }
          : { x1: line, z1: from, x2: line, z2: to, kind, side },
      );
      start = list[i + 1]!;
    }
  }
  return walls;
}

/** A stretch of a back wall: along x for the north wall (z=0), along z for the west wall (x=0). */
export interface Span {
  side: 'n' | 'w';
  from: number;
  to: number;
}

export const spansCross = (a: Span, b: Span): boolean => a.side === b.side && a.from < b.to - 0.01 && b.from < a.to - 0.01;

/** The part of a back wall that a rectangle touches, if any. */
export function wallSpans(r: Rect): Span[] {
  const spans: Span[] = [];
  if (r.z < 0.3) spans.push({ side: 'n', from: r.x, to: r.x + r.w });
  if (r.x < 0.3) spans.push({ side: 'w', from: r.z, to: r.z + r.d });
  return spans;
}

/** Stretches without windows: meeting screen and kitchen walls, the entrance and the stairs. */
export function blindSpans(floor: Floor): Span[] {
  const spans = floor.zones.filter((z) => z.kind === 'meeting' || z.kind === 'tea').flatMap((z) => wallSpans(z.rect));
  spans.push(...wallSpans(floor.stairs));
  const e = floor.entrance;
  if (e && (e.side === 'n' || e.side === 'w')) {
    spans.push({ side: e.side, from: e.at - C.DOOR_WIDTH / 2, to: e.at + C.DOOR_WIDTH / 2 });
  }
  return spans;
}

/** Where the window pattern puts windows across a stretch of back wall, however long the wall is today. */
export function windowPattern(floor: Floor, span: Span): Span[] {
  const blind = blindSpans(floor);
  const windows: Span[] = [];
  const first = C.WINDOW.from + C.WINDOW.every * Math.max(0, Math.floor((span.from - C.WINDOW.from) / C.WINDOW.every));
  for (let at = first; at < span.to; at += C.WINDOW.every) {
    const window: Span = { side: span.side, from: at, to: at + C.WINDOW.width };
    if (spansCross(window, span) && !blind.some((b) => spansCross(b, window))) windows.push(window);
  }
  return windows;
}

/** Windows of the back walls. Positions are absolute, so a longer wall only adds windows. */
export function windowsOf(floor: Floor): Span[] {
  return wallsOf(floor).filter((w) => w.kind === 'full').flatMap((wall) => {
    const side = wall.side as 'n' | 'w';
    const [from, to] = side === 'n' ? [wall.x1, wall.x2] : [wall.z1, wall.z2];
    return windowPattern(floor, { side, from, to }).filter((w) => w.from >= from && w.to <= to);
  });
}

export const TROPHY_SHELF = { name: 'decor/shelves/trophy_shelf_a', width: 1.34, height: 0.69, y: 1.15 };
/** Wall pieces that are only ornament: the shelf may be drawn in their place. */
const ORNAMENTS = new Set(['frame', 'clock', 'wall_light', 'ivy', 'neon_sign']);

/**
 * Where on a back wall the trophy shelf can hang: a free stretch, preferably of the hall or the lounge.
 * A wall without one gives the place of an ornament, which the picture then leaves out (`hides`).
 */
export function trophyWall(floor: Floor): { side: 'n' | 'w'; at: number; hides: string[] } | null {
  const span = (i: Floor['items'][number]): Span => {
    const centre = i.wall === 'n' ? i.x : i.z;
    return { side: i.wall!, from: centre - i.size[0] / 2, to: centre + i.size[0] / 2 };
  };
  const hung = floor.items.filter((i) => i.wall && !i.parent);
  const e = floor.entrance;
  const blocked = wallSpans(floor.stairs);
  if (e && (e.side === 'n' || e.side === 'w')) blocked.push({ side: e.side, from: e.at - C.DOOR_WIDTH / 2, to: e.at + C.DOOR_WIDTH / 2 });
  for (const i of floor.items) {
    if (!isSolid(i) || i.size[1] <= TROPHY_SHELF.y) continue;
    const [ex, ez] = extent(boxOfItem(i));
    blocked.push(...wallSpans({ x: i.x - ex, z: i.z - ez, w: ex * 2, d: ez * 2 }));
  }
  let best: { side: 'n' | 'w'; at: number; hides: string[] } | null = null;
  let bestScore = Infinity;
  for (const wall of wallsOf(floor)) {
    if (wall.kind !== 'full') continue;
    const side = wall.side as 'n' | 'w';
    const [from, to] = side === 'n' ? [wall.x1, wall.x2] : [wall.z1, wall.z2];
    const half = TROPHY_SHELF.width / 2 + 0.05;
    for (let at = from + half; at <= to - half; at += 0.25) {
      const here: Span = { side, from: at - half, to: at + half };
      if (blocked.some((b) => spansCross(b, here)) || windowPattern(floor, here).length) continue;
      const under = hung.filter((i) => spansCross(span(i), here));
      if (under.some((i) => !ORNAMENTS.has(pieceOf(i.name)))) continue;
      // All of it in one room.
      const kind = floor.zones.find((r) => [here.from + 0.06, here.to - 0.06].every((a) => pointInRect(r.rect, side === 'n' ? a : 0.1, side === 'n' ? 0.1 : a)))?.kind;
      if (!kind) continue;
      const score = under.length * 100 + (kind === 'hall' || kind === 'lounge' ? 0 : kind === 'meeting' || kind === 'tea' ? 20 : 10);
      if (score < bestScore) [best, bestScore] = [{ side, at: round(at), hides: under.map((i) => i.id) }, score];
    }
  }
  return best;
}
