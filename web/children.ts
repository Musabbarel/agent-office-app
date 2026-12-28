// The children who visit: when they come, whose they are and what they do. Pure; time and chance come in.
// They only look: nothing here touches agents, counts, states or notifications.
import { groupOf, pieceOf } from '../src/office/catalog.ts';
import { seatsOf, wallsOf } from '../src/office/geometry.ts';
import type { Item, Office } from '../src/office/schema.ts';
import type { Provider } from '../src/shared/schema.ts';
import { type FloorInfo, floorsOf, type Line, lineOf, type Point, pointAt, route, standable } from './choreography-floor.ts';
import { LINES, TALKS } from './children-lines.ts';
import { crosses, type Critter } from './critters.ts';

/** Every so often one roll of the dice; missed rolls are not made up for. */
export const ROLL_EVERY = 10 * 60;
export const ODDS = 1 / 3;
export const STAY = 15 * 60;
export const MOST = 2;
export const ACTIVITY = [20, 90] as const;
const WALK = 0.8;
const RUN = 1.2;
const CATCH_UP = 1.5;
/** The walk clip covers this much at rate 1, at half size. */
const CLIP_SPEED = 0.265;
/** Height of a seat over a sitting child's feet. */
const CHILD_SEAT = 0.23;
const SOFA_SEAT = 0.46;
/** How deep it goes when it crouches or sits on the floor. */
const CROUCH = -0.12;
const WAVE = 2;
const SAY = 4;
const REPLY_AFTER = 1.8;

export interface Parent {
  id: string;
  provider: Provider;
  floor: number;
  x: number;
  z: number;
  rotation: number;
  moving: boolean;
  onFire: boolean;
  waiting: boolean;
}

export interface KidsInput {
  office: Office;
  /** Agents in the office; one who is going home is not among them. */
  parents: readonly Parent[];
  critters: readonly Critter[];
  /** The giant mascot, if there is one. */
  giant: string | null;
  /** Reduced motion: they are put where they go, and only stand and sit. */
  reduced: boolean;
  /** Asks a resting cat to stay, or a mascot to hop along. */
  linger: (id: string, seconds: number) => void;
}

export interface ChildPose {
  id: string;
  parent: string;
  provider: Provider;
  floor: number;
  x: number;
  y: number;
  z: number;
  rotation: number;
  clip: string;
  rate: number;
  phase: number;
  moving: boolean;
}

export interface Kids {
  children: ChildPose[];
  /** Bubbles: who speaks (a child's id or an agent's) and what. */
  says: { who: string; floor: number; text: string }[];
  /** Above a cat that is being petted. */
  hearts: { floor: number; x: number; z: number }[];
  /** `t` while somebody moves, else the next change, null without a child. */
  nextMove: number | null;
}

export type Kind =
  | 'in' | 'parent' | 'screen' | 'visit' | 'chase' | 'pet' | 'mascot' | 'hop' | 'flee' | 'cheer'
  | 'rack' | 'trophies' | 'board' | 'sofa' | 'rug' | 'tag' | 'talk' | 'wave' | 'out';

const WEIGHTS: [Kind, number][] = [
  ['parent', 3], ['screen', 2], ['visit', 3], ['chase', 2], ['pet', 2], ['mascot', 1], ['hop', 1],
  ['rack', 1], ['trophies', 1], ['board', 1], ['sofa', 1], ['rug', 1], ['tag', 3], ['talk', 3],
];
const PIECES: Partial<Record<Kind, string>> = { rack: 'server_rack', trophies: 'trophy_shelf', board: 'task_screen' };
const STILL_KINDS: ReadonlySet<Kind> = new Set(['parent', 'screen', 'sofa', 'rug', 'talk']);

interface Seat { x: number; y: number; z: number; rot: number }

interface Child {
  id: string;
  parent: string;
  provider: Provider;
  calls: 'Mom' | 'Dad';
  floor: number;
  x: number;
  z: number;
  rot: number;
  legs: { floor: number; line: Line }[];
  start: number;
  speed: number;
  kind: Kind;
  until: number;
  /** Activities since it was last with its parent. */
  away: number;
  /** Who or what the activity is about. */
  target: string;
  /** Has arrived and settled into the activity. */
  there: boolean;
  /** Next new way of a chase. */
  wake: number;
  sit: Seat | null;
  hops: boolean;
  leaveAt: number;
  said: string | null;
  saidUntil: number;
  talkAt: number;
}

interface Pair {
  kind: 'tag' | 'talk';
  until: number;
  /** Tag: who is it. Talk: the next line. */
  turn: number;
  next: number;
  script: readonly string[];
}

interface Reply { who: string; floor: number; text: string; from: number; until: number }

export class Children {
  private children: Child[] = [];
  private pair: Pair | null = null;
  private replies: Reply[] = [];
  private roll: number;
  /** Arrivals that need no dice (the demo, `?surprise=`). */
  private forced: number[];
  private wantsTag: boolean;
  private readonly random: () => number;
  private readonly dice: () => number;
  private made = 0;
  private office: Office | null = null;
  private floors: FloorInfo[] = [];
  private walls: [number, number, number, number][][] = [];

  constructor(start: number, options: { random?: () => number; dice?: () => number; forced?: readonly number[]; tag?: boolean } = {}) {
    this.random = options.random ?? Math.random;
    this.dice = options.dice ?? this.random;
    this.roll = start + ROLL_EVERY;
    this.forced = (options.forced ?? []).map((after) => start + after);
    this.wantsTag = options.tag ?? false;
  }

  /** Is there a roll to make or somebody to let in? */
  due(t: number): boolean {
    return t >= this.roll || (this.forced.length > 0 && t >= this.forced[0]!);
  }

  /** All gone at once: the setting, the project or the office changed. */
  reset(): void {
    this.children = [];
    this.replies = [];
    this.pair = null;
  }

  private between([from, to]: readonly [number, number]): number {
    return from + this.random() * (to - from);
  }

  private oneOf<T>(list: readonly T[]): T {
    return list[Math.floor(this.random() * list.length)]!;
  }

  step(t: number, input: KidsInput): Kids {
    this.learn(input.office);
    this.arrivals(t, input);
    for (const c of [...this.children]) this.live(c, t, input);
    if (this.pair) this.play(t, input);
    if (this.wantsTag && this.join('tag', t, input)) this.wantsTag = false;
    for (const c of this.children) this.talk(c, t, input);
    this.replies = this.replies.filter((r) => t < r.until);

    const out: Kids = { children: [], says: [], hearts: [], nextMove: null };
    let next = Infinity;
    for (const c of this.children) {
      const pose = this.pose(c, t);
      out.children.push(pose);
      if (c.said) out.says.push({ who: c.id, floor: c.floor, text: c.said });
      if (c.kind === 'pet' && c.there) {
        const cat = input.critters.find((o) => o.id === c.target);
        if (cat) out.hearts.push({ floor: cat.floor, x: cat.x, z: cat.z });
      }
      next = Math.min(next, pose.moving ? t : Math.min(c.until, c.leaveAt, c.said ? c.saidUntil : c.talkAt, c.wake));
    }
    for (const r of this.replies) {
      if (t >= r.from) out.says.push(r);
      next = Math.min(next, t >= r.from ? r.until : r.from);
    }
    if (this.pair && this.children.length) next = Math.min(next, this.pair.until, this.pair.next);
    if (next < Infinity) out.nextMove = Math.max(t, next);
    return out;
  }

  private learn(office: Office): void {
    if (office === this.office) return;
    this.office = office;
    this.floors = floorsOf(office);
    this.walls = office.floors.map((floor) => wallsOf(floor).map((w): [number, number, number, number] => [w.x1, w.z1, w.x2, w.z2]));
  }

  private arrivals(t: number, input: KidsInput): void {
    if (t >= this.roll) {
      this.roll += ROLL_EVERY;
      // The tab slept: one roll, not one for every ten minutes missed.
      if (this.roll <= t) this.roll = t + ROLL_EVERY;
      if (this.dice() < ODDS) this.enter(t, input);
    }
    if (this.forced.length && t >= this.forced[0]!) {
      if (this.enter(t, input) || this.children.length >= MOST) this.forced.shift();
      else this.forced[0] = t + 2;
    }
  }

  private enter(t: number, input: KidsInput): boolean {
    const door = this.floors[0]?.nav.targets.entrance?.approach;
    const parents = input.parents.filter((p) => !this.children.some((c) => c.parent === p.id));
    if (this.children.length >= MOST || !door || !parents.length) return false;
    const parent = this.oneOf(parents);
    const c: Child = {
      id: `visitor:child:${this.made++}`, parent: parent.id, provider: parent.provider, calls: this.random() < 0.5 ? 'Mom' : 'Dad',
      floor: 0, x: door[0], z: door[1], rot: 0, legs: [], start: t, speed: WALK, kind: 'in', until: Infinity, away: 0, target: '',
      there: false, wake: Infinity, sit: null, hops: false, leaveAt: t + STAY, said: null, saidUntil: 0, talkAt: t + 4,
    };
    const spot = this.near(parent.floor, [parent.x, parent.z], 0.65);
    if (!spot || !this.go(c, t, input, parent.floor, spot)) return false;
    this.children.push(c);
    return true;
  }

  // Places -----------------------------------------------------------------

  /** Free floor about `reach` from a point, with no wall between. */
  private near(floor: number, [x, z]: Point, reach: number): Point | null {
    const info = this.floors[floor];
    if (!info) return null;
    for (let k = 0; k < 12; k++) {
      const angle = this.random() * Math.PI * 2;
      const at = standable(info, x + Math.sin(angle) * reach, z + Math.cos(angle) * reach);
      const d = Math.hypot(at[0] - x, at[1] - z);
      if (d > reach * 0.5 && d < reach * 2 && !this.walls[floor]!.some((wall) => crosses([x, z], at, wall))) return at;
    }
    return null;
  }

  /** Plans the way there, by the stairs if need be; with reduced motion it is there at once. */
  private go(c: Child, t: number, input: KidsInput, floor: number, to: Point, speed = WALK): boolean {
    if (input.reduced) {
      [c.floor, c.x, c.z, c.legs] = [floor, to[0], to[1], []];
      return true;
    }
    const legs: Child['legs'] = [];
    const leg = (level: number, a: Point, b: Point): boolean => {
      const points = route(this.floors[level]!, a, b);
      if (points) legs.push({ floor: level, line: lineOf(points) });
      return points !== null;
    };
    const down = this.floors[c.floor]?.nav.targets.stairs?.approach;
    const up = this.floors[floor]?.nav.targets.stairs?.approach;
    const ok = floor === c.floor ? leg(floor, [c.x, c.z], to) : !!down && !!up && leg(c.floor, [c.x, c.z], down) && leg(floor, up, to);
    if (ok) [c.legs, c.start, c.speed] = [legs, t, speed];
    return ok;
  }

  private walk(c: Child, t: number): void {
    while (c.legs.length) {
      const { floor, line } = c.legs[0]!;
      const d = (t - c.start) * c.speed;
      const at = pointAt(line, d);
      const ahead = pointAt(line, Math.min(line.length, d + 0.15));
      c.floor = floor;
      [c.x, c.z] = at;
      if (Math.hypot(ahead[0] - at[0], ahead[1] - at[1]) > 1e-4) c.rot = Math.atan2(ahead[0] - at[0], ahead[1] - at[1]);
      if (d < line.length) return;
      c.legs.shift();
      c.start += line.length / c.speed;
    }
  }

  // A life ------------------------------------------------------------------

  private live(c: Child, t: number, input: KidsInput): void {
    this.walk(c, t);
    const walking = c.legs.length > 0;
    if (c.kind === 'out') {
      if (!walking) this.children.splice(this.children.indexOf(c), 1);
      return;
    }
    const gone = !input.parents.some((p) => p.id === c.parent);
    if (c.kind === 'wave') {
      if (gone || t >= c.until) this.leave(c, t, input);
      return;
    }
    if (gone || t >= c.leaveAt) {
      this.endPair(c);
      this.settle(c, 'wave');
      c.legs = [];
      c.until = t + WAVE;
      if (gone) this.leave(c, t, input);
      return;
    }
    if (c.kind === 'tag' || c.kind === 'talk') return;
    const giant = input.critters.find((o) => o.id === input.giant && o.floor === c.floor);
    if (t >= c.until || (c.kind === 'in' && !walking) || (giant && c.kind !== 'in' && c.kind !== 'flee' && c.kind !== 'cheer')) {
      return this.choose(c, t, input, giant);
    }
    this.act(c, t, input, walking);
  }

  private settle(c: Child, kind: Kind): void {
    [c.kind, c.there, c.sit, c.hops, c.wake, c.target] = [kind, false, null, false, Infinity, ''];
  }

  private leave(c: Child, t: number, input: KidsInput): void {
    this.endPair(c);
    this.settle(c, 'out');
    c.said = null;
    c.legs = [];
    // With reduced motion, or with no way out, it is simply gone with the next step.
    const door = this.floors[0]?.nav.targets.entrance?.approach;
    if (door && !input.reduced) this.go(c, t, input, 0, door);
  }

  /** The next thing to do: by weight, never the same twice in a row, with its parent now and then. */
  private choose(c: Child, t: number, input: KidsInput, giant: Critter | undefined): void {
    const last = c.kind;
    c.until = t + this.between(ACTIVITY);
    let list: [Kind, number][] = giant ? [['flee', 1], ['cheer', 1]] : c.away >= 2 ? [['parent', 1], ['screen', 1]] : WEIGHTS;
    list = list.filter(([kind]) => kind !== last && (!input.reduced || STILL_KINDS.has(kind)));
    while (list.length) {
      let at = this.random() * list.reduce((sum, [, w]) => sum + w, 0);
      const i = Math.max(0, list.findIndex(([, w]) => (at -= w) < 0));
      const [kind] = list[i]!;
      if (kind === 'tag' || kind === 'talk') {
        if (this.join(kind, t, input)) return;
      } else if (this.begin(c, t, input, kind, giant)) return;
      list = list.filter((_, k) => k !== i);
    }
    this.settle(c, 'parent');
    c.until = t + ACTIVITY[0];
  }

  private begin(c: Child, t: number, input: KidsInput, kind: Kind, giant: Critter | undefined): boolean {
    const parent = input.parents.find((p) => p.id === c.parent)!;
    const to = (floor: number, spot: Point | null, speed?: number): boolean => !!spot && this.go(c, t, input, floor, spot, speed);
    const critter = (wanted: (o: Critter) => boolean): Critter | null => {
      const list = input.critters.filter((o) => o.floor === c.floor && o.id !== input.giant && wanted(o));
      return list.length ? this.oneOf(list) : null;
    };
    const previous = [c.kind, c.there, c.sit, c.hops, c.wake, c.target] as const;
    this.settle(c, kind);
    let ok = false;
    if (kind === 'parent' || kind === 'screen') ok = to(parent.floor, this.near(parent.floor, [parent.x, parent.z], 0.65));
    else if (kind === 'visit') {
      const others = input.parents.filter((p) => p.id !== c.parent && !p.moving && !this.children.some((o) => o !== c && o.target === p.id));
      if (others.length) {
        const other = this.oneOf(others);
        c.target = other.id;
        ok = to(other.floor, this.near(other.floor, [other.x, other.z], 0.65));
      }
    } else if (kind === 'chase' || kind === 'pet' || kind === 'mascot' || kind === 'hop') {
      const found = critter((o) => kind === 'chase' ? o.kind === 'cat'
        : kind === 'pet' ? o.kind === 'cat' && o.ground === 0 && (o.clip === 'cat_sleep' || o.clip === 'cat_sit')
          : o.kind === 'mascot' && o.ground === 0);
      if (found) {
        c.target = found.id;
        ok = to(found.floor, this.near(found.floor, [found.x, found.z], kind === 'pet' ? 0.35 : 0.55), kind === 'chase' || kind === 'mascot' ? RUN : WALK);
        // It waits for the child.
        if (ok && (kind === 'pet' || kind === 'hop')) input.linger(found.id, c.until - t);
      }
    } else if (kind === 'flee' && giant) {
      const spots = [0, 1, 2, 3, 4, 5].map(() => this.near(c.floor, [c.x, c.z], 3)).filter((p) => p !== null);
      const far = spots.sort((a, b) => Math.hypot(b[0] - giant.x, b[1] - giant.z) - Math.hypot(a[0] - giant.x, a[1] - giant.z))[0];
      ok = to(c.floor, far ?? null, CATCH_UP);
    } else if (kind === 'cheer') ok = true;
    else if (kind === 'sofa' || kind === 'rug') {
      const seat = this.seat(c, input, kind);
      if (seat) {
        c.target = seat.id;
        ok = to(seat.floor, seat.front);
      }
    } else if (PIECES[kind]) {
      const item = this.office!.floors[c.floor]!.items.find((i) => pieceOf(i.name) === PIECES[kind]);
      if (item) {
        c.target = item.id;
        ok = to(c.floor, this.front(c.floor, item));
      }
    }
    if (ok) c.away = kind === 'parent' || kind === 'screen' ? 0 : c.away + 1;
    else [c.kind, c.there, c.sit, c.hops, c.wake, c.target] = previous;
    return ok;
  }

  /** The floor in front of a piece, or on the wall's side of the room. */
  private front(floor: number, item: Item): Point | null {
    const a = (item.rot * Math.PI) / 180;
    const [dx, dz] = item.wall === 'w' ? [1, 0] : item.wall ? [0, 1] : [Math.sin(a), Math.cos(a)];
    const reach = item.size[2] / 2 + 0.5;
    const at = standable(this.floors[floor]!, item.x + dx * reach, item.z + dz * reach);
    return Math.hypot(at[0] - item.x, at[1] - item.z) < reach + 0.8 ? at : null;
  }

  /** A free place on a sofa or a rug of this floor. */
  private seat(c: Child, input: KidsInput, kind: 'sofa' | 'rug'): { id: string; floor: number; front: Point; sit: Seat } | null {
    const items = this.office!.floors[c.floor]!.items.filter((i) => (kind === 'sofa' ? pieceOf(i.name) === 'sofa' : groupOf(i.name) === 'rugs'));
    const taken = (x: number, z: number): boolean =>
      input.parents.some((p) => p.floor === c.floor && Math.hypot(p.x - x, p.z - z) < 0.6)
      || this.children.some((o) => o !== c && o.sit && o.floor === c.floor && Math.hypot(o.sit.x - x, o.sit.z - z) < 0.3);
    const places = items.flatMap((item) => {
      const rot = (item.rot * Math.PI) / 180;
      if (kind === 'sofa') {
        return seatsOf(item).map(([x, z]) => ({
          id: item.id, front: standable(this.floors[c.floor]!, x + Math.sin(rot) * 0.7, z + Math.cos(rot) * 0.7),
          sit: { x, y: SOFA_SEAT - CHILD_SEAT, z, rot },
        })).filter((p) => Math.hypot(p.front[0] - p.sit.x, p.front[1] - p.sit.z) < 1.2);
      }
      const front = standable(this.floors[c.floor]!, item.x, item.z);
      return Math.hypot(front[0] - item.x, front[1] - item.z) < 0.7
        ? [{ id: item.id, front, sit: { x: front[0], y: CROUCH, z: front[1], rot: this.random() * Math.PI * 2 } }] : [];
    }).filter((p) => !taken(p.sit.x, p.sit.z));
    return places.length ? { floor: c.floor, ...this.oneOf(places) } : null;
  }

  /** What an activity does while it lasts. */
  private act(c: Child, t: number, input: KidsInput, walking: boolean): void {
    const found = input.critters.find((o) => o.id === c.target);
    if (c.kind === 'chase' || c.kind === 'mascot') {
      if (!found) c.until = t;
      else if (!walking && t >= c.wake) {
        const spot = Math.hypot(found.x - c.x, found.z - c.z) > 0.8 ? this.near(found.floor, [found.x, found.z], 0.55) : null;
        if (spot) this.go(c, t, input, found.floor, spot, RUN);
        c.wake = t + 1;
      }
    }
    if (walking) return;
    if (!c.there) {
      c.there = true;
      c.talkAt = Math.min(c.talkAt, t + 0.5);
      if (c.kind === 'chase' || c.kind === 'mascot') c.wake = t + 1;
      else if (c.kind === 'pet') {
        // The cat left meanwhile.
        if (!found || Math.hypot(found.x - c.x, found.z - c.z) > 0.9) c.until = t;
        else c.rot = Math.atan2(found.x - c.x, found.z - c.z);
      } else if (c.kind === 'hop' || c.kind === 'cheer') {
        c.hops = !input.reduced;
        if (found) input.linger(found.id, c.until - t);
      } else if (c.kind === 'sofa' || c.kind === 'rug') {
        const seat = this.seat(c, input, c.kind);
        const item = this.office!.floors[c.floor]!.items.find((i) => i.id === c.target);
        c.sit = seat && item && Math.hypot(seat.front[0] - c.x, seat.front[1] - c.z) < 0.9 ? seat.sit : { x: c.x, y: CROUCH, z: c.z, rot: c.rot };
      } else {
        const item = this.office!.floors[c.floor]!.items.find((i) => i.id === c.target);
        if (item) c.rot = Math.atan2(item.x - c.x, item.z - c.z);
      }
    }
    // The cat got up and went.
    if (c.kind === 'pet' && (!found || Math.hypot(found.x - c.x, found.z - c.z) > 0.9)) c.until = t;
    const who = input.parents.find((p) => p.id === (c.kind === 'visit' ? c.target : c.parent));
    if (who && (c.kind === 'parent' || c.kind === 'visit')) c.rot = Math.atan2(who.x - c.x, who.z - c.z);
    else if (who && c.kind === 'screen') c.rot = who.rotation;
    // Whoever it is with has walked off.
    if (who && (c.kind === 'parent' || c.kind === 'screen' || c.kind === 'visit') && !who.moving
      && (who.floor !== c.floor || Math.hypot(who.x - c.x, who.z - c.z) > 2)) c.until = t;
  }

  private say(c: Child, t: number, text: string, calls: string = c.calls): void {
    c.said = text.replaceAll('{p}', calls);
    c.saidUntil = t + SAY;
    c.talkAt = c.saidUntil + this.between([10, 30]);
  }

  /** A line of its own, and now and then an answer. */
  private talk(c: Child, t: number, input: KidsInput): void {
    if (c.said && t >= c.saidUntil) c.said = null;
    if (c.kind === 'wave' || c.kind === 'out') return void (c.said = null);
    if (c.said || t < c.talkAt) return;
    // Pairs have their own lines.
    if (c.kind === 'tag' || c.kind === 'talk') return void (c.talkAt = t + 30);
    const who = input.parents.find((p) => p.id === (c.kind === 'visit' ? c.target : c.parent));
    const withSomeone = c.there && (c.kind === 'parent' || c.kind === 'screen' || c.kind === 'visit');
    const trouble = who?.onFire ? 'fire' : who?.waiting ? 'waiting' : null;
    const key = input.giant && (c.kind === 'flee' || c.kind === 'cheer') ? c.kind
      : c.kind === 'visit' ? (c.there ? trouble ?? 'visit' : 'general')
        : c.kind === 'parent' ? trouble ?? 'parent'
          : c.kind in LINES && (c.there || c.kind === 'chase') ? (c.kind as keyof typeof LINES) : 'general';
    this.say(c, t, this.oneOf(LINES[key]));
    if (withSomeone && who && this.random() < 0.6) {
      const answers = trouble === 'fire' ? LINES.answerFire : trouble === 'waiting' ? LINES.answerWaiting
        : c.kind === 'visit' ? LINES.answerVisit : LINES.answer;
      this.replies.push({ who: who.id, floor: who.floor, text: this.oneOf(answers), from: t + REPLY_AFTER, until: t + REPLY_AFTER + SAY });
    }
  }

  // Two together ------------------------------------------------------------

  /** Begins a game for both; false if the other cannot. */
  private join(kind: 'tag' | 'talk', t: number, input: KidsInput): boolean {
    const [a, b] = this.children;
    const busy = (c: Child): boolean => c.kind === 'in' || c.kind === 'wave' || c.kind === 'out';
    if (!a || !b || this.pair || busy(a) || busy(b) || a.kind === kind || b.kind === kind || (kind === 'tag' && input.reduced)) return false;
    const until = Math.min(t + this.between(ACTIVITY), a.leaveAt, b.leaveAt);
    if (kind === 'talk') {
      const before = [a.kind, b.kind];
      const found = [this.seat(a, input, 'rug'), this.seat(a, input, 'sofa')].find((s) => s);
      if (!found) return false;
      const other = this.near(found.floor, found.front, 0.5);
      this.settle(a, 'talk');
      this.settle(b, 'talk');
      if (!other || !this.go(a, t, input, found.floor, found.front) || !this.go(b, t, input, found.floor, other)) {
        [a.kind, b.kind] = before as [Kind, Kind];
        return false;
      }
    } else {
      this.settle(a, 'tag');
      this.settle(b, 'tag');
    }
    for (const c of [a, b]) [c.until, c.away, c.said] = [until, c.away + 1, null];
    this.pair = { kind, until, turn: kind === 'tag' ? Math.floor(this.random() * 2) : 0, next: t + 1, script: this.oneOf(TALKS) };
    return true;
  }

  /** Both stop at the same moment and go their own ways with the next step. */
  private endPair(leaving?: Child): void {
    if (!this.pair || (leaving && leaving.kind !== 'tag' && leaving.kind !== 'talk')) return;
    this.pair = null;
    for (const c of this.children) {
      if (c.kind !== 'tag' && c.kind !== 'talk') continue;
      // As if just arrived: it picks something else with its next step.
      this.settle(c, 'in');
      [c.legs, c.said] = [[], null];
    }
  }

  private play(t: number, input: KidsInput): void {
    const pair = this.pair!;
    const [a, b] = this.children as [Child, Child];
    const giantHere = input.critters.some((o) => o.id === input.giant && (o.floor === a.floor || o.floor === b.floor));
    if (t >= pair.until || giantHere || input.reduced && pair.kind === 'tag') return this.endPair();
    if (pair.kind === 'talk') {
      if (a.legs.length || b.legs.length) return void (pair.next = t + 0.5);
      if (!a.sit) {
        for (const [c, other] of [[a, b], [b, a]] as const) {
          c.there = true;
          c.rot = Math.atan2(other.x - c.x, other.z - c.z);
          c.sit = { x: c.x, y: CROUCH, z: c.z, rot: c.rot };
        }
      }
      if (t < pair.next) return;
      const line = pair.script[pair.turn];
      if (line) {
        const speaker = pair.turn % 2 ? b : a;
        // Mid-sentence here: "My mom writes tests."
        this.say(speaker, t, line, speaker.calls.toLowerCase());
        pair.turn++;
        pair.next = t + SAY;
      } else pair.next = pair.until;
      return;
    }
    const it = pair.turn ? b : a;
    const runner = pair.turn ? a : b;
    for (const c of [a, b]) c.there = true;
    if (!runner.legs.length) {
      const spot = this.near(runner.floor, [runner.x, runner.z], 2.5);
      if (spot) this.go(runner, t, input, runner.floor, spot, RUN);
    }
    const caught = it.floor === runner.floor && Math.hypot(it.x - runner.x, it.z - runner.z) < 0.5;
    if (caught && t >= pair.next) {
      this.say(it, t, this.oneOf(LINES.tag));
      this.replies.push({ who: runner.id, floor: runner.floor, text: this.oneOf(LINES.caught), from: t + 1, until: t + 1 + SAY });
      pair.turn = 1 - pair.turn;
      pair.next = t + 4;
      // The new one counts to two first.
      [runner.legs, it.legs, runner.wake] = [[], [], t + 2];
      it.wake = Infinity;
    } else if (t >= (it.wake === Infinity ? 0 : it.wake)) {
      this.go(it, t, input, runner.floor, [runner.x, runner.z], CATCH_UP);
      it.wake = t + 0.8;
    }
  }

  private pose(c: Child, t: number): ChildPose {
    const walking = c.legs.length > 0;
    const moving = walking || c.hops;
    const clip = walking ? 'walk' : c.kind === 'wave' ? 'wave_bye' : c.sit || (c.kind === 'pet' && c.there) ? 'sit_idle' : c.said || c.hops ? 'wait_user' : 'think';
    const rate = walking ? c.speed / CLIP_SPEED : 1;
    const at = c.sit ?? { x: c.x, y: c.kind === 'pet' && c.there ? CROUCH : c.hops ? Math.abs(Math.sin(t * 7)) * 0.14 : 0, z: c.z, rot: c.rot };
    return {
      id: c.id, parent: c.parent, provider: c.provider, floor: c.floor, x: at.x, y: at.y, z: at.z, rotation: at.rot,
      clip, rate, phase: walking ? (t - c.start) * rate : 0, moving,
    };
  }

  /** What each child is doing, for tests. */
  doing(): { id: string; parent: string; kind: Kind }[] {
    return this.children.map(({ id, parent, kind }) => ({ id, parent, kind }));
  }
}
