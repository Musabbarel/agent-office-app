// Rule-based placement: every piece goes through `place`, so nothing overlaps, blocks or hides. Pure.
import { DEFAULT_CATALOG, groupOf, isFurniture, pieceOf, type Catalog, type CatalogItem, type Placement } from './catalog.ts';
import * as C from './config.ts';
import {
  boxOfItem, canHide, boxOfRect, doorBox, extent, hides, inRect, isEnclosed, isRug, isSolid, offset, overlaps,
  landingBox, round, seatsOf, spansCross, surfaceOf, blindSpans, wallSpans, wallsOf, windowPattern, pointInRect, type Box, type Span, type Wall,
} from './geometry.ts';
import { boundsOf, makeGrid, navOf, nearest, paint, type Grid } from './nav.ts';
import type { Floor, Item, Office, Rect, Slot, Zone } from './schema.ts';

export type Random = () => number;

/** Seeded generator for one named purpose, so results do not depend on the order of calls. */
export function rng(seed: number, key: string): Random {
  let a = 2166136261 ^ seed;
  for (let i = 0; i < key.length; i++) a = Math.imul(a ^ key.charCodeAt(i), 16777619);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const pick = <T>(random: Random, list: readonly T[]): T => list[Math.floor(random() * list.length)]!;

export interface Context {
  office: Office;
  floor: Floor;
  catalog: Catalog;
}

const cache = new WeakMap<Catalog, Map<string, CatalogItem[]>>();

/**
 * One model among several pieces that may stand `where`. A delivered decor model wins over decor
 * placeholders; furniture is left alone, as a style's furniture arrives all at once.
 */
export function choose(
  ctx: Context, random: Random, pieces: readonly string[], where: Placement, fits?: (model: CatalogItem) => boolean,
): CatalogItem | null {
  const models = preferReal(pieces.flatMap((piece) => variants(ctx, piece)).filter((m) => m.placement.includes(where) && (!fits || fits(m))));
  return models.length ? pick(random, models) : null;
}

const preferReal = (models: CatalogItem[]): CatalogItem[] =>
  models.some((m) => m.real && !isFurniture(m.name)) ? models.filter((m) => m.real || isFurniture(m.name)) : models;

/** All catalog entries for a piece; furniture only in the office's style. */
export function variants(ctx: Context, piece: string): CatalogItem[] {
  let known = cache.get(ctx.catalog);
  if (!known) cache.set(ctx.catalog, (known = new Map()));
  const key = `${ctx.office.style}/${piece}`;
  let found = known.get(key);
  if (!found) {
    const match = (c: CatalogItem): boolean => pieceOf(c.name) === piece && !c.name.startsWith('architecture/')
      && (!isFurniture(c.name) || groupOf(c.name) === ctx.office.style);
    found = ctx.catalog.filter(match);
    // A manifest may still lack a piece or name it differently: fall back to the placeholder.
    if (!found.length) found = DEFAULT_CATALOG.filter(match);
    known.set(key, found);
  }
  return found;
}

export function add(ctx: Context, zone: Zone, model: CatalogItem, x: number, z: number, rot: number, extra: Partial<Item> = {}): Item {
  const item: Item = {
    id: `i${ctx.office.nextId++}`,
    name: model.name,
    x: round(x),
    y: 0,
    z: round(z),
    rot: round(((rot % 360) + 360) % 360),
    size: [...model.size],
    zone: zone.id,
    ...extra,
  };
  ctx.floor.items.push(item);
  return item;
}

/** A desk's footprint, its chair's and the space behind the chair needed to get in. */
export function deskBoxes(slot: { x: number; z: number; rot: number }, desk: CatalogItem, chair: CatalogItem): [Box, Box, Box] {
  const chairFront = desk.size[2] / 2 + chair.size[2] / 2;
  const [cx, cz] = offset(slot, 0, chairFront);
  const [ax, az] = offset(slot, 0, chairFront + chair.size[2] / 2 + 0.25);
  return [
    { x: slot.x, z: slot.z, w: desk.size[0], d: desk.size[2], rot: slot.rot },
    { x: cx, z: cz, w: chair.size[0], d: chair.size[2], rot: slot.rot },
    { x: ax, z: az, w: chair.size[0], d: 0.5, rot: slot.rot },
  ];
}

/** The largest footprint of a piece over its variations, so a plan fits any of them. */
export function largest(ctx: Context, piece: string): CatalogItem {
  const all = variants(ctx, piece);
  const max = (i: 0 | 1 | 2): number => Math.max(...all.map((c) => c.size[i]));
  return { ...all[0]!, size: [max(0), max(1), max(2)] };
}

const planned = new WeakMap<Slot, [Box, Box, Box]>();

/** The room a planned desk takes. A slot belongs to one office, so its boxes never change. */
export function plannedDesk(ctx: Context, slot: Slot): [Box, Box, Box] {
  let boxes = planned.get(slot);
  if (!boxes) planned.set(slot, (boxes = deskBoxes(slot, largest(ctx, 'desk'), largest(ctx, 'office_chair'))));
  return boxes;
}

/** Every point on this floor where an agent may sit, built or planned. */
export function seatPoints(ctx: Context): [number, number][] {
  const points = ctx.floor.items.flatMap(seatsOf);
  for (const zone of ctx.floor.zones) {
    for (const slot of zone.plan ?? []) {
      const chair = plannedDesk(ctx, slot)[1];
      points.push([chair.x, chair.z]);
    }
  }
  return points;
}

/** Tall things that already stand and could hide a seat, including the future stairs. */
export function occluders(floor: Floor): [Box, number][] {
  const list: [Box, number][] = floor.items
    .filter((i) => isSolid(i) && canHide(i.name, i.size[1]))
    .map((i) => [boxOfItem(i), i.size[1]]);
  if (!floor.items.some((i) => i.name.startsWith('architecture/stairs/'))) list.push([boxOfRect(floor.stairs), C.WALL_HEIGHT]);
  return list;
}

export function zoneGrid(floor: Floor, zone: Zone, obstacles: Box[], walls: Wall[]): Grid {
  return makeGrid(zone.rect, [zone.rect], obstacles, walls);
}

/** Areas this small are nooks behind furniture, not a lost part of the floor. */
const NOOK = 8;
const OPEN = 200;

/**
 * Cells connected to `start`, breadth first, until `enough` says stop. Returns how many were visited
 * and marks them in `seen`.
 */
function spread(grid: Grid, start: number, seen: Uint8Array, enough: (cell: number, count: number) => boolean): number {
  const { cols, free } = grid;
  const queue = [start];
  seen[start] = 1;
  if (enough(start, 1)) return 1;
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head]!;
    const column = i % cols;
    for (let way = 0; way < 4; way++) {
      const next = way === 0 ? (column > 0 ? i - 1 : -1) : way === 1 ? (column < cols - 1 ? i + 1 : -1) : way === 2 ? i - cols : i + cols;
      if (next < 0 || next >= free.length || !free[next] || seen[next]) continue;
      seen[next] = 1;
      queue.push(next);
      if (enough(next, queue.length)) return queue.length;
    }
  }
  return queue.length;
}

/** Whether adding `box` separates free floor around it that was connected before. */
function cuts(after: Grid, box: Box, before: Grid): boolean {
  const margin = C.AGENT_RADIUS + 2 * C.CELL;
  const [ex, ez] = extent(box);
  const column = (x: number): number => Math.min(after.cols - 1, Math.max(0, Math.floor((x - after.x0) / C.CELL)));
  const row = (z: number): number => Math.min(after.rows - 1, Math.max(0, Math.floor((z - after.z0) / C.CELL)));
  const ring: number[] = [];
  for (let r = row(box.z - ez - margin); r <= row(box.z + ez + margin); r++) {
    for (let c = column(box.x - ex - margin); c <= column(box.x + ex + margin); c++) {
      const i = r * after.cols + c;
      if (after.free[i]) ring.push(i);
    }
  }
  const seen = new Uint8Array(after.free.length);
  const waiting = new Set(ring);
  /** One cell of each separate area that touches the new piece. */
  const areas: number[] = [];
  for (const start of ring) {
    if (seen[start]) continue;
    // Stops as soon as the whole neighbourhood is connected, which is usually close by.
    const size = spread(after, start, seen, (cell, count) => {
      waiting.delete(cell);
      return waiting.size === 0 && count > NOOK;
    });
    if (size > NOOK) areas.push(start);
  }
  if (areas.length < 2) return false;
  // The ring may reach across a wall, so compare every pair: two areas that were one before are cut.
  const reached = new Uint8Array(before.free.length);
  return areas.some((start) => {
    if (reached[start]) return true;
    spread(before, start, reached, () => false);
    return false;
  });
}

/**
 * Whether an agent can still get close to a point: from the cell `from` (the room's door), or, in an
 * open area, from a stretch of floor far too large to be a pocket behind furniture.
 */
function approachable(grid: Grid, x: number, z: number, from: number): boolean {
  const tried = new Uint8Array(grid.free.length);
  const near = grid.free.slice();
  for (;;) {
    const i = nearest(grid, near, x, z, 1.1);
    if (i < 0) return false;
    if (!tried[i]) {
      let found = false;
      spread(grid, i, tried, (cell, count) => (found = from >= 0 ? cell === from : count > OPEN));
      if (found) return true;
    }
    near[i] = 0;
  }
}

/** How far around a team room the walking paths are checked. */
const AROUND = 2;

/** Solid footprints around a zone: items, planned desks and the future stairs. */
function obstaclesAround(ctx: Context, bounds: Rect): Box[] {
  const near = boxOfRect(bounds);
  const boxes = ctx.floor.items.filter(isSolid).map(boxOfItem);
  for (const zone of ctx.floor.zones) {
    for (const slot of zone.plan ?? []) boxes.push(...plannedDesk(ctx, slot).slice(0, 2));
  }
  boxes.push(boxOfRect(ctx.floor.stairs));
  return boxes.filter((b) => overlaps(b, near));
}

const itemSpan = (item: Item): Span => ({
  side: item.wall!,
  from: (item.wall === 'n' ? item.x : item.z) - item.size[0] / 2,
  to: (item.wall === 'n' ? item.x : item.z) + item.size[0] / 2,
});

function isolated(box: Box, obstacles: Box[], walls: Wall[]): boolean {
  // Grown on every side by the widest gap that would still be closed to an agent.
  const gap = 2 * (2 * C.AGENT_RADIUS + C.CELL);
  const grown = { ...box, w: box.w + gap, d: box.d + gap };
  let near = 0;
  for (const other of obstacles) if (overlaps(grown, other, 0) && ++near > 1) return false;
  for (const w of walls) {
    const wall = { x: (w.x1 + w.x2) / 2, z: (w.z1 + w.z2) / 2, w: w.x2 - w.x1 || 0.1, d: w.z2 - w.z1 || 0.1, rot: 0 };
    if (overlaps(grown, wall, 0) && ++near > 1) return false;
  }
  return true;
}

/** The walk grid before a new piece, kept between attempts until the floor changes. */
const grids = new WeakMap<Floor, Map<string, Grid>>();

function gridFor(ctx: Context, shape: Zone): { grid: Grid; walls: Wall[] } {
  const { floor } = ctx;
  const virtual = { ...floor, zones: floor.zones.map((r) => (r.id === shape.id ? shape : r)) };
  const walls = wallsOf(virtual);
  const r = shape.rect;
  // A team room is behind its own door. Anything else can be on the way to somewhere, so it is
  // judged on the whole floor.
  const bounds = shape.kind === 'team'
    ? { x: r.x - AROUND, z: r.z - AROUND, w: r.w + AROUND * 2, d: r.d + AROUND * 2 }
    : boundsOf(virtual);
  let known = grids.get(floor);
  if (!known) grids.set(floor, (known = new Map()));
  const planned = virtual.zones.reduce((n, z) => n + (z.plan?.length ?? 0), 0);
  const key = [floor.items.length, planned, ...virtual.zones.map((z) => `${z.rect.w}x${z.rect.d}`), bounds.x, bounds.z, bounds.w, bounds.d].join();
  let grid = known.get(key);
  if (!grid) {
    known.clear();
    known.set(key, (grid = makeGrid(bounds, virtual.zones.map((v) => v.rect), obstaclesAround(ctx, bounds), walls)));
  }
  return { grid, walls };
}

/** Whether every door and seat of a zone (in the shape `shape`) can still be reached with `box` added. */
function keepsWaysOpen(ctx: Context, zone: Zone, shape: Zone, box: Box, seats: [number, number][]): boolean {
  const { grid: before, walls } = gridFor(ctx, shape);
  // A piece that comes near at most one other obstacle cannot cut the floor in two.
  if (!seats.length && isolated(box, obstaclesAround(ctx, boxBounds(box)), walls)) return true;
  const grid: Grid = { ...before, free: before.free.slice() };
  paint(grid, box, C.AGENT_RADIUS, 0);
  if (cuts(grid, box, before)) return false;

  // Only points near the new piece can have lost their approach.
  const r = shape.rect;
  const reach = Math.max(box.w, box.d) / 2 + 1.6;
  const needed: [number, number][] = [...seatPoints(ctx), ...seats].filter(([x, z]) => pointInRect(r, x, z));
  for (const other of ctx.floor.zones) {
    if (other.door) {
      const door = doorBox(other.rect, other.door);
      if (other.id === zone.id || pointInRect(r, door.x, door.z)) needed.push([door.x, door.z]);
    }
  }
  if (zone.presenter) needed.push(zone.presenter);
  const near = needed.filter(([x, z]) => Math.hypot(x - box.x, z - box.z) <= reach);
  if (!near.length) return true;
  const door = zone.kind === 'team' ? doorBox(r, zone.door!) : null;
  const from = door ? nearest(grid, grid.free, door.x, door.z, 1.2, r) : -1;
  return near.every(([x, z]) => approachable(grid, x, z, from));
}

/** The area in which other obstacles count as near a piece. */
function boxBounds(box: Box): Rect {
  const [ex, ez] = extent(box);
  return { x: box.x - ex - 1, z: box.z - ez - 1, w: ex * 2 + 2, d: ez * 2 + 2 };
}

/** Above this height a shelf or cabinet in the open hides the room behind it. */
const TALL = 1.3;
const BACKED = new Set(['bookshelf', 'cabinet', 'arcade', 'rolling_whiteboard']);
/** Loose things of which a second is company and a third is clutter. */
const TWICE = new Set(['suitcase', 'floor_lamp', 'bin', 'box', 'box_stack', 'backpack', 'umbrella_stand']);

/** Whether a long side of the box stands at a back wall or a glass partition. */
function againstWall(floor: Floor, box: Box): boolean {
  const [ex, ez] = extent(box);
  return wallsOf(floor).some((w) => {
    if (w.kind === 'cut') return false;
    return w.z1 === w.z2
      ? ex >= ez && Math.abs(Math.abs(box.z - w.z1) - ez) < 0.25 && box.x > w.x1 && box.x < w.x2
      : ez >= ex && Math.abs(Math.abs(box.x - w.x1) - ex) < 0.25 && box.z > w.z1 && box.z < w.z2;
  });
}

/**
 * Places a floor piece if the rules allow it: inside its zone, clear of furniture, doors, stairs and
 * walking paths, never hiding a seat and never covering a window or wall item.
 */
export function place(ctx: Context, zone: Zone, model: CatalogItem, x: number, z: number, rot: number): Item | null {
  const { floor } = ctx;
  const box: Box = { x, z, w: model.size[0], d: model.size[2], rot };
  const height = model.size[1];
  if (!inRect(zone.rect, box)) return null;
  const piece = pieceOf(model.name);
  if (TWICE.has(piece) && floor.items.filter((i) => i.zone === zone.id && pieceOf(i.name) === piece).length >= 2) return null;
  if ((zone.kind === 'lounge' || zone.kind === 'hall') && height > TALL && BACKED.has(piece) && !againstWall(floor, box)) return null;
  const rug = groupOf(model.name) === 'rugs';
  if (rug) {
    return floor.items.some((i) => isRug(i) && overlaps(box, boxOfItem(i))) ? null : add(ctx, zone, model, x, z, rot);
  }
  // Keep off the walls: their thickness belongs to the walk grid.
  if (isEnclosed(zone) && !inRect({ x: zone.rect.x + 0.05, z: zone.rect.z + 0.05, w: zone.rect.w - 0.1, d: zone.rect.d - 0.1 }, box)) return null;
  for (const other of floor.zones) {
    if (other.door && overlaps(box, doorBox(other.rect, other.door))) return null;
    // Planned desks and the space to reach them stay free.
    if (other.plan?.some((slot) => plannedDesk(ctx, slot).some((b) => overlaps(box, b)))) return null;
  }
  if (floor.entrance) {
    const e = floor.entrance;
    const mouth: Box = e.side === 'n' ? { x: e.at, z: 0.6, w: C.DOOR_WIDTH, d: 1.2, rot: 0 } : { x: 0.6, z: e.at, w: 1.2, d: C.DOOR_WIDTH, rot: 0 };
    if (overlaps(box, mouth)) return null;
  }
  if (zone.kind === 'corridor') {
    const r = zone.rect;
    const lane = boxOfRect(r);
    if (overlaps(box, r.w > r.d ? { ...lane, d: C.CORRIDOR_LANE } : { ...lane, w: C.CORRIDOR_LANE })) return null;
  }
  const s = floor.stairs;
  if (overlaps(box, landingBox(s))) return null;
  if (overlaps(box, { ...boxOfRect(s), w: s.w + 0.2, d: s.d + 0.2 })) return null;
  if (floor.items.some((i) => isSolid(i) && overlaps(box, boxOfItem(i), -0.02))) return null;
  if (canHide(model.name, height) && seatPoints(ctx).some(([sx, sz]) => hides(box, height, sx, sz))) return null;
  const seats = seatsOf({ name: model.name, x, z, rot } as Item);
  const tall = seats.length ? occluders(floor) : [];
  if (seats.some(([sx, sz]) => tall.some(([b, h]) => hides(b, h, sx, sz)))) return null;

  const [ex, ez] = extent(box);
  const edges = wallSpans({ x: x - ex, z: z - ez, w: ex * 2, d: ez * 2 });
  for (const edge of edges) {
    if (height > 1.1 && windowPattern(floor, edge).length) return null;
    if (floor.items.some((i) => i.wall && i.y < height && spansCross(itemSpan(i), edge))) return null;
  }

  // A team room is judged as it is now and at every depth it will pass through while its desks arrive.
  if (!keepsWaysOpen(ctx, zone, zone, box, seats)) return null;
  const wing = zone.kind === 'team' ? floor.wings[zone.wing!]! : null;
  if (wing) {
    const far = Math.max(wing.depth, ...zone.plan!.map((slot) => slot.depth));
    const deep = Math.min(wing.maxDepth, wing.depth + C.GROWTH_STEP * Math.ceil((far - wing.depth - 0.001) / C.GROWTH_STEP));
    for (let depth = wing.axis === 's' ? zone.rect.d : zone.rect.w; depth < deep; ) {
      depth = Math.min(depth + C.GROWTH_STEP, deep);
      const grown = { ...zone, rect: wing.axis === 's' ? { ...zone.rect, d: depth } : { ...zone.rect, w: depth } };
      if (!keepsWaysOpen(ctx, zone, grown, box, seats)) return null;
    }
  }
  return add(ctx, zone, model, x, z, rot);
}

/** Tries positions in order until one is allowed. */
export function placeAt(ctx: Context, zone: Zone, model: CatalogItem, spots: [number, number, number][]): Item | null {
  for (const [x, z, rot] of spots) {
    const item = place(ctx, zone, model, x, z, rot);
    if (item) return item;
  }
  return null;
}

/** A small item on top of a desk, table, counter or shelf, at a point in the parent's frame. */
export function onTop(ctx: Context, parent: Item, model: CatalogItem, right: number, front: number): Item {
  const zone = ctx.floor.zones.find((z) => z.id === parent.zone)!;
  const [x, z] = offset(parent, right, front);
  return add(ctx, zone, model, x, z, parent.rot, {
    y: surfaceOf(parent),
    parent: parent.id,
    ...(parent.wall ? { wall: parent.wall } : {}),
  });
}

export const SURFACE_PIECES = ['mug', 'papers', 'laptop', 'headphones', 'notebook', 'bottle', 'succulent', 'pothos', 'cactus', 'stack', 'pencil_cup'];

/** Monitor and keyboard in front of the chair; lamp, mug, papers and friends in the corners. */
export function clutterDesk(ctx: Context, desk: Item, random: Random): void {
  const [w, , d] = desk.size;
  const monitor = choose(ctx, random, ['monitor'], 'desk');
  if (monitor) onTop(ctx, desk, monitor, 0, -d / 2 + monitor.size[2] / 2 + 0.05);
  const keyboard = choose(ctx, random, ['keyboard'], 'desk');
  if (keyboard) onTop(ctx, desk, keyboard, 0, 0.18);
  /** Puts a model into one corner: `side` is -1 or 1, `back` is away from the agent. */
  const corner = (model: CatalogItem, side: number, back: boolean): void => {
    const right = side * (w / 2 - model.size[0] / 2 - 0.04);
    const front = d / 2 - model.size[2] / 2 - 0.02;
    onTop(ctx, desk, model, right, back ? -front : front);
  };
  const lampSide = random() < 0.5 ? -1 : 1;
  const lamp = choose(ctx, random, ['desk_lamp'], 'desk');
  if (lamp && random() < 0.8) corner(lamp, lampSide, true);
  const used: string[] = [];
  for (const [side, back] of [[-lampSide, true], [-1, false], [1, false]] as const) {
    if (random() < 0.12) continue;
    const model = choose(ctx, random, SURFACE_PIECES, 'desk', (m) => !used.includes(pieceOf(m.name)) && m.size[0] <= 0.45 && m.size[2] <= 0.45);
    if (!model) continue;
    used.push(pieceOf(model.name));
    corner(model, side, back);
  }
}

/** Spots for loose pieces: corners first, then along the edges, then anywhere. */
function spotsFor(random: Random, rect: Rect, model: CatalogItem, mode: 'corner' | 'edge' | 'any'): [number, number, number] {
  const [w, , d] = model.size;
  const margin = 0.12;
  const along = (from: number, length: number, size: number): number => from + margin + size / 2 + random() * Math.max(0, length - size - margin * 2);
  if (mode === 'any') return [along(rect.x, rect.w, w), along(rect.z, rect.d, d), pick(random, [0, 90, 180, 270])];
  if (mode === 'corner') {
    const east = random() < 0.5;
    const south = random() < 0.5;
    return [
      east ? rect.x + rect.w - w / 2 - margin : rect.x + w / 2 + margin,
      south ? rect.z + rect.d - d / 2 - margin : rect.z + d / 2 + margin,
      0,
    ];
  }
  // Backed against an edge, facing into the zone.
  const edge = pick(random, ['n', 's', 'w', 'e'] as const);
  if (edge === 'n') return [along(rect.x, rect.w, w), rect.z + d / 2 + margin, 0];
  if (edge === 's') return [along(rect.x, rect.w, w), rect.z + rect.d - d / 2 - margin, 180];
  if (edge === 'w') return [rect.x + d / 2 + margin, along(rect.z, rect.d, w), 90];
  return [rect.x + rect.w - d / 2 - margin, along(rect.z, rect.d, w), 270];
}

const PLANTS = ['monstera', 'palm', 'fiddle_fig', 'olive', 'snake_plant', 'fern', 'rubber_plant', 'aloe'];

const POOLS: Record<Zone['kind'], string[]> = {
  lead: ['bookshelf', 'cabinet', 'floor_lamp', 'side_table', 'box', 'pile', 'snake_plant', 'fern', 'monstera'],
  meeting: ['cabinet', 'floor_lamp', 'water_cooler', 'bin', 'backpack', 'fern', 'snake_plant', 'palm', 'rubber_plant'],
  team: [...PLANTS, 'bin', 'bin', 'box', 'box_stack', 'backpack', 'suitcase', 'pile', 'cabinet', 'floor_lamp', 'rolling_whiteboard', 'printer', 'side_table', 'robot_vacuum'],
  lounge: [...PLANTS, 'pouf', 'pouf', 'floor_lamp', 'bookshelf', 'side_table', 'arcade', 'guitar', 'pile', 'backpack', 'floor_cushion'],
  hall: [...PLANTS, 'bin', 'box', 'box_stack', 'backpack', 'suitcase', 'umbrella_stand', 'printer', 'robot_vacuum', 'bookshelf', 'cabinet', 'water_cooler'],
  court: [...PLANTS, ...PLANTS, 'pouf', 'floor_cushion', 'side_table', 'pile'],
  library: ['bookshelf', 'bookshelf', 'armchair', 'side_table', 'floor_lamp', 'pouf', 'pile', 'palm', 'fiddle_fig', 'fern'],
  tea: [...PLANTS, 'pouf', 'bin', 'box', 'side_table'],
  corridor: ['snake_plant', 'fern', 'rubber_plant', 'aloe', 'bin', 'backpack', 'box', 'umbrella_stand', 'robot_vacuum', 'pile'],
};

const RARE = new Set(['arcade', 'guitar', 'robot_vacuum', 'printer', 'water_cooler', 'umbrella_stand', 'rolling_whiteboard']);

/** Fills the free parts of a rectangle of a zone: tall plants in the corners, then loose pieces. */
export function furnishRest(ctx: Context, zone: Zone, rect: Rect, random: Random): void {
  for (let i = 0; i < 8; i++) {
    const model = choose(ctx, random, ['palm', 'monstera', 'fiddle_fig', 'olive', 'rubber_plant', 'fern', 'snake_plant'], 'floor')!;
    place(ctx, zone, model, ...spotsFor(random, rect, model, 'corner'));
  }
  const wanted = Math.floor((rect.w * rect.d) / C.DECOR_AREA);
  let placed = 0;
  const present = new Set(ctx.floor.items.map((i) => pieceOf(i.name)));
  for (let attempt = 0; attempt < wanted * 4 && placed < wanted; attempt++) {
    const model = choose(ctx, random, POOLS[zone.kind], 'floor', (m) => !RARE.has(pieceOf(m.name)) || !present.has(pieceOf(m.name)));
    if (!model) break;
    const item = place(ctx, zone, model, ...spotsFor(random, rect, model, random() < 0.7 ? 'edge' : 'any'));
    if (!item) continue;
    placed++;
    const piece = pieceOf(model.name);
    present.add(piece);
    if ((piece === 'side_table' || piece === 'cabinet') && item.size[1] < 1.3) {
      const small = choose(ctx, random, ['pothos', 'succulent', 'stack', 'cactus', 'mug'], 'desk', (m) => m.size[0] <= item.size[0] && m.size[2] <= item.size[2]);
      if (small) onTop(ctx, item, small, 0, 0);
    }
  }
}

/** A rug under a group, the largest that fits the rectangle. */
export function rug(ctx: Context, zone: Zone, rect: Rect, random: Random, rot = 0): void {
  const turned = rot % 180 !== 0;
  const fitting = preferReal(['persian_large', 'persian', 'round', 'kilim', 'stripe', 'mat', 'runner']
    .flatMap((p) => variants(ctx, p))
    .filter((m) => (turned ? m.size[2] : m.size[0]) <= rect.w && (turned ? m.size[0] : m.size[2]) <= rect.d))
    .sort((a, b) => b.size[0] * b.size[2] - a.size[0] * a.size[2]);
  if (!fitting.length) return;
  const model = fitting[random() < 0.7 ? 0 : Math.min(1, fitting.length - 1)]!;
  place(ctx, zone, model, rect.x + rect.w / 2, rect.z + rect.d / 2, rot);
}

/**
 * Lays rugs side by side over a large area. They are flat, so they may lie where desks will stand
 * later, and a big room with few desks does not look bare.
 */
export function carpet(ctx: Context, zone: Zone, area: Rect, random: Random): void {
  const columns = Math.max(1, Math.round(area.w / 5.5));
  const lines = Math.max(1, Math.round(area.d / 4.5));
  for (let c = 0; c < columns; c++) {
    for (let l = 0; l < lines; l++) {
      const cell = { x: area.x + (c * area.w) / columns + 0.15, z: area.z + (l * area.d) / lines + 0.15, w: area.w / columns - 0.3, d: area.d / lines - 0.3 };
      rug(ctx, zone, cell, random, cell.w < cell.d ? 90 : 0);
    }
  }
}

const WALL_POOL = ['frame', 'frame', 'frame', 'frame', 'clock', 'wall_shelf', 'wall_shelf', 'wall_light', 'wall_light', 'pinboard', 'whiteboard', 'ivy', 'neon_sign'];

/** Mounts a wall item: its back on the wall, its underside at `y`. */
export function mount(ctx: Context, zone: Zone, model: CatalogItem, side: 'n' | 'w', at: number, y: number): Item {
  const depth = model.size[2] / 2;
  return side === 'n'
    ? add(ctx, zone, model, at, depth, 0, { y, wall: 'n' })
    : add(ctx, zone, model, depth, at, 90, { y, wall: 'w' });
}

/**
 * Hangs things on the back walls and dresses the window sills. Each 1.5 m stretch is decided on its
 * own, so calling this again after a wall grew only fills the new stretches.
 */
export function decorateWalls(ctx: Context): void {
  const { floor, office } = ctx;
  const walls = wallsOf(floor).filter((w) => w.kind === 'full');
  const taken = floor.items.filter((i) => i.wall && !i.parent).map(itemSpan);
  const blocked: Span[] = blindSpans(floor).filter((b) => floor.entrance?.side === b.side && Math.abs((b.from + b.to) / 2 - floor.entrance.at) < 0.1);
  blocked.push(...wallSpans(floor.stairs));
  const standing = floor.items.filter(isSolid).flatMap((item) => {
    const [ex, ez] = extent(boxOfItem(item));
    return wallSpans({ x: item.x - ex, z: item.z - ez, w: ex * 2, d: ez * 2 }).map((span) => ({ span, height: item.size[1] }));
  });
  /** Whether furniture against the wall reaches above height `y` here. */
  const behind = (span: Span, y: number): boolean => standing.some((s) => s.height > y && spansCross(s.span, span));

  for (const wall of walls) {
    const side = wall.side as 'n' | 'w';
    const [from, to] = side === 'n' ? [wall.x1, wall.x2] : [wall.z1, wall.z2];
    for (let slot = Math.ceil(from / 1.5); (slot + 1) * 1.5 <= to; slot++) {
      const start = slot * 1.5;
      const middle = start + 0.75;
      const span: Span = { side, from: start, to: start + 1.5 };
      const [x, z] = side === 'n' ? [middle, 0.1] : [0.1, middle];
      const zone = floor.zones.find((r) => pointInRect(r.rect, x, z))!;
      const random = rng(office.seed, `wall:${floor.level}:${side}:${slot}`);
      const [window] = windowPattern(floor, span);
      if (window) {
        // Sills are dressed once, by the stretch in which the window starts, when it fits the wall.
        if (window.from < start || window.to > to || taken.some((t) => spansCross(t, window)) || behind(window, C.WINDOW.sill)) continue;
        for (const shift of [-0.5, 0, 0.5]) {
          if (random() < 0.25) continue;
          const sill = choose(ctx, random, ['succulent', 'pothos', 'cactus', 'stack', 'vase', 'mug'], 'window_sill', (m) => m.size[0] <= 0.45 && m.size[2] <= 0.3);
          if (!sill) continue;
          const at = (window.from + window.to) / 2 + shift;
          const room = floor.zones.find((r) => pointInRect(r.rect, side === 'n' ? at : 0.1, side === 'n' ? 0.1 : at))!;
          mount(ctx, room, sill, side, at, C.WINDOW.sill);
        }
        continue;
      }
      if (taken.some((t) => spansCross(t, span)) || blocked.some((b) => spansCross(b, span))) continue;
      const neon = floor.items.some((i) => pieceOf(i.name) === 'neon_sign');
      const model = choose(ctx, random, WALL_POOL, 'wall', (m) => !neon || pieceOf(m.name) !== 'neon_sign');
      if (!model) continue;
      const piece = pieceOf(model.name);
      const y = piece === 'wall_shelf' ? 1.5 : piece === 'ivy' ? 2.2 : piece === 'clock' ? 2.1 : 1.45;
      const half = model.size[0] / 2;
      const [low, high] = side === 'n' ? [zone.rect.x, zone.rect.x + zone.rect.w] : [zone.rect.z, zone.rect.z + zone.rect.d];
      // Nothing hangs across a partition.
      if (model.size[0] > 1.5 || middle - half < low || middle + half > high || behind(span, y)) continue;
      const item = mount(ctx, zone, model, side, middle, y);
      if (piece === 'wall_shelf') {
        for (const shift of [-0.3, 0.1]) {
          const small = choose(ctx, random, ['succulent', 'pothos', 'row', 'vase', 'stack', 'mug', 'headphones'], 'shelf',
            (m) => m.size[0] <= 0.35 && m.size[2] <= item.size[2] + 0.04);
          if (small) onTop(ctx, item, small, shift, 0);
        }
      }
      const light = piece !== 'wall_light' && random() < 0.35 ? choose(ctx, random, ['wall_light'], 'wall') : null;
      if (light) mount(ctx, zone, light, side, middle, 2.8);
    }
  }
}

/**
 * Last line of defence: placement checks look near the new piece only, so the whole floor is verified
 * once, and loose pieces added since item number `since` are taken back if they seal something off.
 * Nothing older ever moves.
 */
export function unseal(floor: Floor, since: number): void {
  const blocked = (): number => Object.values(navOf(floor).targets).filter((t) => !t.approach).length;
  let count = blocked();
  if (!count) return;
  const loose = floor.items.filter((i) => Number(i.id.slice(1)) >= since && isSolid(i) && !i.parent
    && i.name.startsWith('decor/') && i.rack === undefined && !seatsOf(i).length);
  for (const item of loose.reverse()) {
    if (!count) return;
    const items = floor.items;
    floor.items = items.filter((i) => i !== item && i.parent !== item.id);
    const left = blocked();
    if (left < count) count = left;
    else floor.items = items;
  }
}

