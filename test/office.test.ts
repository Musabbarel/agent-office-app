import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { movedIn, problemsIn } from '../src/office/check.ts';
import * as C from '../src/office/config.ts';
import { generateOffice, upperPlan } from '../src/office/generate.ts';
import { catalogFromManifest, DEFAULT_CATALOG, pieceOf, styleIsReal } from '../src/office/catalog.ts';
import { desksIn, ensureSeats, type Team } from '../src/office/grow.ts';
import { LAYOUTS } from '../src/office/layouts.ts';
import { findPath, navOf, seatTarget } from '../src/office/nav.ts';
import type { Office } from '../src/office/schema.ts';
import { chooseCombination, loadOrCreateOffice, readRegistry, saveOffice, type RegistryEntry } from '../src/office/store.ts';
import { put, tempDir } from './helpers.ts';

vi.setConfig({ testTimeout: 60_000 });

const team = (id: string, size: number, lead = false): Team => ({
  id,
  members: Array.from({ length: size }, (_, i) => ({ id: `${id}-${i}`, role: lead && i === 0 ? 'lead' : 'subagent' })),
});
const rooms = (office: Office, level = 0) => office.floors[level]!.zones.filter((z) => z.kind === 'team');
const loft = () => generateOffice({ seed: 5, layout: 'brick_loft_island' });

describe('generator', () => {
  it('gives the same office for the same seed and another for another seed', () => {
    expect(generateOffice({ seed: 42 })).toEqual(generateOffice({ seed: 42 }));
    expect(generateOffice({ seed: 42 })).not.toEqual(generateOffice({ seed: 43 }));
  });

  it.each(LAYOUTS.map((l) => l.id))('%s starts without problems', (layout) => {
    const office = generateOffice({ seed: 11, layout });
    expect(problemsIn(office)).toEqual([]);
    expect(office.floors).toHaveLength(LAYOUTS.find((l) => l.id === layout)!.storeys);
    for (const room of rooms(office)) expect(desksIn(office.floors[0]!, room)).toHaveLength(C.DESKS_PER_ROOM);
  });

  it('has ten floor plans that differ', () => {
    const plans = LAYOUTS.map((l) => JSON.stringify([l.zones, l.wings]));
    expect(new Set(plans).size).toBe(10);
  });
});

describe('real models', () => {
  const manifest = JSON.parse(readFileSync(join(import.meta.dirname, '../assets/models/manifest.json'), 'utf8'));
  const real = catalogFromManifest(manifest);

  it('lays the manifest over the placeholders', () => {
    const desk = real.filter((c) => c.name === 'furniture/industrial_loft/desk_a');
    expect(desk).toEqual([expect.objectContaining({ real: true, size: [1.814, 0.75, 0.9] })]);
    expect(C.STYLES.filter((style) => !styleIsReal(real, style))).toEqual([]);
    // A delivered model replaces its placeholder; what is missing keeps it.
    const partial = catalogFromManifest({ ...manifest, models: manifest.models.filter((m: { name: string }) => !/scandinavian|clocks/.test(m.name)) });
    expect(partial.filter((c) => c.name.startsWith('decor/clocks/')).map((c) => c.real ?? false)).toEqual([false]);
    expect(styleIsReal(partial, 'industrial_loft')).toBe(true);
    expect(styleIsReal(partial, 'scandinavian')).toBe(false);
    expect(catalogFromManifest(null)).toEqual(DEFAULT_CATALOG);
  });

  it('builds and grows the loft with real sizes', () => {
    const office = generateOffice({ seed: 5, layout: 'brick_loft_island', style: 'industrial_loft' }, real);
    expect(office.provisional).toBeUndefined();
    expect(problemsIn(office)).toEqual([]);
    const grown = ensureSeats(office, [team('a', 12, true)], real);
    expect(movedIn(office, grown)).toEqual([]);
    expect(problemsIn(grown)).toEqual([]);
    expect(grown.floors[0]!.items.some((i) => pieceOf(i.name) === 'monitor')).toBe(true);
  });
});

describe('growth', () => {
  it('seats each team in its own room and the first lead in the glass office', () => {
    const office = ensureSeats(loft(), [team('a', 3, true), team('b', 2, true)]);
    const zone = (id: string) => office.seats[id]!.zone;
    expect(zone('a-0')).toContain('lead');
    expect(zone('b-0')).toBe(zone('b-1'));
    expect(zone('a-1')).toBe(zone('a-2'));
    expect(zone('a-1')).not.toBe(zone('b-1'));
  });

  it('keeps seats stable and reuses a departed seat before building a desk', () => {
    const first = ensureSeats(loft(), [team('a', 4)]);
    expect(ensureSeats(first, [team('a', 4)])).toEqual(first);
    const swapped = team('a', 4);
    swapped.members[1] = { id: 'new', role: 'subagent' };
    const next = ensureSeats(first, [swapped]);
    expect(next.seats.new!.desk).toBe(first.seats['a-1']!.desk);
    expect(next.seats['a-0']).toEqual(first.seats['a-0']);
    expect(next.floors[0]!.items).toEqual(first.floors[0]!.items);
  });

  it('adds a desk, grows the room, then opens a second floor, moving nothing', () => {
    let office = loft();
    const members = team('a', 0);
    const seen = new Set<string>();
    for (let i = 0; i < 120 && Object.values(office.seats).every((s) => s.desk !== undefined); i++) {
      members.members.push({ id: `m${i}`, role: 'subagent' });
      const next = ensureSeats(office, [members]);
      expect(movedIn(office, next)).toEqual([]);
      if (next.stage !== office.stage) expect(problemsIn(next)).toEqual([]);
      const [before, after] = [rooms(office), rooms(next)];
      if (i === 4) seen.add(desksIn(next.floors[0]!, after[0]!).length === 5 ? 'fifth desk' : 'no fifth desk');
      if (before[0] && after[0]!.rect.w > before[0].rect.w) seen.add('grew');
      if (after.length > before.length) seen.add('second room');
      if (next.floors.length > office.floors.length) seen.add('second floor');
      office = next;
    }
    expect([...seen]).toEqual(['fifth desk', 'grew', 'second room', 'second floor']);
    // Past two full floors nobody is dropped: they take a break spot.
    const beyond = Object.keys(office.seats).find((id) => office.seats[id]!.desk === undefined)!;
    expect(seatTarget(office, beyond)?.target.approach).toBeTruthy();
    const more = ensureSeats(office, [{ id: 'a', members: [...members.members, ...team('z', 40).members] }]);
    expect(Object.keys(more.seats)).toHaveLength(members.members.length + 40);
    expect(more.floors).toHaveLength(C.MAX_FLOORS);
  }, 180_000);

  it('gives the second floor its own plan, the same look, stairs and a tea kitchen instead of a lead office', () => {
    const office = ensureSeats(loft(), [team('a', 60)]);
    expect(office.floors).toHaveLength(2);
    const upper = office.floors[1]!;
    expect(upper.plan).toBe(upperPlan(office));
    expect(upper.plan).not.toBe(office.floors[0]!.plan);
    const kinds = upper.zones.map((z) => z.kind);
    expect(kinds).toContain('tea');
    expect(kinds).not.toContain('lead');
    expect(upper.entrance).toBeUndefined();
    for (const floor of office.floors) {
      expect(floor.items.filter((i) => i.name.startsWith('architecture/stairs/'))).toHaveLength(1);
      for (const item of floor.items.filter((i) => i.name.startsWith('furniture/'))) expect(item.name).toContain(`/${office.style}/`);
    }
    expect(upper.items.some((i) => pieceOf(i.name) === 'teapot_stove')).toBe(true);
  });
});

describe('who sits where', () => {
  const lead = (id: string, homeSince?: number) => ({ id, role: 'lead' as const, ...(homeSince === undefined ? {} : { homeSince }) });
  const sub = (id: string, homeSince?: number) => ({ id, role: 'subagent' as const, ...(homeSince === undefined ? {} : { homeSince }) });
  const main = (...members: Team['members']): Team[] => [{ id: 'main', members }];

  it('does not grow for thirty short sessions one after another', () => {
    let office = loft();
    const sessions: Team['members'] = [];
    for (let i = 0; i < 30; i++) {
      sessions.forEach((m, at) => (m.homeSince ??= at));
      sessions.push(lead(`s${i}`));
      office = ensureSeats(office, main(...sessions));
      expect(office.seats[`s${i}`]!.desk).toBeDefined();
    }
    expect(office.stage).toBe(loft().stage);
    expect(rooms(office)).toHaveLength(1);
    expect(desksIn(office.floors[0]!, rooms(office)[0]!)).toHaveLength(C.DESKS_PER_ROOM);
  });

  it('seats five leads in one room, the first of them in the glass office', () => {
    const office = ensureSeats(loft(), main(...['a', 'b', 'c', 'd', 'e'].map((id) => lead(id))));
    expect(office.seats.a!.zone).toContain('lead');
    expect(new Set(['b', 'c', 'd', 'e'].map((id) => office.seats[id]!.zone))).toEqual(new Set([rooms(office)[0]!.id]));
  });

  it('frees the glass office when its lead is at home', () => {
    const first = ensureSeats(loft(), main(lead('a')));
    const next = ensureSeats(first, main(lead('a', 1), lead('b')));
    expect(next.seats.b).toEqual(first.seats.a);
    expect(next.seats.a).toBeUndefined();
  });

  it('gives away the desk of the agent longest at home, and seats that one again when it returns', () => {
    const four = main(sub('a'), sub('b'), sub('c'), sub('d'));
    const full = ensureSeats(loft(), four);
    const next = ensureSeats(full, main(sub('a'), sub('b', 200), sub('c', 100), sub('d'), sub('new')));
    expect(next.seats.new!.desk).toBe(full.seats.c!.desk);
    expect(next.seats.b).toEqual(full.seats.b);
    expect(next.floors[0]!.items).toEqual(full.floors[0]!.items);
    const back = ensureSeats(next, main(sub('a'), sub('b'), sub('c'), sub('d'), sub('new')));
    expect(back.seats.c!.desk).toBeDefined();
    expect(back.seats.new).toEqual(next.seats.new);
  });

  it(`fills one room to ${C.ROOM_DESKS} desks before the team gets a second one`, () => {
    const crowd = (count: number) => main(...Array.from({ length: count }, (_, i) => sub(`m${i}`)));
    const one = ensureSeats(loft(), crowd(C.ROOM_DESKS));
    expect(rooms(one)).toHaveLength(1);
    expect(rooms(ensureSeats(one, crowd(C.ROOM_DESKS + 1)))).toHaveLength(2);
  }, 60_000);
});

describe('pathfinding', () => {
  it('walks from the entrance to every target without crossing furniture', () => {
    const office = ensureSeats(loft(), [team('a', 7, true)]);
    const { grid, targets } = navOf(office.floors[0]!);
    for (const [name, target] of Object.entries(targets)) {
      const path = findPath(grid, targets.entrance!.approach!, target.approach!);
      expect(path, name).toBeTruthy();
      for (const [x, z] of path!) expect(grid.free[Math.floor(z / C.CELL) * grid.cols + Math.floor(x / C.CELL)]).toBe(1);
    }
  });
});

describe('store', () => {
  let base: string;
  beforeEach(() => {
    base = tempDir();
    vi.stubEnv('AGENT_OFFICE_HOME', join(base, 'home'));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(base, { recursive: true, force: true });
  });

  const project = (name: string): string => {
    mkdirSync(join(base, name), { recursive: true });
    return join(base, name);
  };
  const officeFile = (dir: string): string => join(dir, '.agent-office', 'office.json');

  it('creates once, ignores itself in git and never regenerates', () => {
    const dir = project('p');
    const office = loadOrCreateOffice(dir);
    const saved = readFileSync(officeFile(dir), 'utf8');
    expect(readFileSync(join(dir, '.agent-office', '.gitignore'), 'utf8')).toBe('*\n');
    expect(loadOrCreateOffice(dir)).toEqual(office);
    expect(readFileSync(officeFile(dir), 'utf8')).toBe(saved);
    expect(readRegistry()).toHaveLength(1);

    const grown = ensureSeats(office, [team('a', 6)]);
    saveOffice(dir, grown);
    expect(loadOrCreateOffice(dir)).toEqual(grown);
  });

  it.each([
    ['not JSON', '{ nope', /damaged/],
    ['wrong shape', '{"version":1}', /damaged/],
    ['newer', '{"version":2}', /newer/],
  ])('leaves a %s file untouched', (_name, content, message) => {
    const dir = project('p');
    put(join(dir, '.agent-office'), 'office.json', content);
    expect(() => loadOrCreateOffice(dir)).toThrow(message);
    expect(() => saveOffice(dir, loft())).toThrow(message);
    expect(readFileSync(officeFile(dir), 'utf8')).toBe(content);
    expect(readdirSync(join(dir, '.agent-office'))).toEqual(['office.json']);
  });

  it.skipIf(process.platform === 'win32')('refuses a symlinked folder', () => {
    const dir = project('p');
    symlinkSync(project('elsewhere'), join(dir, '.agent-office'));
    expect(() => loadOrCreateOffice(dir)).toThrow(/symbolic link/);
    expect(readdirSync(join(base, 'elsewhere'))).toEqual([]);
  });

  it('rebuilds a placeholder office exactly once when its real models arrive', () => {
    const manifest = JSON.parse(readFileSync(join(import.meta.dirname, '../assets/models/manifest.json'), 'utf8'));
    const dir = project('p');
    const first = { ...generateOffice({ seed: 9, layout: 'brick_loft_island', style: 'industrial_loft' }) };
    expect(first.provisional).toBe(true);
    saveOffice(dir, first);
    expect(loadOrCreateOffice(dir)).toEqual(first);

    const rebuilt = loadOrCreateOffice(dir, catalogFromManifest(manifest));
    expect(rebuilt.provisional).toBeUndefined();
    expect([rebuilt.seed, rebuilt.layout, rebuilt.style, rebuilt.palette]).toEqual([9, first.layout, first.style, first.palette]);
    expect(rebuilt).not.toEqual(first);
    const saved = readFileSync(officeFile(dir), 'utf8');
    expect(loadOrCreateOffice(dir, catalogFromManifest(manifest))).toEqual(rebuilt);
    expect(loadOrCreateOffice(dir)).toEqual(rebuilt);
    expect(readFileSync(officeFile(dir), 'utf8')).toBe(saved);
  });

  it('never repeats a combination and uses layouts and styles evenly', () => {
    const registry: RegistryEntry[] = [];
    for (let i = 0; i < 100; i++) registry.push({ project: `${i}`, seed: i, ...chooseCombination(registry, i) });
    expect(new Set(registry.map((e) => `${e.layout}|${e.style}|${e.palette}`)).size).toBe(100);
    for (const key of ['layout', 'style', 'palette'] as const) {
      const counts = [...new Set(registry.map((e) => e[key]))].map((value) => registry.filter((e) => e[key] === value).length);
      expect(counts).toEqual(Array(10).fill(10));
    }
  });

  it('refuses a damaged registry without touching it', () => {
    put(join(base, 'home'), 'offices.json', 'nope');
    expect(() => loadOrCreateOffice(project('p'))).toThrow(/damaged/);
    expect(readFileSync(join(base, 'home', 'offices.json'), 'utf8')).toBe('nope');
    expect(existsSync(officeFile(join(base, 'p')))).toBe(false);
  });

  it('stays consistent when two processes create offices at once', async () => {
    writeFileSync(join(base, 'create.ts'), `import { loadOrCreateOffice } from ${JSON.stringify(pathToFileURL(join(import.meta.dirname, '../src/office/store.ts')).href)};
for (const dir of process.argv.slice(2)) loadOrCreateOffice(dir);\n`);
    const dirs = ['a', 'b', 'c'].map(project);
    const run = (list: string[]): Promise<number | null> =>
      new Promise((resolve) => spawn(process.execPath, [join(base, 'create.ts'), ...list], { stdio: 'inherit' }).on('exit', resolve));
    expect(await Promise.all([run(dirs), run([...dirs].reverse())])).toEqual([0, 0]);
    const registry = readRegistry();
    expect(registry).toHaveLength(3);
    expect(new Set(registry.map((e) => e.layout)).size).toBe(3);
  }, 60_000);
});
