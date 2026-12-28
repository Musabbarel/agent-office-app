// The office cats and the pixel mascots: where they are and what they do. Pure; seed and time come in.
import { pieceOf } from '../src/office/catalog.ts';
import { CELL } from '../src/office/config.ts';
import { rng, type Random } from '../src/office/decor.ts';
import { boxOfItem, boxOfRect, doorBox, isSolid, landingBox, seatsOf, surfaceOf, wallsOf, type Box } from '../src/office/geometry.ts';
import { flood, paint, type Grid, type Point } from '../src/office/nav.ts';
import type { Floor, Item, Office } from '../src/office/schema.ts';
import { floorsOf, lineOf, pointAt, route, type FloorInfo, type Line } from './choreography-floor.ts';
import { deskSpot } from './office-scene.ts';

// The owner's numbers (docs/extras.md 3 and 4) ---------------------------------

/** By agents present in the office (at home does not count). */
export const catsFor = (agents: number): number => (agents <= 3 ? 2 : Math.min(5, 2 + Math.ceil((agents - 3) / 3)));
export const mascotsFor = (agents: number): number => (agents >= 11 ? 2 : 1);

export const COATS = ['#d9822b', '#3a3333', '#8a8f96', '#e8d3ae', '#7a4f33'] as const;
export const CAT_SPEED = 0.36;
export const MASCOT_SPEED = 0.9;
export const SOMERSAULT_SECONDS = 0.8;
export const PURR_SECONDS = 3;
export const JUMP_SECONDS = 0.7;
const STRETCH_SECONDS = 3;
const LOOK_SECONDS = 1.6;
const SPIN_SECONDS = 0.9;
const HOPS_SECONDS = 1.4;
const LAND_SECONDS = 0.22;
/** Cat rests, seconds. */
const CAT_SLEEP = [90, 240] as const;
const CAT_SIT = [40, 120] as const;
/** Mascot rests, seconds. */
const MASCOT_REST = [2, 6] as const;
const CHASE_SECONDS = 6;
/** Longest single mascot run, metres. */
const MASCOT_REACH = 4;
const RUN_HOP = 0.05;
const HOP_HEIGHT = 0.14;
const HOP_LENGTH = 0.3;
/** Room between two critters at rest. */
const CAT_GAP = 0.45;
const CRITTER_GAP = 0.6;
/** Highest thing a mascot jumps onto, metres. */
const PERCH_HEIGHT = 1.1;
/** Seat of a sofa: its `size` is that of the back. */
const SOFA_SEAT = 0.46;
const PERCHES: ReadonlySet<string> = new Set(['desk', 'desk_lead', 'coffee_table', 'side_table', 'cabinet', 'counter', 'sofa']);
/** Free room a mascot needs around its middle on top of something. */
const PERCH_ROOM = 0.2;
/** A seated agent's head. */
const HEAD_HEIGHT = 1;
const MASCOT_MIDDLE = 0.175;

/** The giant mascot of ten clicks. */
export const GIANT_SECONDS = 30;
export const GIANT_SCALE = 4;
export const GROW_SECONDS = 3;
const GIANT_SPEED = 2;
const CAT_HURRY = 3;
/** Room it keeps from walls, the roomiest first that still leaves a track of this many cells. */
const WALL_ROOM = [1.15, 0.9, 0.7, 0.5, 0.35];
const TRACK_CELLS = 60;

// -----------------------------------------------------------------------------

export type CritterKind = 'cat' | 'mascot';
export type CritterClip =
  | 'idle' | 'walk' | 'sit' | 'look' | 'somersault' | 'hop' | 'spin' | 'jump' | 'land'
  | 'cat_walk' | 'cat_sit' | 'cat_sleep' | 'cat_stretch' | 'purr';

export interface CritterAgent {
  id: string;
  floor: number;
  x: number;
  z: number;
  /** Sitting around with nothing to do. */
  idle: boolean;
  /** On its way somewhere: mascots chase these, cats keep out of the way. */
  moving?: boolean;
}

export interface Critter {
  id: string;
  kind: CritterKind;
  floor: number;
  x: number;
  y: number;
  z: number;
  /** Height of what is under it: 0 on the floor, the top of a piece of furniture on it. */
  ground: number;
  /** Radians around Y; +Z is the front. */
  rotation: number;
  clip: CritterClip;
  /** Mascot walk: metres run. Somersault and landing: 0..1. Everything else: seconds since it began. */
  phase: number;
  moving: boolean;
  /** Times its size; absent is 1. */
  scale?: number;
  /** Cat only: coat colour. */
  coat?: string;
}

/** The top of a piece of furniture a mascot can be on: the free points on it. */
export interface Perch {
  item: string;
  height: number;
  points: Point[];
}

interface Masks {
  info: FloorInfo;
  /** May be walked over. */
  walk: Grid;
  /** May also be stood on: not a doorway, seat or stair. */
  stand: Uint8Array;
  spots: number[];
  walls: [number, number, number, number][];
  solids: { id: string; box: Box }[];
  perches: Perch[];
}

type Vec = [number, number, number];

interface Segment {
  kind: 'rest' | 'walk' | 'jump' | 'act' | 'stairs';
  clip: CritterClip;
  seconds: number;
  /** walk: over the floor or along the top of a perch, at `ground`. */
  line?: Line;
  ground?: number;
  /** jump */
  from?: Vec;
  to?: Vec;
  /** stairs: arrives here. */
  floor?: number;
  at?: Point;
  /** jump: lands on this. */
  onto?: Perch | null;
  turn?: number;
}

interface Body {
  id: string;
  kind: CritterKind;
  floor: number;
  x: number;
  y: number;
  z: number;
  ground: number;
  rot: number;
  seg: Segment;
  start: number;
  plan: Segment[];
  random: Random;
  poke: number | null;
  perch: Perch | null;
  chase: { id: string; until: number } | null;
  coat?: string;
}

const cellOf = (g: Grid, x: number, z: number): number => {
  const c = Math.floor((x - g.x0) / CELL);
  const r = Math.floor((z - g.z0) / CELL);
  return c < 0 || r < 0 || c >= g.cols || r >= g.rows ? -1 : r * g.cols + c;
};
const centreOf = (g: Grid, i: number): Point => [g.x0 + ((i % g.cols) + 0.5) * CELL, g.z0 + (Math.floor(i / g.cols) + 0.5) * CELL];
const between = (random: Random, [from, to]: readonly [number, number]): number => from + random() * (to - from);
const distance = (a: Point, b: Point): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
const oneOf = <T>(random: Random, list: readonly T[]): T => list[Math.floor(random() * list.length)]!;

/** Do the two stretches cross? */
export const crosses = (a: Point, b: Point, [x1, z1, x2, z2]: [number, number, number, number]): boolean => {
  const side = (px: number, pz: number, qx: number, qz: number, x: number, z: number): number => Math.sign((qx - px) * (z - pz) - (qz - pz) * (x - px));
  return side(a[0], a[1], b[0], b[1], x1, z1) !== side(a[0], a[1], b[0], b[1], x2, z2)
    && side(x1, z1, x2, z2, a[0], a[1]) !== side(x1, z1, x2, z2, b[0], b[1]);
};

export const inBox = (box: Box, x: number, z: number, grow = 0): boolean => {
  const a = (box.rot * Math.PI) / 180;
  const dx = x - box.x;
  const dz = z - box.z;
  return Math.abs(dx * Math.cos(a) - dz * Math.sin(a)) < box.w / 2 + grow && Math.abs(dx * Math.sin(a) + dz * Math.cos(a)) < box.d / 2 + grow;
};

/** The free points on top of one piece; null when a mascot cannot be on it. */
function perchOf(floor: Floor, item: Item): Perch | null {
  const piece = pieceOf(item.name);
  const sofa = piece === 'sofa';
  const height = sofa ? SOFA_SEAT : surfaceOf(item);
  if (!PERCHES.has(piece) || item.y !== 0 || height > PERCH_HEIGHT) return null;
  const on = floor.items.filter((i) => i !== item && i.y > 0.2 && Math.abs(i.x - item.x) < 2 && Math.abs(i.z - item.z) < 2).map(boxOfItem);
  // Documents lie here.
  const paper = piece.startsWith('desk') ? deskSpot(floor, item.id) : null;
  const [width, , depth] = item.size;
  const a = (item.rot * Math.PI) / 180;
  const points: Point[] = [];
  const right = width / 2 - (sofa ? 0.35 : 0.14);
  for (let u = -right; u <= right + 1e-6; u += 0.12) {
    for (let v = sofa ? 0 : -depth / 2 + 0.14; v <= depth / 2 - 0.12; v += 0.12) {
      const x = item.x + u * Math.cos(a) + v * Math.sin(a);
      const z = item.z - u * Math.sin(a) + v * Math.cos(a);
      if (on.some((box) => inBox(box, x, z, PERCH_ROOM))) continue;
      if (paper && Math.hypot(paper.x - x, paper.z - z) < PERCH_ROOM + 0.05) continue;
      points.push([x, z]);
    }
  }
  return points.length ? { item: item.id, height, points } : null;
}

function masksOf(office: Office): Masks[] {
  return floorsOf(office).map((info, level) => {
    const floor = office.floors[level]!;
    const walk: Grid = { ...info.nav.grid, free: info.reached.slice() };
    const stand: Grid = { ...walk, free: walk.free.slice() };
    for (const zone of floor.zones) if (zone.door) paint(stand, doorBox(zone.rect, zone.door), 0.25, 0);
    if (floor.entrance) {
      const outer = { x: 0, z: 0, w: walk.cols * CELL, d: walk.rows * CELL };
      paint(stand, doorBox(outer, floor.entrance), 0.25, 0);
    }
    for (const item of floor.items) {
      for (const [x, z] of seatsOf(item)) paint(stand, { x, z, w: 0.6, d: 0.6, rot: 0 }, 0.1, 0);
    }
    paint(stand, boxOfRect(floor.stairs), 0.1, 0);
    paint(stand, landingBox(floor.stairs), 0.1, 0);
    const spots: number[] = [];
    for (let i = 0; i < stand.free.length; i++) if (stand.free[i]) spots.push(i);
    return {
      info,
      walk,
      stand: stand.free,
      spots,
      walls: wallsOf(floor).map((w): [number, number, number, number] => [w.x1, w.z1, w.x2, w.z2]),
      solids: floor.items.filter(isSolid).map((item) => ({ id: item.id, box: boxOfItem(item) })),
      perches: floor.items.flatMap((item) => perchOf(floor, item) ?? []),
    };
  });
}

const toWall = (x: number, z: number, [x1, z1, x2, z2]: [number, number, number, number]): number => {
  const [dx, dz] = [x2 - x1, z2 - z1];
  const u = Math.max(0, Math.min(1, ((x - x1) * dx + (z - z1) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - x1 - dx * u, z - z1 - dz * u);
};

/** The floor a giant may run on: the largest connected stretch far enough from the walls. */
function trackOf({ walk, walls }: Masks): Grid {
  let best: Grid = walk;
  for (const room of WALL_ROOM) {
    const free = walk.free.map((ok, i) => Number(ok && walls.every((wall) => toWall(...centreOf(walk, i), wall) >= room)));
    let largest: Uint8Array = new Uint8Array(free.length);
    let size = 0;
    const seen = new Uint8Array(free.length);
    for (let i = 0; i < free.length; i++) {
      if (!free[i] || seen[i]) continue;
      const part = flood({ ...walk, free }, i);
      const cells = part.reduce((sum, v, k) => ((seen[k]! |= v), sum + v), 0);
      if (cells > size) [largest, size] = [part, cells];
    }
    if (size) best = { ...walk, free: largest };
    if (size >= TRACK_CELLS) break;
  }
  return best;
}

interface Giant {
  id: string;
  from: number;
  floor: number;
  track: Grid;
  cells: number[];
}

export class Critters {
  private office!: Office;
  private masks: Masks[] = [];
  private bodies: Body[] = [];
  private readonly seed: number;
  private reducedMotion: boolean;
  private readonly facing: number;
  private now = 0;
  private started = false;
  /** At most one planned way per call. */
  private searched = false;
  private big: Giant | null = null;

  constructor(office: Office, options: { seed?: number; reducedMotion?: boolean } = {}) {
    this.seed = options.seed ?? office.seed;
    this.reducedMotion = options.reducedMotion ?? false;
    this.facing = Math.atan2(office.camera.toward[0], office.camera.toward[2]);
    this.setOffice(office);
  }

  /** The office grew or was replaced. */
  setOffice(office: Office): void {
    if (office === this.office) return;
    this.endGiant();
    this.office = office;
    this.masks = masksOf(office);
    for (const b of this.bodies) {
      // What it is on or where it goes may be gone: stop where the floor is free, else move there.
      const masks = this.masks[b.floor] ?? this.masks[(b.floor = 0)]!;
      const i = cellOf(masks.walk, b.x, b.z);
      if (b.ground || i < 0 || !masks.stand[i]) [b.x, b.z] = this.freeSpot(b, b.floor, [b.x, b.z]);
      this.drop(b, this.now);
    }
  }

  /** The free tops of one floor. */
  perches(floor: number): readonly Perch[] {
    return this.masks[floor]?.perches ?? [];
  }

  setReducedMotion(still: boolean): void {
    this.reducedMotion = still;
    if (!still) return;
    this.endGiant();
    for (const b of this.bodies) {
      if (b.ground) [b.x, b.z] = this.freeSpot(b, b.floor, [b.x, b.z]);
      this.drop(b, this.now);
    }
  }

  /** Makes a mascot giant for a while; false if it cannot be. */
  giant(id: string, t: number): boolean {
    const b = this.bodies.find((body) => body.id === id);
    if (this.reducedMotion || this.big || b?.kind !== 'mascot') return false;
    const track = trackOf(this.masks[b.floor]!);
    const cells = [...track.free.keys()].filter((i) => track.free[i]);
    if (!cells.length) return false;
    this.big = { id, from: t, floor: b.floor, track, cells };
    for (const o of this.bodies) {
      if (o !== b && !(o.kind === 'cat' && o.floor === b.floor)) continue;
      if (o.ground) [o.x, o.z] = this.freeSpot(o, o.floor, [o.x, o.z]);
      this.drop(o, t);
    }
    return true;
  }

  get giantId(): string | null {
    return this.big?.id ?? null;
  }

  /** Everybody back to normal at once. */
  endGiant(): void {
    const big = this.big;
    if (!big) return;
    this.big = null;
    for (const b of this.bodies) {
      if (b.id !== big.id && !(b.kind === 'cat' && b.floor === big.floor)) continue;
      const { walk, stand } = this.masks[b.floor]!;
      const i = cellOf(walk, b.x, b.z);
      if (b.ground || i < 0 || !stand[i]) [b.x, b.z] = this.freeSpot(b, b.floor, [b.x, b.z]);
      this.drop(b, this.now);
    }
  }

  /** Races to a far spot of its track; first gets onto it over ordinary floor. */
  private race(b: Body, t: number): void {
    const { track, cells } = this.big!;
    if (this.searched) return this.rest(b, t, 'idle', 0.05);
    this.searched = true;
    const here: Point = [b.x, b.z];
    const i = cellOf(track, ...here);
    const on = i >= 0 && track.free[i];
    let to = centreOf(track, oneOf(b.random, cells));
    for (let tries = 0; tries < 8; tries++) {
      const other = centreOf(track, oneOf(b.random, cells));
      if (on ? distance(other, here) > distance(to, here) : distance(other, here) < distance(to, here)) to = other;
    }
    const info = this.masks[b.floor]!.info;
    const points = route(on ? { ...info, nav: { ...info.nav, grid: track } } : info, here, to);
    if (!points) return this.rest(b, t, 'idle', 0.5);
    const line = lineOf(points);
    this.follow(b, t, [{ kind: 'walk', clip: 'walk', seconds: line.length / GIANT_SPEED, line, ground: 0 }]);
  }

  /** After the giant. */
  private hunt(b: Body, t: number): void {
    const giant = this.bodies.find((o) => o.id === this.big!.id)!;
    if (this.searched) return this.rest(b, t, 'cat_sit', 0.05);
    this.searched = true;
    const spot = this.around(b, b.floor, [giant.x, giant.z], [], 0.2, 1.4);
    const way = spot && this.way(b, b.floor, [b.x, b.z], b.floor, spot, CAT_HURRY);
    if (way) this.follow(b, t, way);
    else this.rest(b, t, 'cat_sit', 0.5);
  }

  /** A child plays with it: a resting cat stays where it is, a mascot hops along. */
  linger(id: string, seconds: number): void {
    const b = this.bodies.find((body) => body.id === id);
    if (!b || this.reducedMotion || this.big?.id === id || b.ground || b.poke !== null) return;
    if (b.kind === 'cat') {
      if (b.seg.kind === 'rest') b.seg.seconds = Math.max(b.seg.seconds, this.now - b.start + seconds);
    } else if (b.seg.kind !== 'jump' && b.seg.kind !== 'stairs') {
      b.chase = null;
      this.follow(b, this.now, [{ kind: 'act', clip: 'hop', seconds }]);
    }
  }

  /** A click. Returns what was poked, for the sound. */
  poke(id: string, t: number): CritterKind | null {
    const b = this.bodies.find((body) => body.id === id);
    if (!b) return null;
    if (!this.reducedMotion && b.poke === null && this.big?.id !== id) {
      this.settle(b, t);
      b.poke = t;
    }
    return b.kind;
  }

  step(t: number, agents: readonly CritterAgent[], present: number = agents.length): { critters: Critter[]; nextMove: number | null } {
    this.now = t;
    this.searched = false;
    if (this.big && t >= this.big.from + GIANT_SECONDS) this.endGiant();
    this.populate(t, agents, present);
    this.started = true;
    let next = Infinity;
    let moving = false;
    const critters = this.bodies.map((b): Critter => {
      const pose = this.advance(b, t, agents);
      moving ||= pose.moving;
      next = Math.min(next, b.start + b.seg.seconds);
      return pose;
    });
    return { critters, nextMove: moving ? t : this.reducedMotion || next === Infinity ? null : Math.max(t, next) };
  }

  // Who there is -----------------------------------------------------------

  /** Numbers only grow. Who joins later comes in through the entrance. */
  private populate(t: number, agents: readonly CritterAgent[], present: number): void {
    for (const [kind, wanted] of [['cat', catsFor(present)], ['mascot', mascotsFor(present)]] as const) {
      for (let n = this.bodies.filter((b) => b.kind === kind).length; n < wanted; n++) this.add(t, kind, n, agents);
    }
  }

  /** The floor with the fewest of this kind; among those, the one with the most agents. */
  private floorFor(kind: CritterKind, agents: readonly CritterAgent[]): number {
    const count = (floor: number): number => this.bodies.filter((b) => b.kind === kind && b.floor === floor).length;
    const crowd = (floor: number): number => agents.filter((a) => a.floor === floor).length;
    return this.masks.map((_, i) => i).sort((a, b) => count(a) - count(b) || crowd(b) - crowd(a) || a - b)[0]!;
  }

  private add(t: number, kind: CritterKind, n: number, agents: readonly CritterAgent[]): void {
    const id = `${kind}:${n}`;
    const random = rng(this.seed, id);
    const floor = this.floorFor(kind, agents);
    const coats = [...COATS];
    const shuffle = rng(this.seed, 'coats');
    for (let i = coats.length - 1; i > 0; i--) {
      const j = Math.floor(shuffle() * (i + 1));
      [coats[i], coats[j]] = [coats[j]!, coats[i]!];
    }
    const b: Body = {
      id, kind, floor, x: 0, y: 0, z: 0, ground: 0, rot: this.facing, random, start: t, plan: [], poke: null, perch: null, chase: null,
      seg: { kind: 'rest', clip: kind === 'cat' ? 'cat_sleep' : 'idle', seconds: 0 },
      ...(kind === 'cat' && { coat: coats[n % coats.length]! }),
    };
    const spot = (kind === 'cat' ? this.besideAgent(b, floor, agents) : null) ?? this.freeSpot(b, floor);
    const door = this.masks[0]!.info.nav.targets.entrance?.approach;
    this.bodies.push(b);
    if (this.started && door && !this.reducedMotion) {
      b.floor = 0;
      [b.x, b.z] = door;
      const way = this.way(b, 0, door, floor, spot);
      if (way) return this.follow(b, t, way);
      b.floor = floor;
    }
    [b.x, b.z] = spot;
    const seconds = kind === 'cat' ? between(random, [30, 150]) : between(random, MASCOT_REST);
    b.seg = { kind: 'rest', clip: kind === 'cat' ? (random() < 0.7 ? 'cat_sleep' : 'cat_sit') : 'idle', seconds };
  }

  // Places -----------------------------------------------------------------

  private taken(b: Body, floor: number, x: number, z: number): boolean {
    const gap = b.kind === 'cat' ? CAT_GAP : CRITTER_GAP;
    return this.bodies.some((other) => {
      if (other === b) return false;
      const end = [...other.plan].reverse().find((s) => s.line)?.line ?? other.seg.line;
      const [ox, oz] = end?.points.at(-1) ?? [other.x, other.z];
      return other.floor === floor && Math.hypot(ox - x, oz - z) < (other.kind === b.kind ? gap : CAT_GAP);
    });
  }

  private freeSpot(b: Body, floor: number, near?: Point): Point {
    const { walk, spots } = this.masks[floor]!;
    let best: Point = near ?? [0, 0];
    let bestDistance = Infinity;
    for (let tries = 0; tries < (near ? 200 : 12) && spots.length; tries++) {
      const at = centreOf(walk, oneOf(b.random, spots));
      if (this.taken(b, floor, ...at)) continue;
      if (!near) return at;
      if (distance(at, near) < bestDistance) [best, bestDistance] = [at, distance(at, near)];
    }
    return best;
  }

  /** Free floor 0.6 to 1.2 m from a point: beside furniture if possible, out of the way of who walks. */
  private around(b: Body, floor: number, [x, z]: Point, agents: readonly CritterAgent[], min = 0.6, max = 1.2): Point | null {
    const { walk, stand } = this.masks[floor]!;
    const found: Point[] = [];
    const tucked: Point[] = [];
    for (let tries = 0; tries < 40 && tucked.length < 4; tries++) {
      const angle = b.random() * Math.PI * 2;
      const reach = between(b.random, [min, max]);
      const i = cellOf(walk, x + Math.sin(angle) * reach, z + Math.cos(angle) * reach);
      if (i < 0 || !stand[i]) continue;
      const at = centreOf(walk, i);
      if (this.taken(b, floor, ...at)) continue;
      if (agents.some((a) => a.floor === floor && Math.hypot(a.x - at[0], a.z - at[1]) < (a.moving ? 0.8 : 0.45))) continue;
      const next = [i - 2, i + 2, i - 2 * walk.cols, i + 2 * walk.cols];
      (next.some((n) => !walk.free[n]) ? tucked : found).push(at);
    }
    return tucked[0] ?? found[0] ?? null;
  }

  /** A place next to one of the agents of the floor that sit or stand somewhere, rather not the one it is at. */
  private besideAgent(b: Body, floor: number, agents: readonly CritterAgent[]): Point | null {
    const still = agents.filter((a) => a.floor === floor && !a.moving);
    const elsewhere = still.filter((a) => Math.hypot(a.x - b.x, a.z - b.z) > 1.4);
    // Short walks: one of the three nearest.
    const list = (elsewhere.length ? elsewhere : still)
      .sort((p, q) => Math.hypot(p.x - b.x, p.z - b.z) - Math.hypot(q.x - b.x, q.z - b.z))
      .slice(0, b.plan.length || this.started ? 3 : undefined);
    if (!list.length) return null;
    // The ones at leisure are the better company.
    const idle = list.filter((a) => a.idle);
    for (let tries = 0; tries < 4; tries++) {
      const friend = oneOf(b.random, idle.length && b.random() < 0.6 ? idle : list);
      const at = this.around(b, floor, [friend.x, friend.z], agents);
      if (at) return at;
    }
    return null;
  }

  /** Walks to `to`, by the stairs if it is on another floor. Null if there is no way. */
  private way(b: Body, floor: number, from: Point, toFloor: number, to: Point, hurry = 1): Segment[] | null {
    const speed = (b.kind === 'cat' ? CAT_SPEED : MASCOT_SPEED) * hurry;
    const walk = (level: number, a: Point, z: Point): Segment | null => {
      const points = route(this.masks[level]!.info, a, z);
      if (!points) return null;
      const line = lineOf(points);
      return { kind: 'walk', clip: b.kind === 'cat' ? 'cat_walk' : 'walk', seconds: line.length / speed, line, ground: 0 };
    };
    if (floor === toFloor) {
      const one = walk(floor, from, to);
      return one && [one];
    }
    const down = this.masks[floor]!.info.nav.targets.stairs?.approach;
    const up = this.masks[toFloor]!.info.nav.targets.stairs?.approach;
    if (!down || !up) return null;
    const first = walk(floor, from, down);
    const second = walk(toFloor, up, to);
    return first && second && [first, { kind: 'stairs', clip: first.clip, seconds: 0, floor: toFloor, at: up }, second];
  }

  // What they do -----------------------------------------------------------

  private follow(b: Body, t: number, plan: Segment[]): void {
    [b.seg, ...b.plan] = plan as [Segment, ...Segment[]];
    b.start = t;
  }

  private rest(b: Body, t: number, clip: CritterClip, seconds: number): void {
    this.follow(b, t, [{ kind: 'rest', clip, seconds }]);
  }

  /** Forgets every plan and holds still on the floor. */
  private drop(b: Body, t: number): void {
    b.y = b.ground = 0;
    b.perch = b.chase = null;
    b.poke = null;
    this.rest(b, t, b.kind === 'cat' ? 'cat_sleep' : 'sit', 0);
  }

  private nextCat(b: Body, t: number, agents: readonly CritterAgent[]): void {
    const { random, seg } = b;
    const settle = (): void => (random() < 0.6 ? this.rest(b, t, 'cat_sleep', between(random, CAT_SLEEP)) : this.rest(b, t, 'cat_sit', between(random, CAT_SIT)));
    if (this.big?.floor === b.floor) return this.hunt(b, t);
    if (seg.kind === 'walk') return settle();
    if (seg.clip === 'cat_sleep') return this.follow(b, t, [{ kind: 'act', clip: 'cat_stretch', seconds: STRETCH_SECONDS }]);
    if (this.searched) return this.rest(b, t, seg.clip, 0.05);
    this.searched = true;
    const floor = this.lonelyFloor(b, agents) ?? b.floor;
    const spot = this.besideAgent(b, floor, agents) ?? (floor === b.floor && random() < 0.5 ? this.around(b, floor, [b.x, b.z], agents, 0.6, 2.5) : null);
    const way = spot && this.way(b, b.floor, [b.x, b.z], floor, spot);
    if (way) this.follow(b, t, way);
    else settle();
  }

  /** A floor with agents and no cat, if this cat can be spared where it is. */
  private lonelyFloor(cat: Body, agents: readonly CritterAgent[]): number | null {
    const cats = (floor: number): number => this.bodies.filter((b) => b.kind === 'cat' && b.floor === floor).length;
    if (cats(cat.floor) < 2 && agents.some((a) => a.floor === cat.floor)) return null;
    const lonely = this.masks.findIndex((_, floor) => floor !== cat.floor && !cats(floor) && agents.some((a) => a.floor === floor));
    return lonely < 0 ? null : lonely;
  }

  private nextMascot(b: Body, t: number, agents: readonly CritterAgent[]): void {
    const { random, seg } = b;
    const act = (clip: CritterClip, seconds: number, turn = 0): void => this.follow(b, t, [{ kind: 'act', clip, seconds, turn }]);
    const pause = (): void => this.rest(b, t, random() < 0.3 ? 'sit' : 'idle', between(random, MASCOT_REST));
    if (this.big?.id === b.id) return this.race(b, t);
    if (b.perch) return this.nextOnTop(b, t, agents);
    if (b.chase) {
      const { id, until } = b.chase;
      const target = agents.find((a) => a.id === id && a.floor === b.floor)
        ?? this.bodies.find((other) => other.id === id && other.floor === b.floor);
      if (!target || t > until) b.chase = null;
      else if (distance([b.x, b.z], [target.x, target.z]) < 1.1) return act('hop', HOPS_SECONDS / 2);
      else if (!this.searched) {
        this.searched = true;
        const spot = this.around(b, b.floor, [target.x, target.z], agents, 0.5, 1);
        const way = spot && this.way(b, b.floor, [b.x, b.z], b.floor, spot);
        if (way) return this.follow(b, t, way);
        b.chase = null;
      } else return this.rest(b, t, 'idle', 0.05);
    }
    // After a run or a jump it catches its breath, or plays at once.
    if (seg.kind === 'walk' && random() < 0.5) return pause();
    const choice = random();
    if (choice < 0.1) return act('somersault', SOMERSAULT_SECONDS);
    if (choice < 0.2) return act('spin', SPIN_SECONDS, random() < 0.5 ? 1 : -1);
    if (choice < 0.3) return act('hop', HOPS_SECONDS);
    if (choice < 0.36) return act('look', LOOK_SECONDS);
    if (this.searched) return this.rest(b, t, 'idle', 0.05);
    this.searched = true;
    if (choice < 0.46) {
      const prey = [...agents.filter((a) => a.floor === b.floor && a.moving), ...this.bodies.filter((o) => o.kind === 'cat' && o.floor === b.floor)];
      if (prey.length) {
        const caught = oneOf(random, prey);
        b.chase = { id: caught.id, until: t + CHASE_SECONDS };
        // The cat just looks.
        const cat = this.bodies.find((o) => o.id === caught.id);
        if (cat && cat.seg.kind === 'rest') {
          cat.rot = Math.atan2(b.x - cat.x, b.z - cat.z);
          this.rest(cat, t, 'cat_sit', CHASE_SECONDS);
        }
        return this.rest(b, t, 'idle', 0.05);
      }
    }
    if (choice < 0.75 && this.climb(b, t, agents)) return;
    if (choice > 0.92 && this.masks.length > 1) {
      const other = (b.floor + 1) % this.masks.length;
      const way = this.way(b, b.floor, [b.x, b.z], other, this.freeSpot(b, other));
      if (way) return this.follow(b, t, way);
    }
    const { walk } = this.masks[b.floor]!;
    const spot = this.around(b, b.floor, [b.x, b.z], agents, 1, MASCOT_REACH);
    const way = spot && cellOf(walk, b.x, b.z) >= 0 ? this.way(b, b.floor, [b.x, b.z], b.floor, spot) : null;
    if (way) this.follow(b, t, way);
    else pause();
  }

  /** Is a mascot with its feet at `height` here in front of an agent's face? */
  private covers(floor: number, x: number, height: number, z: number, agents: readonly CritterAgent[]): boolean {
    const [tx, ty, tz] = this.office.camera.toward;
    const length = Math.hypot(tx, ty, tz);
    return agents.some((a) => {
      if (a.floor !== floor) return false;
      const d: Vec = [x - a.x, height + MASCOT_MIDDLE - HEAD_HEIGHT, z - a.z];
      const along = (d[0] * tx + d[1] * ty + d[2] * tz) / length;
      return along > 0 && Math.hypot(d[0] - (tx / length) * along, d[1] - (ty / length) * along, d[2] - (tz / length) * along) < 0.35;
    });
  }

  private perchPoints(b: Body, perch: Perch, agents: readonly CritterAgent[]): Point[] {
    return perch.points.filter(([x, z]) =>
      !this.covers(b.floor, x, perch.height, z, agents) && !agents.some((a) => a.floor === b.floor && Math.hypot(a.x - x, a.z - z) < 0.45));
  }

  /** May it fly from floor spot `ground` to the top point, or back? Over its own piece only, never a wall or glass. */
  private arcFree(walls: Masks['walls'], solids: Masks['solids'], ground: Point, top: Point): boolean {
    if (walls.some((wall) => crosses(ground, top, wall))) return false;
    for (let u = 0; u <= 1; u += 0.1) {
      const x = ground[0] + (top[0] - ground[0]) * u;
      const z = ground[1] + (top[1] - ground[1]) * u;
      if (solids.some((s) => inBox(s.box, x, z))) return false;
    }
    return true;
  }

  /** A floor spot to jump up from or down to. */
  private footOf(b: Body, perch: Perch, top: Point, agents: readonly CritterAgent[]): Point | null {
    const masks = this.masks[b.floor]!;
    // Only what stands within a jump of the landing place: every try below asks all of them.
    const solids = masks.solids.filter((s) => s.id !== perch.item && Math.hypot(s.box.x - top[0], s.box.z - top[1]) < 1 + Math.hypot(s.box.w, s.box.d) / 2);
    for (let tries = 0; tries < 24; tries++) {
      const angle = b.random() * Math.PI * 2;
      const reach = between(b.random, [0.35, 1]);
      const i = cellOf(masks.walk, top[0] + Math.sin(angle) * reach, top[1] + Math.cos(angle) * reach);
      if (i < 0 || !masks.stand[i]) continue;
      const at = centreOf(masks.walk, i);
      if (!this.taken(b, b.floor, ...at) && !agents.some((a) => a.floor === b.floor && distance([a.x, a.z], at) < 0.45)
        && this.arcFree(masks.walls, solids, at, top)) return at;
    }
    return null;
  }

  private jump(from: Vec, to: Vec, onto: Perch | null): Segment {
    return { kind: 'jump', clip: 'jump', seconds: JUMP_SECONDS, from, to, onto };
  }

  /** Runs to a piece nearby and jumps on. */
  private climb(b: Body, t: number, agents: readonly CritterAgent[]): boolean {
    const near = this.masks[b.floor]!.perches.filter((p) => distance(p.points[0]!, [b.x, b.z]) < MASCOT_REACH);
    for (let tries = 0; tries < 3 && near.length; tries++) {
      const perch = oneOf(b.random, near);
      if (this.bodies.some((o) => o !== b && o.perch === perch)) continue;
      const free = this.perchPoints(b, perch, agents);
      if (!free.length) continue;
      const top = oneOf(b.random, free);
      const foot = this.footOf(b, perch, top, agents);
      const way = foot && this.way(b, b.floor, [b.x, b.z], b.floor, foot);
      if (!foot || !way) continue;
      this.follow(b, t, [...way, this.jump([foot[0], 0, foot[1]], [top[0], perch.height, top[1]], perch)]);
      return true;
    }
    return false;
  }

  /** On a piece of furniture: run a few steps, bounce, look over the edge, then off again. */
  private nextOnTop(b: Body, t: number, agents: readonly CritterAgent[]): void {
    const perch = b.perch!;
    const { random, seg } = b;
    const free = this.perchPoints(b, perch, agents);
    const here: Point = [b.x, b.z];
    const down = (): boolean => {
      const foot = this.footOf(b, perch, here, agents);
      if (!foot) return false;
      this.follow(b, t, [this.jump([b.x, b.ground, b.z], [foot[0], 0, foot[1]], null), { kind: 'act', clip: 'land', seconds: LAND_SECONDS }]);
      return true;
    };
    const stay = free.some((p) => distance(p, here) < 0.01);
    if ((!stay || (seg.kind !== 'jump' && random() < 0.4)) && down()) return;
    const choice = random();
    // A straight run that stays on the free top all the way.
    const goals = free.filter((p) => {
      const d = distance(p, here);
      if (d < 0.2) return false;
      for (let u = 0.1; u < 1; u += 0.1) {
        const at: Point = [here[0] + (p[0] - here[0]) * u, here[1] + (p[1] - here[1]) * u];
        if (!perch.points.some((q) => distance(q, at) < 0.13)) return false;
      }
      return true;
    });
    if (choice < 0.45 && goals.length) {
      const line = lineOf([here, oneOf(random, goals)]);
      return this.follow(b, t, [{ kind: 'walk', clip: 'walk', seconds: line.length / MASCOT_SPEED, line, ground: perch.height }]);
    }
    const [clip, seconds] = choice < 0.65 ? ['hop', HOPS_SECONDS] as const : choice < 0.85 ? ['look', LOOK_SECONDS] as const : ['idle', between(random, [1, 3])] as const;
    this.follow(b, t, [{ kind: clip === 'idle' ? 'rest' : 'act', clip, seconds }]);
  }

  // Time -------------------------------------------------------------------

  /** Brings position and heading up to time t within the current segment. */
  private settle(b: Body, t: number): number {
    const { seg } = b;
    const u = seg.seconds > 0 ? Math.min(1, Math.max(0, (t - b.start) / seg.seconds)) : 1;
    const head = (x: number, z: number): void => {
      if (Math.hypot(x, z) < 1e-4) return;
      const wanted = Math.atan2(x, z);
      b.rot += Math.atan2(Math.sin(wanted - b.rot), Math.cos(wanted - b.rot)) * Math.min(1, (t - b.start) * 4 + 0.25);
    };
    if (seg.line) {
      const d = u * seg.line.length;
      const at = pointAt(seg.line, d);
      const ahead = pointAt(seg.line, Math.min(seg.line.length, d + 0.12));
      head(ahead[0] - at[0], ahead[1] - at[1]);
      [b.x, b.z] = at;
      b.ground = b.y = seg.ground!;
      // A little hop in every step of a mascot.
      if (b.kind === 'mascot') b.y += u < 1 ? Math.abs(Math.sin((d / HOP_LENGTH) * Math.PI)) * RUN_HOP : 0;
      return d;
    }
    if (seg.kind === 'jump') {
      const [from, to] = [seg.from!, seg.to!];
      head(to[0] - from[0], to[2] - from[2]);
      b.x = from[0] + (to[0] - from[0]) * u;
      b.z = from[2] + (to[2] - from[2]) * u;
      const top = Math.max(from[1], to[1]);
      b.y = from[1] + (to[1] - from[1]) * u + 4 * (0.25 + top * 0.4) * u * (1 - u);
      b.ground = u < 0.5 ? from[1] : to[1];
    } else {
      b.y = b.ground;
      if (seg.clip === 'hop') b.y += Math.abs(Math.sin(u * Math.PI * 3)) * HOP_HEIGHT;
    }
    return 0;
  }

  /** The end of a segment: what comes of it, then the next one. */
  private finish(b: Body, t: number, agents: readonly CritterAgent[]): void {
    const { seg } = b;
    this.settle(b, b.start + seg.seconds);
    if (seg.kind === 'jump') b.perch = seg.onto ?? null;
    if (seg.kind === 'stairs') {
      b.floor = seg.floor!;
      [b.x, b.z] = seg.at!;
    }
    const next = b.plan.shift();
    if (next) {
      b.seg = next;
      b.start = t;
      // Somebody took the landing place meanwhile: stay down.
      if (next.kind === 'jump' && next.onto && this.bodies.some((o) => o !== b && o.perch === next.onto)) this.rest(b, t, 'idle', 1);
    } else if (b.kind === 'cat') this.nextCat(b, t, agents);
    else this.nextMascot(b, t, agents);
  }

  private advance(b: Body, t: number, agents: readonly CritterAgent[]): Critter {
    if (b.poke !== null) {
      const length = b.kind === 'cat' ? PURR_SECONDS : SOMERSAULT_SECONDS;
      const since = t - b.poke;
      if (since < length) return this.pose(b, b.kind === 'cat' ? 'purr' : 'somersault', b.kind === 'cat' ? since : since / length, true);
      // Go back to what it did, as if no time had passed.
      b.start += length;
      b.poke = null;
    }
    if (!this.reducedMotion) {
      // Somebody came: get out of the way, or off their desk.
      if (b.kind === 'mascot' && b.seg.kind === 'rest' && !b.plan.length && b.start + b.seg.seconds - t > 1
        && agents.some((a) => a.floor === b.floor && Math.hypot(a.x - b.x, a.z - b.z) < 0.35)) b.seg.seconds = t - b.start;
      // A cat goes where it is missed without sleeping out its nap first.
      if (b.kind === 'cat' && b.seg.kind === 'rest' && b.seg.clip === 'cat_sit' && b.start + b.seg.seconds - t > 30
        && this.lonelyFloor(b, agents) !== null) b.seg.seconds = t - b.start;
      if (t >= b.start + b.seg.seconds) this.finish(b, t, agents);
    }
    const { seg } = b;
    const since = t - b.start;
    if (this.reducedMotion || seg.kind === 'rest') return this.pose(b, seg.clip, 0, false);
    const d = this.settle(b, t);
    const u = seg.seconds > 0 ? Math.min(1, since / seg.seconds) : 1;
    const phase = seg.clip === 'walk' ? d : seg.clip === 'somersault' || seg.clip === 'land' || seg.clip === 'jump' ? u : since;
    const pose = this.pose(b, seg.clip, phase, true);
    if (seg.clip === 'look') pose.rotation += Math.sin(u * Math.PI * 2) * 0.7;
    if (seg.clip === 'spin') pose.rotation += u * Math.PI * 2 * seg.turn!;
    return pose;
  }

  private pose(b: Body, clip: CritterClip, phase: number, moving: boolean): Critter {
    const out: Critter = { id: b.id, kind: b.kind, floor: b.floor, x: b.x, y: b.y, z: b.z, ground: b.ground, rotation: b.rot, clip, phase, moving };
    if (b.coat) out.coat = b.coat;
    if (this.big?.id === b.id) {
      const u = Math.max(0, Math.min(1, Math.min(this.now - this.big.from, this.big.from + GIANT_SECONDS - this.now) / GROW_SECONDS));
      out.scale = 1 + (GIANT_SCALE - 1) * u * u * (3 - 2 * u);
    }
    return out;
  }
}

