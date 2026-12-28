import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { catalogFromManifest } from '../src/office/catalog.ts';
import { generateOffice } from '../src/office/generate.ts';
import { boxOfItem, isSolid } from '../src/office/geometry.ts';
import { ensureSeats } from '../src/office/grow.ts';
import { seatTarget } from '../src/office/nav.ts';
import type { Office } from '../src/office/schema.ts';
import type { AgentState } from '../src/shared/states.ts';
import { Choreography, hopOf, MAX_SPEED, SPOT_GAP, type ChoreoAgent, type ChoreoPose } from '../web/choreography.ts';
import { besideChair } from '../web/office-scene.ts';

const catalog = catalogFromManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../assets/models/manifest.json'), 'utf8')));
const ids = (n: number): string[] => Array.from({ length: n }, (_, i) => `a${i}`);
const offices = new Map<string, Office>();
function officeOf(layout: string, n = 8): Office {
  let office = offices.get(`${layout}/${n}`);
  if (!office) {
    offices.set(`${layout}/${n}`, (office = ensureSeats(
      generateOffice({ seed: 7, layout, style: 'industrial_loft' }, catalog),
      [{ id: 't', members: ids(n).map((id, i) => ({ id, role: i ? 'subagent' as const : 'lead' as const })) }],
      catalog,
    )));
  }
  return office;
}
const team = (n: number, state: AgentState | ((i: number) => AgentState)): ChoreoAgent[] =>
  // Idle for long already, so that a break starts at once.
  ids(n).map((id, i) => ({ id, role: i ? 'subagent' : 'lead', state: typeof state === 'function' ? state(i) : state, idleSince: -1000 }));

/** Where the body is drawn: the sit clips add their own hop. */
const body = (p: ChoreoPose): [number, number] => [
  p.x + Math.sin(p.rotation) * hopOf(p.clip, p.phase),
  p.z + Math.cos(p.rotation) * hopOf(p.clip, p.phase),
];

const insideSolid = (office: Office, p: ChoreoPose): string | null => {
  for (const item of office.floors[p.floor]!.items.filter(isSolid)) {
    const box = boxOfItem(item);
    const a = (box.rot * Math.PI) / 180;
    const dx = p.x - box.x;
    const dz = p.z - box.z;
    if (Math.abs(dx * Math.cos(a) - dz * Math.sin(a)) < box.w / 2 - 0.02 && Math.abs(dx * Math.sin(a) + dz * Math.cos(a)) < box.d / 2 - 0.02) return item.name;
  }
  return null;
};

const DT = 0.1;

/** Steps the time and checks every step for jumps and walking through furniture. */
function run(c: Choreography, office: Office, from: number, to: number, last = new Map<string, ChoreoPose>()): ChoreoPose[] {
  let poses: ChoreoPose[] = [];
  for (let t = from; t <= to; t += DT) {
    poses = c.poses(t);
    for (const p of poses) {
      const before = last.get(p.id);
      if (before && before.floor === p.floor) {
        const [ax, az] = body(before);
        const [bx, bz] = body(p);
        const moved = Math.hypot(bx - ax, bz - az);
        // No step, walking or sitting down, is faster than the fastest walk.
        expect(moved, `${p.id} ${before.clip}>${p.clip} at ${t.toFixed(1)}`).toBeLessThanOrEqual(MAX_SPEED * DT + 0.05);
      }
      if (p.clip === 'walk' || p.clip === 'report_walk') expect(insideSolid(office, p), `${p.id} at ${t.toFixed(1)}`).toBeNull();
      last.set(p.id, p);
    }
  }
  return poses;
}

function expectApart(poses: ChoreoPose[]): void {
  for (const [i, a] of poses.entries()) {
    for (const b of poses.slice(i + 1)) {
      if (a.floor === b.floor) expect(Math.hypot(a.x - b.x, a.z - b.z), `${a.id} ${b.id}`).toBeGreaterThanOrEqual(SPOT_GAP - 0.01);
    }
  }
}

const open = (office: Office, agents: ChoreoAgent[], seed = 1, reducedMotion = false): Choreography => {
  const c = new Choreography({ seed, reducedMotion });
  c.setOffice(office, 'p');
  c.update(agents, 0);
  return c;
};

describe('choreography', () => {
  it('has everybody in place when the page opens, and sleeps while all sit', () => {
    const office = officeOf('brick_loft_island');
    const c = open(office, team(8, 'coding'));
    const poses = c.poses(0);
    expect(poses).toHaveLength(8);
    expect(poses.every((p) => !p.moving && p.clip === 'code' && p.anchor)).toBe(true);
    expect(c.nextMove(0)).toBeNull();
    expectApart(poses);
  });

  it.each(['brick_loft_island', 'garden_u_shape', 'waterfront_two_storey', 'round_core', 'split_level_two_storey'])(
    'walks without jumps through a working day in %s', (layout) => {
      const office = officeOf(layout, 12);
      const c = open(office, team(12, 'coding'));
      const last = new Map<string, ChoreoPose>();
      run(c, office, 0, 1, last);
      c.update(team(12, 'idle'), 1);
      const away = run(c, office, 1, 90, last);
      expect(away.every((p) => !p.moving && (p.clip === 'sit_idle' || p.clip === 'drink_tea'))).toBe(true);
      expectApart(away);
      expect(c.nextMove(90)).toBeNull();

      c.update(team(12, (i) => (i ? 'idle' : 'assigning')), 90);
      const meeting = run(c, office, 90, 150, last);
      expect(meeting.find((p) => p.id === 'a0')!.clip).toBe('assign_talk');
      expect(meeting.filter((p) => p.clip === 'meeting_listen' || p.clip === 'think')).toHaveLength(11);
      expectApart(meeting);

      c.update(team(12, (i) => (i === 0 ? 'thinking' : i < 3 ? 'reporting' : i === 3 ? 'waiting_for_user' : 'writing')), 150);
      const busy = run(c, office, 150, 210, last);
      expect(busy.map((p) => p.clip)).toEqual(['think', 'report_talk', 'report_talk', 'wait_user', ...Array(8).fill('write')]);
      const lead = busy[0]!;
      for (const p of busy.slice(1, 3)) {
        expect(p.floor).toBe(lead.floor);
        expect(Math.hypot(p.x - lead.x, p.z - lead.z)).toBeLessThan(2.6);
      }
      expectApart(busy);

      c.update(team(12, 'home'), 210);
      expect(run(c, office, 210, 290, last)).toEqual([]);
      expect(c.nextMove(290)).toBeNull();

      c.update(team(12, 'coding'), 290);
      const back = run(c, office, 290, 370, last);
      expect(back).toHaveLength(12);
      expect(back.every((p) => p.clip === 'code' && !p.moving)).toBe(true);
    }, 30_000,
  );

  it('stands beside its chair, not behind it', () => {
    const office = officeOf('brick_loft_island');
    const c = open(office, team(8, 'coding'));
    const seated = c.poses(0);
    c.update(team(8, 'waiting_for_user'), 1);
    const up = run(c, office, 1, 12);
    for (const [i, p] of up.entries()) {
      const seat = seated[i]!;
      const beside = besideChair(office.floors[0]!, seatTarget(office, p.id)!.target);
      if (beside) expect([p.x, p.z]).toEqual(beside);
      expect(p.rotation).toBeCloseTo(seat.rotation);
    }
    c.update(team(8, 'coding'), 12);
    expect(run(c, office, 12, 24).map((p) => [p.x, p.z])).toEqual(seated.map((p) => [p.x, p.z]));
  });

  it('uses the stairs between floors', () => {
    const office = officeOf('waterfront_two_storey', 30);
    expect(office.floors).toHaveLength(2);
    const up = ids(30).findIndex((id) => office.seats[id]!.floor === 1);
    const c = open(office, team(30, 'home'));
    expect(c.poses(0)).toEqual([]);
    c.update(team(30, (i) => (i === up ? 'coding' : 'home')), 1);
    const floors = new Set<number>();
    let poses: ChoreoPose[] = [];
    for (let t = 1; t < 60; t += DT) {
      poses = c.poses(t);
      for (const p of poses) floors.add(p.floor);
    }
    expect([...floors]).toEqual([0, 1]);
    expect(poses[0]).toMatchObject({ floor: 1, clip: 'code', moving: false });
  });

  it('re-plans from where it is, and does not chase a flickering state', () => {
    const office = officeOf('brick_loft_island');
    const c = open(office, team(8, 'coding'));
    const last = new Map<string, ChoreoPose>();
    c.update(team(8, 'idle'), 1);
    // Flickers for a few seconds: nobody gets up.
    for (let t = 1; t < 10; t += 1) {
      c.update(team(8, t % 2 ? 'thinking' : 'coding'), t);
      expect(run(c, office, t, t + 0.9, last).every((p) => !p.moving)).toBe(true);
    }
    // Interrupted at every point of the way, including half way out of the chair.
    let t = 10;
    for (const wait of [3.5, 0.5, 0.7, 3, 6, 25, 33]) {
      c.update(team(8, 'idle'), t);
      run(c, office, t, t + 20 + wait, last);
      t += 20 + wait;
      c.update(team(8, 'coding'), t);
      run(c, office, t, t + wait, last);
      t += wait;
    }
    expect(run(c, office, t, t + 60, last).every((p) => p.clip === 'code' && !p.moving)).toBe(true);
  });

  it('tells when something moves next', () => {
    const office = officeOf('brick_loft_island');
    const c = open(office, team(8, 'coding'));
    c.update(team(8, (i) => (i === 1 ? 'waiting_for_user' : 'coding')), 5);
    expect(c.nextMove(5)).toBe(6);
    c.poses(6);
    expect(c.nextMove(6.1)).toBe(6.1);
    run(c, office, 6.1, 12);
    expect(c.nextMove(12)).toBeNull();
    c.update(team(8, (i) => (i === 1 ? 'waiting_for_user' : i === 2 ? 'idle' : 'coding')).map((a) => ({ ...a, idleSince: 12 })), 12);
    c.poses(12);
    const next = c.nextMove(12)!;
    expect(next).toBeGreaterThanOrEqual(312);
    expect(next).toBeLessThan(332);
  });

  it('opens with those idle for 7 minutes in the lobby and those idle for 2 at their desk', () => {
    const office = officeOf('brick_loft_island');
    const c = open(office, team(8, 'idle').map((a, i) => ({ ...a, idleSince: i % 2 ? -420 : -120 })));
    const poses = c.poses(0);
    const desks = open(office, team(8, 'coding')).poses(0);
    for (const [i, p] of poses.entries()) {
      expect(p.moving).toBe(false);
      expect(Math.hypot(p.x - desks[i]!.x, p.z - desks[i]!.z) < 0.01, p.id).toBe(i % 2 === 0);
    }
    // Those at the desk leave when their 5 minutes are up, not all at once.
    const leaving = new Set<number>();
    for (let t = 1; t < 220; t += DT) {
      for (const p of c.poses(t)) if (p.clip === 'stand_up' && p.phase < DT) leaving.add(Math.round(t));
    }
    expect(Math.min(...leaving)).toBeGreaterThanOrEqual(180);
    expect(Math.max(...leaving)).toBeLessThanOrEqual(204);
    expect(leaving.size).toBeGreaterThan(1);
  });

  it('walks out an agent that is no longer reported, then forgets it', () => {
    const office = officeOf('brick_loft_island');
    const c = open(office, team(8, 'coding'));
    c.update(team(7, 'coding'), 1);
    const last = new Map<string, ChoreoPose>();
    expect(run(c, office, 1, 3, last)).toHaveLength(8);
    expect(run(c, office, 3, 60, last)).toHaveLength(7);
    c.update(team(7, 'coding'), 60);
    expect(c.has('a7')).toBe(false);
  });

  it('lets in an agent whose desk arrives after it', () => {
    const small = officeOf('brick_loft_island');
    const c = open(small, team(9, 'coding'));
    expect(c.poses(0)).toHaveLength(8);
    const grown = ensureSeats(small, [{ id: 't', members: ids(9).map((id, i) => ({ id, role: i ? 'subagent' as const : 'lead' as const })) }], catalog);
    c.setOffice(grown, 'p');
    const last = new Map<string, ChoreoPose>();
    run(c, grown, 1, 60, last);
    expect(last.get('a8')).toMatchObject({ clip: 'code', moving: false });
  });

  it('does not walk with reduced motion', () => {
    const office = officeOf('brick_loft_island');
    const c = open(office, team(8, 'coding'), 1, true);
    c.update(team(8, 'idle'), 1);
    for (let t = 1; t < 60; t += 1) expect(c.poses(t).every((p) => !p.moving)).toBe(true);
    expect(c.poses(60).every((p) => p.clip === 'sit_idle' || p.clip === 'drink_tea')).toBe(true);
    c.update(team(8, 'home'), 60);
    c.poses(64);
    expect(c.poses(64)).toEqual([]);
  });

  it('gives the same day for the same seed, and places everybody anew in a new office', () => {
    const office = officeOf('brick_loft_island');
    const day = (seed: number): ChoreoPose[][] => {
      const c = open(office, team(8, 'coding'), seed);
      c.update(team(8, 'idle'), 1);
      return Array.from({ length: 80 }, (_, i) => c.poses(1 + i * 0.5));
    };
    expect(day(3)).toEqual(day(3));
    expect(day(4)).not.toEqual(day(3));
    const c = open(office, team(8, 'coding'));
    c.setOffice(officeOf('garden_u_shape'), 'other');
    c.update(team(8, 'coding'), 100);
    expect(c.poses(100).every((p) => !p.moving && p.anchor)).toBe(true);
  });

  it('costs little for 30 agents', () => {
    const office = officeOf('waterfront_two_storey', 30);
    const c = open(office, team(30, 'coding'));
    c.update(team(30, 'idle'), 1);
    let calls = 0;
    let worst = 0;
    const start = performance.now();
    for (let t = 1; t < 90; t += 1 / 30, calls++) {
      const before = performance.now();
      c.poses(t);
      worst = Math.max(worst, performance.now() - before);
    }
    const average = (performance.now() - start) / calls;
    console.log(`choreography: ${average.toFixed(3)} ms per call, worst ${worst.toFixed(1)} ms`);
    // Loose: the machine may be busy.
    expect(average).toBeLessThan(1);
  });
});

it('sends an agent on hold to the lobby after a few seconds, and back to its desk when it works', () => {
  const office = officeOf('brick_loft_island');
  const c = new Choreography({ seed: 1 });
  c.setOffice(office);
  c.update(team(3, 'coding'), 0);
  const desk = c.poses(0).find((p) => p.id === 'a1')!;
  c.update(team(3, (i) => (i === 1 ? 'waiting_command' : 'coding')), 1);
  const run = (from: number): ChoreoPose => {
    let pose = desk;
    for (let t = from; t < from + 40; t += 0.25) pose = c.poses(t).find((p) => p.id === 'a1')!;
    return pose;
  };
  const sofa = run(1);
  expect([sofa.clip, sofa.moving]).toEqual(['sit_idle', false]);
  expect(Math.hypot(sofa.x - desk.x, sofa.z - desk.z)).toBeGreaterThan(1);
  c.update(team(3, 'coding'), 50);
  const back = run(50);
  expect([back.clip, back.x, back.z]).toEqual(['code', desk.x, desk.z]);
});
