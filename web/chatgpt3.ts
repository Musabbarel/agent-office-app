// Browser-only state and walks for the office visitor.
import { CELL } from '../src/office/config.ts';
import { pointInRect } from '../src/office/geometry.ts';
import type { Office } from '../src/office/schema.ts';
import { floorsOf, lineOf, pointAt, route, type Line, type Point } from './choreography-floor.ts';

export const VISITOR_BREAK = 15 * 60_000;
export type SurprisePreview = 'golden' | 'beggar' | 'cleaner';
export const surprisePreview = (search: string): SurprisePreview | null => {
  const value = new URLSearchParams(search).get('surprise');
  return value === 'golden' || value === 'beggar' || value === 'cleaner' ? value : null;
};

interface VisitState { hired: boolean; goneUntil: number; corner: number }
const initial = (): VisitState => ({ hired: false, goneUntil: 0, corner: 0 });
export const visitKey = (project: string): string => `agent-office.visitor.${project}`;

type VisitStorage = Pick<Storage, 'getItem' | 'setItem'>;
export function readVisit(storage: VisitStorage | undefined, project: string): VisitState {
  try {
    const value = JSON.parse(storage?.getItem(visitKey(project)) ?? 'null') as Partial<VisitState> | null;
    if (value) return {
      hired: value.hired === true,
      goneUntil: Number.isFinite(value.goneUntil) ? Math.max(0, value.goneUntil!) : 0,
      corner: value.corner === 1 ? 1 : 0,
    };
  } catch { /* A private window or an old value. */ }
  return initial();
}

type Surface = 'roof' | 'pavement' | 'quay' | 'lobby';

export interface VisitorPlan {
  surface: Surface;
  corners: [Point, Point];
  pathsIn: [Point[], Point[]];
  inside: Point;
  rotation: number;
  sweep: Point[];
  height: (point: Point) => number;
}

const distance = (a: Point, b: Point): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function visitorPlan(office: Office, level = 0): VisitorPlan | null {
  const floor = office.floors[level];
  if (!floor) return null;
  const info = floorsOf(office)[level]!;
  const { nav: { grid }, reached } = info;
  const maxX = Math.max(...floor.zones.map(({ rect }) => rect.x + rect.w));
  const maxZ = Math.max(...floor.zones.map(({ rect }) => rect.z + rect.d));
  const points: Point[] = [];
  for (let i = 0; i < reached.length; i++) {
    if (reached[i]) points.push([grid.x0 + ((i % grid.cols) + 0.5) * CELL, grid.z0 + (Math.floor(i / grid.cols) + 0.5) * CELL]);
  }
  const insideRoom = ([x, z]: Point): boolean => floor.zones.some(({ rect }) => pointInRect(rect, x, z));
  const frontScore = ([x, z]: Point): number => x / maxX + z / maxZ;
  const open = points.filter(([x, z]) => floor.zones.some(({ kind, rect }) =>
    ['hall', 'corridor', 'lounge', 'library', 'court'].includes(kind) &&
    pointInRect({ x: rect.x + 0.4, z: rect.z + 0.4, w: rect.w - 0.8, d: rect.d - 0.8 }, x, z)));
  if (open.length < 2) return null;

  interface Spot { point: Point; inside: Point; axis: 0 | 1; edge: number; surface: Exclude<Surface, 'lobby'> }
  // The garden pavement and quay are level at -0.10 and centred on the building. Reserve room for
  // the visitor and cup within the flat part of each model (the quay ends before the water starts).
  const limits = office.theme.surroundings === 'garden' ? [11.65, 11.15] : [13.05, 11.65];
  const scenery = office.theme.surroundings === 'garden' ? 'pavement'
    : office.theme.surroundings === 'waterside' ? 'quay' : null;
  const spots: Spot[] = [];
  for (const axis of [0, 1] as const) {
    const across = axis === 0 ? 1 : 0;
    for (const inside of points) {
      // Facing +X or +Z, find the edge of the last room along this line.
      const along = inside[across];
      const edge = Math.max(...floor.zones.flatMap(({ rect }) => {
        const start = axis === 0 ? rect.z : rect.x;
        const end = start + (axis === 0 ? rect.d : rect.w);
        return along > start + 0.31 && along < end - 0.31 ? [axis === 0 ? rect.x + rect.w : rect.z + rect.d] : [];
      }));
      if (edge - inside[axis] >= 2 * CELL || edge - inside[axis] < 0) continue;
      const point: Point = [...inside];
      point[axis] = edge + 0.72;
      const roof = point[0] <= maxX - 0.56 && point[1] <= maxZ - 0.56;
      const paved = scenery && Math.abs(point[0] - maxX / 2) <= limits[0]! - 0.55 &&
        Math.abs(point[1] - maxZ / 2) <= limits[1]! - 0.55;
      if (paved && !roof) spots.push({ point, inside, axis, edge, surface: scenery });
      else if (roof) {
        point[axis] = (axis === 0 ? maxX : maxZ) - 0.62;
        spots.push({ point, inside, axis, edge, surface: 'roof' });
      }
    }
  }
  const score = (spot: Spot): number => frontScore(spot.point) + Number(spot.surface !== 'roof') * 4;
  spots.sort((a, b) => score(b) - score(a));
  const sweepFrom = (start: Point): Point[] => {
    const broad = open.filter(([x, z]) => floor.zones.some(({ kind, rect }) =>
      ['lounge', 'library', 'court'].includes(kind) &&
      pointInRect({ x: rect.x + 0.8, z: rect.z + 0.8, w: rect.w - 1.6, d: rect.d - 1.6 }, x, z)));
    const sweep: Point[] = [];
    const broadSet = new Set(broad);
    const patches = open.map((point) => ({ point, score: distance(point, start) + (broadSet.has(point) ? 0 : maxX + maxZ) }));
    for (const { point } of patches.sort((a, b) => a.score - b.score)) {
      if (sweep.every((other) => distance(other, point) > 2.4)) sweep.push(point);
    }
    return sweep;
  };
  for (const first of spots) {
    const second = spots.find((other) => {
      if (other.axis !== first.axis || other.edge !== first.edge || other.surface !== first.surface ||
          distance(first.point, other.point) < 1.2 || distance(first.point, other.point) > 4.25) return false;
      // The route between corners must also stay on the same stretch of roof, pavement or quay.
      const [x, z] = first.point;
      for (let t = 0; t <= 1; t += 0.05) {
        const point: Point = [x + (other.point[0] - x) * t, z + (other.point[1] - z) * t];
        if (insideRoom(point)) return false;
      }
      return true;
    });
    if (!second) continue;
    const height = (point: Point): number => {
      if (insideRoom(point)) return 0;
      return first.surface === 'roof' ? -0.11 : -0.10 - level * 3.7;
    };
    const outside = (points: Point[]): boolean => points.every((from, i) => {
      const to = points[i + 1] ?? from;
      return Array.from({ length: 41 }, (_, k) => k / 40)
        .every((t) => !insideRoom([from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]));
    });
    if (first.surface !== 'roof') {
      // The far corners of the ground around the office, away from its walls; in by the same place as before.
      const [dx, dz] = [limits[0]! - 0.6, limits[1]! - 0.6];
      const front: Point = [maxX / 2 + dx, maxZ / 2 + dz];
      const side: Point = [maxX / 2 + dx, maxZ / 2 - dz];
      if (outside([side, front, first.point])) {
        return {
          surface: first.surface, corners: [front, side], inside: first.inside,
          pathsIn: [[front, first.point, first.inside], [side, front, first.point, first.inside]],
          rotation: 0.68, sweep: sweepFrom(first.inside), height,
        };
      }
    }
    return {
      surface: first.surface, corners: [first.point, second.point], inside: first.inside,
      pathsIn: [[first.point, first.inside], [second.point, first.point, first.inside]],
      rotation: first.axis === 0 ? 0.95 : 0.42, sweep: sweepFrom(first.inside), height,
    };
  }

  // A plan without accessible exterior ground uses two free spots in the front of its lobby.
  open.sort((a, b) => frontScore(b) - frontScore(a));
  const first = open[0]!;
  const second = open.find((point) => distance(first, point) > 1.5) ?? open[open.length - 1]!;
  const inside = open.find((point) => distance(first, point) > 0.9 && distance(second, point) > 0.9) ?? first;
  const a = route(info, first, inside);
  const b = route(info, second, inside);
  if (!a || !b) return null;
  return {
    surface: 'lobby', corners: [first, second], inside, pathsIn: [a, b],
    rotation: 0.68, sweep: sweepFrom(inside), height: () => 0,
  };
}

type Clip = 'sit_idle' | 'stand_up' | 'walk';
export interface VisitorPose {
  point: Point;
  y: number;
  rotation: number;
  clip: Clip;
  cleaner: boolean;
  cup: boolean;
  coins: number | null;
  dust: number | null;
  message?: string;
}
interface Walk {
  line: Line;
  start: number;
  speed: number;
  end: 'gone' | 'beggar' | 'cleaner' | 'sweep';
  gear: boolean;
  distance: number;
}
type Pose = Pick<VisitorPose, 'point' | 'rotation' | 'clip' | 'cleaner'>;
const THANKS = ['Thank you! Such a large context!', 'My context window thanks you!', 'A little context goes a long way.'];

export class Visitor {
  private office: Office;
  private state: VisitState;
  private storage: VisitStorage | undefined;
  private project: string;
  plan: VisitorPlan | null;
  private upper: VisitorPlan | null | undefined;
  private walk: Walk | null = null;
  private thank: { start: number; text: string } | null = null;
  private due = 0;
  private sweepIndex = 0;
  private lastStep = 0;
  private pose: Pose | null = null;

  constructor(project: string, office: Office, storage: VisitStorage | undefined, preview: SurprisePreview | null) {
    this.project = project;
    this.office = office;
    this.storage = preview ? undefined : storage;
    this.state = readVisit(this.storage, project);
    if (preview === 'cleaner') this.state.hired = true;
    this.plan = visitorPlan(office);
    if (this.state.hired && this.plan && this.plan.sweep.length > 1) this.sweepIndex = 1;
  }

  setOffice(office: Office): void {
    if (office.floors[0] === this.office.floors[0] && office.floors[1] === this.office.floors[1]) return;
    this.office = office;
    this.plan = visitorPlan(office);
    this.upper = undefined;
    this.walk = this.pose = null;
    this.thank = null;
    this.sweepIndex = 0;
    this.due = 0;
  }

  view(pose: VisitorPose | null, floor: number): VisitorPose | null {
    if (floor === 0 || !pose?.cup) return floor === 0 ? pose : null;
    if (this.upper === undefined) this.upper = visitorPlan(this.office, floor);
    if (!this.upper) return null;
    const point = this.upper.corners[this.plan?.corners[1] === pose.point ? 1 : 0];
    return { ...pose, point, y: this.upper.height(point), rotation: this.upper.rotation };
  }

  private save(): void {
    try { this.storage?.setItem(visitKey(this.project), JSON.stringify(this.state)); } catch { /* Session only. */ }
  }

  private begin(points: Point[], start: number, speed: number, end: Walk['end'], gear: boolean): void {
    this.walk = { line: lineOf(points), start, speed, end, gear, distance: 0 };
    this.lastStep = start;
  }

  act(action: 'donate' | 'hire' | 'release', now: number, wall: number, reduced: boolean): void {
    const { plan, pose } = this;
    if (!plan || !pose || this.thank || (this.walk && this.walk.end !== 'sweep')) return;
    const { corners, pathsIn, inside } = plan;
    const current = this.state.corner === 1 ? 1 : 0;
    const corner = corners[current];
    if (action === 'donate' && !this.state.hired) {
      const exit = corners[1 - this.state.corner]!;
      this.state.corner = 1 - this.state.corner;
      const path = plan.surface === 'lobby' ? route(floorsOf(this.office)[0]!, corner, exit) ?? [corner, exit] : [corner, exit];
      const leave = reduced ? 0 : 3.1 + lineOf(path).length / 0.8;
      this.state.goneUntil = wall + VISITOR_BREAK + Math.round(leave * 1000);
      this.thank = { start: now, text: THANKS[Math.floor(wall / 1000) % THANKS.length]! };
      if (!reduced) this.begin(path, now + 3.1, 0.8, 'gone', false);
    } else if (action === 'hire' && !this.state.hired) {
      this.state.hired = true;
      this.state.goneUntil = 0;
      if (!reduced) this.begin(pathsIn[current], now + 0.75, 0.8, 'cleaner', false);
      else this.pose = this.walk = null;
    } else if (action === 'release' && this.state.hired) {
      this.state.hired = false;
      const path = route(floorsOf(this.office)[0]!, pose.point, inside);
      if (!reduced && path) this.begin([...path, ...pathsIn[current].slice(0, -1).reverse()], now, 0.8, 'beggar', true);
      else this.pose = this.walk = null;
    }
    this.save();
  }

  step(now: number, wall: number, reduced: boolean, people: readonly { x: number; z: number }[]):
    { pose: VisitorPose | null; next: number | null; locked: boolean } {
    const plan = this.plan;
    if (!plan) return { pose: null, next: null, locked: true };
    if (reduced && this.walk) this.pose = this.walk = null;
    if (!this.walk && this.state.goneUntil > wall) {
      // Keep the thank-you visible briefly in reduced motion, with no movement or coins.
      if (!this.thank || !this.pose || now - this.thank.start >= 2.4) {
        this.thank = null;
        this.pose = null;
        return { pose: null, next: now + (this.state.goneUntil - wall) / 1000, locked: true };
      }
      return { pose: { ...this.pose, y: plan.height(this.pose.point), cup: true, coins: null, dust: null, message: this.thank.text }, next: this.thank.start + 2.4, locked: true };
    }
    const corner = plan.corners[this.state.corner]!;
    this.pose ??= { point: this.state.hired ? plan.sweep[0]! : corner,
      rotation: plan.rotation, clip: 'sit_idle', cleaner: this.state.hired };
    const finish = (next: number | null, dust: number | null = null, coins: number | null = null): ReturnType<Visitor['step']> => ({
      pose: { ...this.pose!, y: plan.height(this.pose!.point), cup: !this.pose!.cleaner && (!this.walk || now < this.walk.start), coins, dust, message: this.thank?.text },
      next, locked: (!!this.walk && this.walk.end !== 'sweep') || !!this.thank,
    });
    if (this.walk) {
      const walk = this.walk;
      if (now < walk.start) {
        const age = this.thank ? now - this.thank.start : 2.8;
        this.pose.clip = age > 2.35 ? 'stand_up' : 'sit_idle';
        return finish(age < 0.95 ? now : age < 2.35 ? walk.start - 0.75 : now, null, age < 0.95 ? age / 0.95 : null);
      }
      this.thank = null;
      const distance = Math.min(walk.line.length, walk.distance + Math.max(0, now - Math.max(walk.start, this.lastStep)) * walk.speed);
      const [x, z] = pointAt(walk.line, distance);
      this.lastStep = now;
      const from = pointAt(walk.line, walk.distance);
      const near = people.some((p) => Math.hypot(x - p.x, z - p.z) < 0.78 &&
        Math.hypot(x - p.x, z - p.z) <= Math.hypot(from[0] - p.x, from[1] - p.z));
      if (walk.end !== 'gone' && near) {
        // Let a passing agent go first. If it sits down in our sweep path, try a different patch.
        if (walk.end === 'sweep') {
          this.walk = null;
          this.due = now + 2;
        }
        this.pose.clip = 'sit_idle';
        return finish(now + 0.35);
      }
      walk.distance = distance;
      if (distance < walk.line.length) {
        const [tx, tz] = pointAt(walk.line, distance + 0.04);
        this.pose = { point: [x, z], rotation: Math.atan2(tx - x, tz - z), clip: 'walk', cleaner: walk.gear };
        return finish(now, walk.gear && walk.end === 'sweep' ? (distance % 0.65) / 0.65 : null);
      }
      this.walk = null;
      if (walk.end === 'gone') {
        this.pose = null;
        this.state.goneUntil = wall + VISITOR_BREAK;
        this.save();
        return { pose: null, next: now + VISITOR_BREAK / 1000, locked: true };
      }
      const cleaner = walk.end !== 'beggar';
      this.pose = { point: [x, z], rotation: plan.rotation, clip: 'sit_idle', cleaner };
      this.due = now + (walk.end === 'sweep' ? 5 : 1.5);
    }
    if (!this.state.hired || reduced) return finish(null);
    if (now < this.due) return finish(this.due);
    const target = plan.sweep[this.sweepIndex++ % plan.sweep.length]!;
    const path = route(floorsOf(this.office)[0]!, this.pose.point, target);
    this.due = now + 5;
    if (path && Math.hypot(target[0] - this.pose.point[0], target[1] - this.pose.point[1]) > 0.4) {
      this.begin(path, now, 0.42, 'sweep', true);
      return finish(now);
    }
    return finish(this.due);
  }
}
