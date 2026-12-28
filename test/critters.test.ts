import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { catalogFromManifest } from '../src/office/catalog.ts';
import { generateOffice } from '../src/office/generate.ts';
import { boxOfItem, isSolid } from '../src/office/geometry.ts';
import { ensureSeats } from '../src/office/grow.ts';
import { LAYOUTS } from '../src/office/layouts.ts';
import { navOf } from '../src/office/nav.ts';
import type { Floor, Item, Office } from '../src/office/schema.ts';
import { CAT_SPEED, catsFor, COATS, Critters, inBox, mascotsFor, type Critter, type CritterAgent } from '../web/critters.ts';

const catalog = catalogFromManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../assets/models/manifest.json'), 'utf8')));
const officeOf = (seed: number, members: number): Office =>
  ensureSeats(
    generateOffice({ seed, layout: LAYOUTS[seed % LAYOUTS.length]!.id, style: 'industrial_loft' }, catalog),
    [{ id: 't', members: Array.from({ length: members }, (_, i) => ({ id: `a${i}`, role: i ? 'subagent' as const : 'lead' as const })) }],
    catalog,
  );
const offices = [officeOf(1, 4), officeOf(2, 8), officeOf(3, 12)];
const twoFloors = officeOf(4, 60);

/** On every floor, agents at desks and idle ones in the lounge. */
const agentsOf = (office: Office): CritterAgent[] =>
  office.floors.flatMap((floor, level) => {
    const targets = Object.values(navOf(floor).targets).filter((t) => t.approach);
    return [...targets.filter((t) => t.kind === 'desk').slice(0, 4), ...targets.filter((t) => t.kind === 'lounge').slice(0, 2)]
      .map((t, i) => ({ id: `${level}-${i}`, floor: level, x: t.x, z: t.z, idle: t.kind === 'lounge' }));
  });

const solids = new WeakMap<Floor, Item[]>();
const solidOf = (floor: Floor): Item[] => solids.get(floor) ?? solids.set(floor, floor.items.filter(isSolid)).get(floor)!;

const insideSolid = (office: Office, c: Critter): string | null =>
  solidOf(office.floors[c.floor]!).find((item) => inBox(boxOfItem(item), c.x, c.z, -0.02))?.name ?? null;

const onPerch = (critters: Critters, c: Critter): boolean =>
  critters.perches(c.floor).some((p) => p.height === c.ground && p.points.some(([x, z]) => Math.hypot(x - c.x, z - c.z) < 0.13));

const DT = 0.1;

function simulate(office: Office, seconds: number, options = {}, agents = agentsOf(office), present?: number) {
  const critters = new Critters(office, options);
  const last = new Map<string, Critter>();
  const clips = new Set<string>();
  const floors = new Map<string, Set<number>>();
  const moving = { cat: [0, 0], mascot: [0, 0] };
  let near = 0;
  let resting = 0;
  let landings = 0;
  const problems: string[] = [];
  for (let t = 100; t < 100 + seconds; t += DT) {
    const { critters: now, nextMove } = critters.step(t, agents, present);
    if (!now.some((c) => c.moving) && nextMove !== null && nextMove < t) problems.push('nextMove in the past');
    for (const c of now) {
      clips.add(c.clip);
      floors.set(c.id, (floors.get(c.id) ?? new Set()).add(c.floor));
      moving[c.kind][0]! += Number(c.moving);
      moving[c.kind][1]!++;
      if (c.kind === 'cat' && !c.moving) {
        resting++;
        near += Number(agents.some((a) => a.floor === c.floor && Math.hypot(a.x - c.x, a.z - c.z) < 1.5));
      }
      const before = last.get(c.id);
      if (before && before.floor === c.floor) {
        const jumping = c.clip === 'jump' || before.clip === 'jump';
        const limit = c.kind === 'cat' ? CAT_SPEED * DT + 0.02 : jumping ? 0.6 : 0.17;
        const moved = Math.hypot(c.x - before.x, c.y - before.y, c.z - before.z);
        if (moved > limit) problems.push(`${c.id} moves ${moved.toFixed(2)} ${before.clip}>${c.clip} at ${t.toFixed(1)}`);
      }
      if (c.clip !== 'jump') {
        if (c.ground > 0 && !onPerch(critters, c)) problems.push(`${c.id} off its perch (${c.clip}) at ${t.toFixed(1)}`);
        const solid = c.ground > 0 || (before && before.x === c.x && before.z === c.z) ? null : insideSolid(office, c);
        if (solid) problems.push(`${c.id} inside ${solid} (${c.clip}) at ${t.toFixed(1)}`);
      }
      if (before?.clip === 'jump' && c.clip !== 'jump' && c.ground > 0) landings++;
      last.set(c.id, c);
    }
  }
  const share = (kind: 'cat' | 'mascot'): number => moving[kind][0]! / moving[kind][1]!;
  return { critters, last: [...last.values()], clips, floors, share, near: near / resting, landings, problems };
}

const kinds = (list: readonly Critter[], kind: Critter['kind']): Critter[] => list.filter((c) => c.kind === kind);

describe('critters', { timeout: 120_000 }, () => {
  it('has the numbers of the owner', () => {
    expect([0, 1, 3, 4, 6, 7, 9, 10, 11, 80].map(catsFor)).toEqual([2, 2, 2, 3, 3, 4, 4, 5, 5, 5]);
    expect([0, 10, 11, 80].map(mascotsFor)).toEqual([1, 1, 2, 2]);
  });

  it('keeps cats calm and near agents, mascots lively, nobody inside anything', () => {
    for (const office of offices) {
      const run = simulate(office, 900);
      expect(run.problems.slice(0, 5)).toEqual([]);
      expect(run.share('cat')).toBeLessThan(0.3);
      expect(run.share('mascot')).toBeGreaterThan(0.4);
      expect(run.near).toBeGreaterThan(0.8);
      expect(run.landings).toBeGreaterThan(3);
      for (const clip of ['walk', 'jump', 'land', 'hop', 'spin', 'somersault', 'cat_walk', 'cat_sleep', 'cat_stretch']) expect(run.clips, clip).toContain(clip);
    }
  });

  it('gives the cats of an office different coats', () => {
    const run = simulate(offices[2]!, 1, {}, agentsOf(offices[2]!), 12);
    const coats = kinds(run.last, 'cat').map((c) => c.coat);
    expect(coats).toHaveLength(COATS.length);
    expect(new Set(coats).size).toBe(COATS.length);
  });

  it('lets new ones in through the entrance and never takes one away', () => {
    const office = offices[1]!;
    const critters = new Critters(office);
    const agents = agentsOf(office);
    expect(critters.step(0, agents, 3).critters).toHaveLength(3);
    const door = navOf(office.floors[0]!).targets.entrance!.approach!;
    const grown = critters.step(1, agents, 11).critters;
    expect(kinds(grown, 'cat')).toHaveLength(5);
    expect(kinds(grown, 'mascot')).toHaveLength(2);
    for (const c of grown.filter((c) => !['cat:0', 'cat:1', 'mascot:0'].includes(c.id))) {
      expect(Math.hypot(c.x - door[0], c.z - door[1]), c.id).toBeLessThan(0.2);
      expect(c.moving).toBe(true);
    }
    expect(critters.step(2, agents, 1).critters).toHaveLength(7);
  });

  it('spreads over two floors, with a cat wherever agents are', () => {
    expect(twoFloors.floors.length).toBe(2);
    const run = simulate(twoFloors, 900, {}, agentsOf(twoFloors), 60);
    expect(run.problems.slice(0, 5)).toEqual([]);
    const first = new Critters(twoFloors).step(0, agentsOf(twoFloors), 60).critters;
    for (const kind of ['cat', 'mascot'] as const) expect(new Set(kinds(first, kind).map((c) => c.floor)).size).toBe(2);
    // Mascots come and go by the stairs; the cats stay wherever agents are.
    expect(new Set(kinds(run.last, 'cat').map((c) => c.floor)).size).toBe(2);
    expect([...run.floors].some(([id, floors]) => id.startsWith('mascot') && floors.size === 2)).toBe(true);
  });

  it('is deterministic', () => {
    expect(simulate(offices[0]!, 120).last).toEqual(simulate(offices[0]!, 120).last);
    expect(simulate(offices[0]!, 120, { seed: 99 }).last).not.toEqual(simulate(offices[0]!, 120).last);
  });

  it('somersaults and purrs when poked, then carries on', () => {
    const critters = new Critters(offices[0]!);
    critters.step(0, []);
    expect(critters.poke('mascot:0', 1)).toBe('mascot');
    expect(critters.poke('cat:0', 1)).toBe('cat');
    expect(critters.poke('nobody', 1)).toBeNull();
    const during = critters.step(1.4, []);
    expect(during.critters.find((c) => c.id === 'mascot:0')).toMatchObject({ clip: 'somersault', phase: expect.closeTo(0.5), moving: true });
    expect(during.critters.find((c) => c.id === 'cat:0')).toMatchObject({ clip: 'purr', moving: true });
    expect(during.nextMove).toBe(1.4);
    const after = critters.step(4.5, []).critters;
    expect(after.find((c) => c.id === 'cat:0')!.clip).not.toBe('purr');
  });

  it('stays put on the floor with reduced motion', () => {
    const run = simulate(offices[1]!, 300, { reducedMotion: true });
    expect(run.share('cat') + run.share('mascot')).toBe(0);
    run.critters.poke('mascot:0', 500);
    const { critters, nextMove } = run.critters.step(500, agentsOf(offices[1]!));
    expect(nextMove).toBeNull();
    expect(critters.map((c) => [c.x, c.z, c.ground])).toEqual(run.last.map((c) => [c.x, c.z, 0]));
  });

  it('is cheap', () => {
    const critters = new Critters(twoFloors);
    const agents = agentsOf(twoFloors);
    critters.step(0, agents, 60);
    const started = performance.now();
    for (let i = 1; i <= 20000; i++) critters.step(i * DT, agents, 60);
    // Loose: the machine may be busy; 0.2 ms per call is the aim.
    expect((performance.now() - started) / 20000).toBeLessThan(0.3);
  });
});
