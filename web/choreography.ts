// What the agents do in the office: who goes where, when, and how. Pure: time (seconds) and seed come in.
import type { Office } from '../src/office/schema.ts';
import { LOBBY_AFTER_MS } from '../src/shared/stale.ts';
import { type AgentState, STATES } from '../src/shared/states.ts';
import { type Anchor, cellOf, type FloorInfo, floorsOf, type Line, lineOf, type Point, pointAt, route, standable, type Target } from './choreography-floor.ts';
import { besideChair } from './office-scene.ts';

export interface ChoreoAgent {
  id: string;
  state: AgentState;
  role: 'lead' | 'subagent';
  team?: string;
  /** When it started idling, on the clock of `update`; without it, when it was first seen free. */
  idleSince?: number;
}

export interface ChoreoPose {
  id: string;
  floor: number;
  x: number;
  y: number;
  z: number;
  /** Radians around +Y, 0 faces +Z. */
  rotation: number;
  clip: string;
  /** Seconds into the clip at time t. */
  phase: number;
  /** Playback speed of the clip (walking is faster than the clip was made for). */
  rate: number;
  moving: boolean;
  /** Set while seated: the renderer takes the exact seat spot and height from the model. */
  anchor?: Anchor;
  /** Sitting down or getting up: the seat it moves to or from, and how much of the way it is there (0..1). */
  into?: { x: number; z: number; share: number };
}

/** Metres per second the walk clip covers at rate 1. */
export const WALK_CLIP_SPEED = 0.53;
export const WALK_SPEED = 0.95;
export const MAX_SPEED = 2.2;
/** Long walks speed up so that they take about this long at most. */
const MAX_WALK_SECONDS = 10;
export const TRANSITION_SECONDS = 1.1;
const WAVE_SECONDS = 2;
/** A change that takes an agent away from where it is must last this long. */
export const HOLD_SECONDS = 3;
/** Waiting for the user and errors show sooner. */
const URGENT_HOLD_SECONDS = 1;
/** Idle this long at the desk (plus up to BREAK_JITTER) before going to the lobby. */
const DESK_SECONDS = LOBBY_AFTER_MS / 1000;
const BREAK_JITTER = 20;
/** Back at the desk after a meeting, at least this long before the lobby. */
const AFTER_MEETING_SECONDS = 20;
/** Room two resting agents keep between each other. */
export const SPOT_GAP = 0.45;
/** How far the sit_down clip itself hops backwards. */
const HOP = 0.45;
const BEHIND = 0.6;

type Kind = 'sit' | 'stand' | 'break' | 'meet' | 'present' | 'report' | 'gone';

interface Want {
  kind: Kind;
  clip: string;
  lead?: string;
}

/** Somewhere an agent can be at rest. */
interface Place {
  floor: number;
  /** Where it is when at rest: the seat, or the spot it stands on. */
  x: number;
  z: number;
  rot: number;
  seated: boolean;
  /** Seated only: the spot beside the seat where it stands up and sits down. */
  stand: Point;
  anchor?: Anchor;
}

type Segment = { t0: number; t1: number; floor: number } & (
  | { type: 'walk'; line: Line; from: number; to: number; speed: number; startRot: number; endRot: number }
  | { type: 'sit' | 'stand'; place: Place }
  | { type: 'wave'; x: number; z: number; rot: number }
  | { type: 'wait'; x: number; z: number; rot: number }
);

interface Actor {
  id: string;
  info: ChoreoAgent;
  want: Want;
  goal: Want | null;
  /** The goal the plan was made for: what is shown until a queued goal is planned. */
  shown: Want | null;
  /** Place the goal resolved to; kept as long as the goal stays. */
  place: Place | null;
  plan: Segment[];
  /** Set while the wanted goal differs from the current one: when it takes over. */
  due: number | null;
  queued: boolean;
  idleSince: number | null;
  /** When it last sat in a meeting. */
  met: number;
  /** In the office (false: not yet in, or gone home). */
  inside: boolean;
}

const hash = (seed: number, text: string): number => {
  let h = (2166136261 ^ seed) >>> 0;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  return h;
};

const smooth = (u: number): number => {
  const v = Math.min(1, Math.max(0, u));
  return v * v * (3 - 2 * v);
};
const turn = (a: number, b: number, u: number): number => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * smooth(u);

/** How far in front of the reported position the sit_down / stand_up clip draws the body. */
export const hopOf = (clip: string, phase: number): number => {
  if (clip !== 'sit_down' && clip !== 'stand_up') return 0;
  const p = Math.min(1, Math.max(0, phase / TRANSITION_SECONDS));
  return HOP * (1 - smooth(((clip === 'sit_down' ? p : 1 - p) - 0.25) / 0.45));
};

const DESK_CLIPS: Partial<Record<AgentState, string>> = { reading: 'read', writing: 'write', coding: 'code', running: 'run_wait' };
const STAND_CLIPS: Partial<Record<AgentState, string>> = {
  thinking: 'think', waiting_for_user: 'wait_user', error: 'error_slump', done: 'done_jump', assigning: 'assign_talk', reporting: 'report_talk',
};
const free = (state: AgentState): boolean => state === 'idle' || state === 'done';
const teamOf = (a: ChoreoAgent): string => a.team ?? 'main';

export class Choreography {
  private seed: number;
  private reduced: boolean;
  private office: Office | null = null;
  private key = '';
  private floors: FloorInfo[] = [];
  private actors = new Map<string, Actor>();
  private queue: Actor[] = [];
  /** The next `update` puts everybody straight into place. */
  private fresh = true;
  private timer = Infinity;

  constructor(options: { seed: number; reducedMotion?: boolean }) {
    this.seed = options.seed;
    this.reduced = options.reducedMotion ?? false;
  }

  /** Another project or another office (seed) places everybody anew; a grown office keeps them where they are. */
  setOffice(office: Office | null, project = ''): void {
    if (office === this.office && this.key === `${project}|${office?.seed}`) return;
    const key = `${project}|${office?.seed}`;
    this.office = office;
    this.floors = office ? floorsOf(office) : [];
    if (key !== this.key || !office) {
      this.actors.clear();
      this.queue = [];
      this.timer = Infinity;
      this.fresh = true;
    } else {
      // Seats may have moved: resolve every goal again.
      for (const a of this.actors.values()) {
        const at = this.deskPlace(a.id, a.goal?.kind === 'stand');
        const old = a.place;
        // It had no seat so far (the office with its desk arrives after the agent): plan now.
        if (!old && at && a.goal && a.goal.kind !== 'gone' && !a.inside) this.enqueue(a, 0);
        if (!old || !a.goal) continue;
        if ((a.goal.kind === 'sit' || a.goal.kind === 'stand') && at
          && (at.floor !== old.floor || Math.hypot(at.x - old.x, at.z - old.z) > 0.7)) this.enqueue(a, 0);
      }
    }
    this.key = key;
  }

  setReducedMotion(value: boolean): void {
    this.reduced = value;
    if (!value) return;
    this.queue = [];
    // The next `update` or `poses` call has nothing left to walk.
    for (const a of this.actors.values()) {
      a.queued = false;
      a.plan = [];
      if (a.goal) this.arrange(a, 0, true);
    }
  }

  /** Still part of the office, perhaps only on its way out. */
  has(id: string): boolean {
    return this.actors.has(id);
  }

  /** The visible agents and their states, whenever they change. */
  update(agents: readonly ChoreoAgent[], t: number): void {
    if (!this.office) return;
    const present = new Set(agents.map((a) => a.id));
    for (const [id, a] of this.actors) {
      if (present.has(id)) continue;
      // Its status file is gone: it walks out, and is forgotten once outside.
      if (a.inside) a.info = { ...a.info, state: 'home' };
      else this.actors.delete(id);
    }
    for (const info of agents) {
      let a = this.actors.get(info.id);
      if (!a) {
        a = { id: info.id, info, want: { kind: 'gone', clip: '' }, goal: null, shown: null, place: null, plan: [], due: null, queued: false, idleSince: null, met: -Infinity, inside: false };
        this.actors.set(info.id, a);
      }
      a.info = info;
      if (!free(info.state)) a.idleSince = null;
      else a.idleSince ??= t;
    }
    this.decide(t);
    if (!this.fresh) return;
    this.fresh = false;
    // Desks first, so that reporters find their lead.
    for (const a of this.queue.splice(0).sort((x, y) => Number(x.goal!.kind === 'report') - Number(y.goal!.kind === 'report'))) {
      a.queued = false;
      this.arrange(a, t, true);
    }
  }

  /** Every agent in the office at time t. Plans at most one walk per call. */
  poses(t: number): ChoreoPose[] {
    if (t >= this.timer) this.decide(t);
    let next = this.queue.shift();
    while (next && this.actors.get(next.id) !== next) next = this.queue.shift();
    if (next) {
      next.queued = false;
      this.arrange(next, t, false);
    }
    const out: ChoreoPose[] = [];
    for (const a of this.actors.values()) {
      const pose = this.sample(a, t);
      if (pose) out.push(pose);
    }
    return out;
  }

  /** When a pose next changes: `t` while something is moving, a later time, or null if never on its own. */
  nextMove(t: number): number | null {
    if (this.queue.length) return t;
    let next = this.timer;
    for (const a of this.actors.values()) {
      const s = a.plan.find((s) => s.t1 > t);
      if (!s) continue;
      if (s.type !== 'wait' && s.t0 <= t) return t;
      next = Math.min(next, s.t0 > t ? s.t0 : s.t1);
    }
    return next === Infinity ? null : Math.max(t, next);
  }

  // Goals ------------------------------------------------------------------

  private decide(t: number): void {
    this.timer = Infinity;
    const all = [...this.actors.values()].sort((a, b) => Number(b.info.role === 'lead') - Number(a.info.role === 'lead'));
    const leads = new Map<string, Actor>();
    const meetings = new Set<string>();
    for (const a of all) {
      const { info } = a;
      if (info.role !== 'lead' || info.state === 'home') continue;
      if (!leads.has(teamOf(info))) leads.set(teamOf(info), a);
      if (info.state === 'assigning' && all.some((m) => m !== a && teamOf(m.info) === teamOf(info) && m.info.role !== 'lead' && free(m.info.state))) {
        meetings.add(teamOf(info));
      }
    }
    for (const a of all) {
      a.want = this.wantOf(a, t, leads.get(teamOf(a.info)), meetings.has(teamOf(a.info)));
      // After a meeting it is back to the desk first; the break comes later.
      if (a.want.kind === 'meet') a.met = t;
      const goal = a.goal;
      if (goal && goal.kind === a.want.kind && goal.lead === a.want.lead) {
        a.goal = a.want;
        if (a.shown?.kind === goal.kind && a.shown.lead === goal.lead) a.shown = a.want;
        a.due = null;
      } else {
        // Back to the desk, into the office and away from a break happens at once; leaving a place takes a moment.
        const hold = this.fresh || !goal || goal.kind === 'gone' || a.want.kind === 'sit' ? 0
          : a.want.clip === 'wait_user' || a.want.clip === 'error_slump' ? URGENT_HOLD_SECONDS : HOLD_SECONDS;
        a.due = Math.min(a.due ?? Infinity, t + hold);
        if (t >= a.due) {
          a.goal = a.want;
          a.due = null;
          this.enqueue(a, t);
          // Whoever is reporting to it follows.
          for (const r of all) if (r.goal?.lead === a.id) this.enqueue(r, t);
        }
      }
      if (a.due !== null) this.timer = Math.min(this.timer, a.due);
      if (a.info.state === 'idle' && a.want.kind === 'sit') this.timer = Math.min(this.timer, this.breakAt(a));
    }
  }

  private breakAt(a: Actor): number {
    const due = Math.max((a.info.idleSince ?? a.idleSince ?? 0) + DESK_SECONDS, a.met + AFTER_MEETING_SECONDS);
    return due + (hash(this.seed, a.id) % (BREAK_JITTER * 10)) / 10;
  }

  private wantOf(a: Actor, t: number, lead: Actor | undefined, meeting: boolean): Want {
    const { state, role } = a.info;
    if (state === 'home') return { kind: 'gone', clip: '' };
    // On hold: on a sofa in the lobby, at once rather than after the idle time.
    if (STATES[state].group === 'hold') return { kind: 'break', clip: 'sit_idle' };
    if (meeting && role === 'lead' && state === 'assigning') return { kind: 'present', clip: 'assign_talk' };
    if (meeting && role !== 'lead' && free(state)) return { kind: 'meet', clip: 'meeting_listen' };
    if (state === 'reporting' && lead && lead !== a) return { kind: 'report', clip: 'report_talk', lead: lead.id };
    if (state === 'idle') return t >= this.breakAt(a) ? { kind: 'break', clip: 'sit_idle' } : { kind: 'sit', clip: 'sit_idle' };
    const desk = DESK_CLIPS[state];
    return desk ? { kind: 'sit', clip: desk } : { kind: 'stand', clip: STAND_CLIPS[state] ?? 'think' };
  }

  private enqueue(a: Actor, t: number): void {
    if (this.reduced && !this.fresh) return this.arrange(a, t, true);
    if (a.queued) return;
    a.queued = true;
    this.queue.push(a);
  }

  // Places -----------------------------------------------------------------

  /** Null for a sofa or armchair seat that can only be reached through its back. */
  private placeAt(floor: number, name: string, target: Target, stand = false): Place | null {
    const info = this.floors[floor]!;
    const rot = (target.rot * Math.PI) / 180;
    const standing = target.kind.endsWith('_stand');
    let spot: Point = [target.x, target.z];
    if (target.kind === 'lounge') {
      const found = softSpot(info, target.x, target.z, rot);
      if (!found) return null;
      spot = found;
    } else if (!standing) {
      // Desk, meeting and tea seats have a table in front: get in from behind.
      const by = -BEHIND;
      // The usual side if there is floor close by, else whichever side is closest.
      let best = Infinity;
      for (const [turned, reach] of [[0, by], [Math.PI / 2, BEHIND], [-Math.PI / 2, BEHIND], [0, -by]] as const) {
        const next = standable(info, target.x + Math.sin(rot + turned) * reach, target.z + Math.cos(rot + turned) * reach);
        const distance = Math.hypot(next[0] - target.x, next[1] - target.z);
        if (distance < best) [spot, best] = [next, distance];
        if (best <= 0.75) break;
      }
    }
    if (standing || stand) return { floor, x: spot[0], z: spot[1], rot, seated: false, stand: spot };
    return { floor, x: target.x, z: target.z, rot, seated: true, stand: spot, anchor: info.anchors.get(name) };
  }

  private deskPlace(id: string, stand = false): Place | null {
    const seat = this.office?.seats[id];
    if (!seat) return null;
    const targets = this.floors[seat.floor]?.nav.targets;
    if (!targets) return null;
    let name = `desk:${seat.desk}`;
    let place: Place | null = null;
    if (seat.desk === undefined) {
      const spots = Object.keys(targets).filter((n) => /^(lounge|tea)(_stand)?:/.test(n));
      // A seat nobody can get into passes the agent on to the next spot.
      for (let i = 0; i < spots.length && !place; i++) {
        name = spots[((seat.overflow ?? 0) + i) % spots.length]!;
        place = this.placeAt(seat.floor, name, targets[name]!, stand);
      }
    } else if (targets[name]) place = this.placeAt(seat.floor, name, targets[name]!, stand);
    const target = targets[name];
    if (!target || !place) return null;
    // On its feet at the desk: beside the chair, where the chair's back does not hide it.
    const beside = stand && target.kind === 'desk' && besideChair(this.office!.floors[seat.floor]!, target);
    if (beside) return { ...place, x: beside[0], z: beside[1], stand: beside };
    return place;
  }

  private taken(floor: number, x: number, z: number, me: Actor): boolean {
    for (const other of this.actors.values()) {
      const p = other.place;
      if (other !== me && p && p.floor === floor && Math.hypot(p.x - x, p.z - z) < SPOT_GAP) return true;
    }
    return false;
  }

  /** A free target of one of these kinds: the preferred floor first, then the kinds in order. */
  private pickSpot(a: Actor, kinds: Target['kind'][], home: number): Place | null {
    const order = this.floors.map((_, i) => i).sort((x, y) => Math.abs(x - home) - Math.abs(y - home));
    for (const floor of order) {
      for (const kind of kinds) {
        const spots = Object.entries(this.floors[floor]!.nav.targets).filter(([, s]) => s.kind === kind && s.approach);
        const start = spots.length ? hash(this.seed, `${a.id}/${kind}`) % spots.length : 0;
        for (let i = 0; i < spots.length; i++) {
          const [name, target] = spots[(start + i) % spots.length]!;
          const place = this.placeAt(floor, name, target);
          if (place && !this.taken(floor, place.x, place.z, a)) return place;
        }
      }
    }
    return null;
  }

  private reportPlace(a: Actor, lead: Actor): Place | null {
    const at = lead.place ?? this.deskPlace(lead.id);
    if (!at) return null;
    const floor = this.floors[at.floor]!;
    for (const reach of [0.8, 1.15, 1.6, 2.1]) {
      for (let k = 0; k < 12; k++) {
        const angle = at.rot + Math.PI + (k % 2 ? -1 : 1) * Math.ceil(k / 2) * (Math.PI / 6);
        const [x, z] = standable(floor, at.stand[0] + Math.sin(angle) * reach, at.stand[1] + Math.cos(angle) * reach);
        if (Math.hypot(x - at.stand[0], z - at.stand[1]) < SPOT_GAP || this.taken(at.floor, x, z, a)) continue;
        return { floor: at.floor, x, z, rot: Math.atan2(at.x - x, at.z - z), seated: false, stand: [x, z] };
      }
    }
    return null;
  }

  private resolve(a: Actor, goal: Want): Place | null {
    const home = this.office?.seats[a.id]?.floor ?? 0;
    const desk = (): Place | null => this.deskPlace(a.id, goal.kind !== 'sit' && goal.clip !== 'sit_idle');
    switch (goal.kind) {
      case 'gone': return null;
      case 'break': return this.pickSpot(a, ['lounge', 'tea', 'lounge_stand', 'tea_stand'], home) ?? desk();
      case 'meet': return this.pickSpot(a, ['meeting', 'meeting_stand'], home) ?? desk();
      case 'present': return this.pickSpot(a, ['presenter', 'meeting_stand'], home) ?? desk();
      case 'report': {
        const lead = this.actors.get(goal.lead!);
        return (lead && this.reportPlace(a, lead)) ?? desk();
      }
      default: return desk();
    }
  }

  // Plans ------------------------------------------------------------------

  /** Turns the current goal into a plan that starts where the agent is at time t. */
  private arrange(a: Actor, t: number, instantly: boolean): void {
    if (!this.office) return;
    const goal = a.goal!;
    const current = a.plan.find((s) => s.t1 > t);
    const previous = a.place;
    a.place = null;
    const place = this.resolve(a, goal);
    a.place = place;
    a.shown = goal;
    if (instantly || this.reduced) {
      a.plan = [];
      a.inside = place !== null;
      return;
    }
    const plan: Segment[] = [];
    let now = t;
    let from: { floor: number; x: number; z: number; rot: number } | null = null;

    if (current && (current.type === 'sit' || current.type === 'stand') && current.t0 <= t) {
      // Never cut a sit_down or stand_up short.
      plan.push(current);
      now = current.t1;
      const p = current.place;
      if (current.type === 'sit' && place && sameSeat(p, place)) return void (a.plan = plan);
      from = { floor: p.floor, x: p.stand[0], z: p.stand[1], rot: p.rot };
      if (current.type === 'sit') {
        plan.push({ type: 'stand', t0: now, t1: now + TRANSITION_SECONDS, floor: p.floor, place: p });
        now += TRANSITION_SECONDS;
      }
    } else if (current) {
      const at = this.sample(a, t);
      if (at) from = { floor: at.floor, x: at.x, z: at.z, rot: at.rotation };
    } else {
      // At rest: where the last plan ended, or where it was put.
      const rest = a.inside ? previous : null;
      if (rest) {
        if (rest.seated) {
          if (place && sameSeat(rest, place)) return void (a.plan = []);
          plan.push({ type: 'stand', t0: now, t1: now + TRANSITION_SECONDS, floor: rest.floor, place: rest });
          now += TRANSITION_SECONDS;
          from = { floor: rest.floor, x: rest.stand[0], z: rest.stand[1], rot: rest.rot };
        } else {
          from = { floor: rest.floor, x: rest.x, z: rest.z, rot: rest.rot };
        }
      }
    }

    const door = this.floors[0]?.nav.targets.entrance?.approach;
    const entering = !from;
    if (!from) {
      // Not in the office: come in through the entrance.
      if (!place) return void ((a.plan = []), (a.inside = false));
      if (!door) return void ((a.plan = []), (a.inside = true));
      from = { floor: 0, x: door[0], z: door[1], rot: 0 };
    }
    a.inside = true;
    if (!place && !door) return void ((a.plan = []), (a.inside = false));
    const to = place
      ? { floor: place.floor, x: place.stand[0], z: place.stand[1], rot: place.rot }
      : { floor: 0, x: door![0], z: door![1], rot: from.rot + Math.PI };

    const legs: { floor: number; line: Line }[] = [];
    const leg = (floor: number, start: Point, end: Point): boolean => {
      const points = route(this.floors[floor]!, start, end);
      if (points) legs.push({ floor, line: lineOf(points) });
      return points !== null;
    };
    let ok: boolean;
    if (from.floor === to.floor) ok = leg(from.floor, [from.x, from.z], [to.x, to.z]);
    else {
      const down = this.floors[from.floor]?.nav.targets.stairs?.approach;
      const up = this.floors[to.floor]?.nav.targets.stairs?.approach;
      ok = !!down && !!up && leg(from.floor, [from.x, from.z], down) && leg(to.floor, up, [to.x, to.z]);
    }
    if (!ok) {
      // No way there: rather be there than stand forever.
      a.plan = [];
      a.inside = place !== null;
      return;
    }

    const length = legs.reduce((sum, l) => sum + l.line.length, 0);
    const speed = Math.min(MAX_SPEED, Math.max(WALK_SPEED, length / MAX_WALK_SECONDS));
    if (length > 0.01) {
      // Newcomers queue outside, out of sight, so they may wait longer.
      const delay = this.delayFor(a, legs, now, speed, entering ? 12 : 3);
      if (delay > 0) {
        if (!entering) plan.push({ type: 'wait', t0: now, t1: now + delay, floor: from.floor, x: from.x, z: from.z, rot: from.rot });
        now += delay;
      }
      let rot = from.rot;
      for (const [i, { floor, line }] of legs.entries()) {
        const duration = line.length / speed;
        if (duration <= 0) continue;
        const end = pointAt(line, line.length - 0.1);
        const goalPoint = line.points[line.points.length - 1]!;
        const heading = Math.atan2(goalPoint[0] - end[0], goalPoint[1] - end[1]);
        plan.push({ type: 'walk', t0: now, t1: now + duration, floor, line, from: 0, to: line.length, speed, startRot: rot, endRot: i === legs.length - 1 ? to.rot : heading });
        now += duration;
        rot = heading;
      }
    }
    if (!place) plan.push({ type: 'wave', t0: now, t1: now + WAVE_SECONDS, floor: to.floor, x: to.x, z: to.z, rot: to.rot });
    else if (place.seated) plan.push({ type: 'sit', t0: now, t1: now + TRANSITION_SECONDS, floor: to.floor, place });
    a.plan = plan;
  }

  /** A short wait at the start if the walk would run into somebody, at a door or anywhere else. */
  private delayFor(me: Actor, legs: { floor: number; line: Line }[], start: number, speed: number, limit: number): number {
    const others: Extract<Segment, { type: 'walk' }>[] = [];
    for (const a of this.actors.values()) {
      if (a !== me) for (const s of a.plan) if (s.type === 'walk' && s.t1 > start) others.push(s);
    }
    if (!others.length) return 0;
    let delay = 0;
    for (; delay < limit; delay += 0.6) {
      let t = start + delay;
      let hit = false;
      for (const { floor, line } of legs) {
        for (let d = 0; d < line.length && !hit; d += speed * 0.25) {
          const at = t + d / speed;
          let p: Point | undefined;
          for (const s of others) {
            if (s.floor !== floor || at < s.t0 || at > s.t1) continue;
            p ??= pointAt(line, d);
            const q = pointAt(s.line, (at - s.t0) * s.speed);
            if (Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.35) { hit = true; break; }
          }
        }
        t += line.length / speed;
      }
      if (!hit) break;
    }
    return delay;
  }

  // Poses ------------------------------------------------------------------

  private sample(a: Actor, t: number): ChoreoPose | null {
    const { shown: goal, plan, id } = a;
    if (!goal) return null;
    const s = plan.find((s) => s.t1 > t);
    const offset = (hash(this.seed, id) % 600) / 100;
    const pose = (floor: number, x: number, z: number, rotation: number, clip: string, phase: number, moving = false, rate = 1): ChoreoPose =>
      ({ id, floor, x, y: 0, z, rotation, clip, phase, rate, moving });

    if (s) {
      // Before its first step an agent that was not in the office is not there yet.
      if (s.t0 > t) return null;
      const since = t - s.t0;
      if (s.type === 'walk') {
        const d = Math.min(s.line.length, since * s.speed);
        const [x, z] = pointAt(s.line, d);
        const back = pointAt(s.line, d - 0.2);
        const ahead = pointAt(s.line, d + 0.2);
        let rot = Math.atan2(ahead[0] - back[0], ahead[1] - back[1]);
        rot = turn(s.startRot, rot, since / 0.3);
        rot = turn(rot, s.endRot, 1 - (s.t1 - t) / 0.3);
        const clip = goal.kind === 'report' ? 'report_walk' : 'walk';
        return pose(s.floor, x, z, rot, clip, d / WALK_CLIP_SPEED, true, s.speed / WALK_CLIP_SPEED);
      }
      if (s.type === 'wait') return pose(s.floor, s.x, s.z, s.rot, goal.clip === 'report_talk' ? 'report_talk' : 'think', t + offset);
      if (s.type === 'wave') return pose(s.floor, s.x, s.z, s.rot, 'wave_bye', since, true);
      const { place } = s;
      const clip = s.type === 'sit' ? 'sit_down' : 'stand_up';
      const p = since / TRANSITION_SECONDS;
      // The body goes from the standing spot to the seat; the clip's own hop is taken out again.
      const u = smooth(((s.type === 'sit' ? p : 1 - p) - 0.1) / 0.8);
      const hop = hopOf(clip, since);
      const x = place.stand[0] + (place.x - place.stand[0]) * u - Math.sin(place.rot) * hop;
      const z = place.stand[1] + (place.z - place.stand[1]) * u - Math.cos(place.rot) * hop;
      return { ...pose(s.floor, x, z, place.rot, clip, since, true), anchor: place.anchor, into: { x: place.x, z: place.z, share: u } };
    }

    const place = a.place;
    const last = plan[plan.length - 1];
    // The wave is over: gone home.
    if (!place) a.inside = false;
    if (!a.inside || !place) return null;
    let clip = goal.clip;
    // No chair left: the seated clips would sit in the air.
    if (!place.seated && (goal.kind === 'sit' || goal.kind === 'break' || goal.kind === 'meet')) clip = goal.kind === 'break' ? 'drink_tea' : 'think';
    const since = last ? t - last.t1 : t + offset;
    const out = pose(place.floor, place.x, place.z, place.rot, clip, clip === 'done_jump' ? since : since + offset);
    if (place.seated) out.anchor = place.anchor;
    return out;
  }
}

/** Where to stand before sitting on soft furniture: the nearest free floor in front or beside, never behind. */
function softSpot(info: FloorInfo, x: number, z: number, rot: number): Point | null {
  let best: Point | null = null;
  let nearest = 1.05;
  for (const turned of [0, Math.PI / 2, -Math.PI / 2]) {
    for (const reach of [HOP, 0.7, 0.95]) {
      const next = standable(info, x + Math.sin(rot + turned) * reach, z + Math.cos(rot + turned) * reach);
      const [dx, dz] = [next[0] - x, next[1] - z];
      const distance = Math.hypot(dx, dz);
      // `standable` gives the point back when there is no floor near it.
      const free = info.reached[cellOf(info.nav.grid, next[0], next[1])];
      if (free && distance < nearest && dx * Math.sin(rot) + dz * Math.cos(rot) > -0.15) [best, nearest] = [next, distance];
    }
  }
  return best;
}

const sameSeat = (a: Place, b: Place): boolean => a.seated && b.seated && a.floor === b.floor && Math.hypot(a.x - b.x, a.z - b.z) < 0.01;
