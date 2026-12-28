import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { catalogFromManifest } from '../src/office/catalog.ts';
import { generateOffice } from '../src/office/generate.ts';
import { wallsOf } from '../src/office/geometry.ts';
import { ensureSeats } from '../src/office/grow.ts';
import { LAYOUTS } from '../src/office/layouts.ts';
import { navOf } from '../src/office/nav.ts';
import { LINES, TALKS } from '../web/children-lines.ts';
import { Children, type Kids, type KidsInput, MOST, ODDS, type Parent, ROLL_EVERY, STAY } from '../web/children.ts';
import { crosses, Critters } from '../web/critters.ts';

const catalog = catalogFromManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../assets/models/manifest.json'), 'utf8')));
const office = ensureSeats(
  generateOffice({ seed: 2, layout: LAYOUTS[2]!.id, style: 'industrial_loft' }, catalog),
  [{ id: 't', members: Array.from({ length: 5 }, (_, i) => ({ id: `a${i}`, role: i ? 'subagent' as const : 'lead' as const })) }],
  catalog,
);
const providers = ['anthropic', 'openai', 'google', 'opencode', 'cursor'] as const;
const parents: Parent[] = Object.values(navOf(office.floors[0]!).targets).filter((t) => t.kind === 'desk' && t.approach).slice(0, 5)
  .map((t, i) => ({ id: `a${i}`, provider: providers[i]!, floor: 0, x: t.approach![0], z: t.approach![1], rotation: 0, moving: false, onFire: i === 1, waiting: i === 2 }));

const seeded = (seed: number) => () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const input = (over: Partial<KidsInput> = {}): KidsInput => ({ office, parents, critters: [], giant: null, reduced: false, linger: () => {}, ...over });

/** Runs the office with its critters; `each` sees every step. */
function run(children: Children, seconds: number, each: (kids: Kids, t: number) => void, over: (t: number) => Partial<KidsInput> = () => ({})) {
  const critters = new Critters(office);
  for (let t = 0; t < seconds; t += 0.2) {
    const on = critters.step(t, parents.map((p) => ({ ...p, idle: false })), parents.length).critters;
    each(children.step(t, input({ critters: on, linger: (id, s) => critters.linger(id, s), ...over(t) })), t);
  }
}

describe('dice', () => {
  const arrivals = (chance: number, times: number[]) => {
    const children = new Children(0, { dice: () => chance, random: seeded(4) });
    return times.map((t) => children.step(t, input()).children.length);
  };

  it('rolls every ten minutes, one in three, at most two', () => {
    expect(new Children(0).due(ROLL_EVERY - 1)).toBe(false);
    expect(new Children(0).due(ROLL_EVERY)).toBe(true);
    expect(arrivals(ODDS + 0.01, [600, 1200])).toEqual([0, 0]);
    expect(arrivals(ODDS - 0.01, [600, 700, 1200])).toEqual([1, 1, 2]);
    expect(MOST).toBe(2);
  });

  it('does not make up for rolls missed while the tab slept', () => {
    const children = new Children(0, { dice: () => 0, random: seeded(4) });
    expect(children.step(5000, input()).children.length).toBe(1);
    expect(children.step(5001, input()).children.length).toBe(1);
    expect(children.due(5000 + ROLL_EVERY - 1)).toBe(false);
  });

  it('never has more than two', () => {
    const children = new Children(0, { forced: [0, 1, 2, 3], random: seeded(3) });
    let most = 0;
    run(children, 100, (kids) => (most = Math.max(most, kids.children.length)));
    expect(most).toBe(2);
  });
});

describe('a visit', () => {
  it('takes any agent as parent, never the same one twice, with its body', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed < 60; seed++) {
      const children = new Children(0, { forced: [0, 0], random: seeded(seed * 977) });
      children.step(0, input());
      const [a, b] = children.step(0.1, input()).children;
      expect(a!.parent).not.toBe(b!.parent);
      for (const c of [a!, b!]) expect(c.provider).toBe(parents.find((p) => p.id === c.parent)!.provider);
      seen.add(a!.provider).add(b!.provider);
    }
    expect([...seen].sort()).toEqual([...providers].sort());
  });

  it('lasts fifteen minutes, does many things, never one twice in a row, and crosses no wall', () => {
    const children = new Children(0, { forced: [0, 5], random: seeded(11) });
    const walls = office.floors.map(wallsOf);
    const kinds = new Map<string, string[]>();
    const last = new Map<string, { x: number; z: number; floor: number; seated: boolean }>();
    let gone = 0;
    const says: string[] = [];
    run(children, STAY + 120, (kids, t) => {
      for (const { id, kind } of children.doing()) {
        const list = kinds.get(id) ?? kinds.set(id, []).get(id)!;
        if (list.at(-1) !== kind) list.push(kind);
      }
      for (const c of kids.children) {
        const before = last.get(c.id);
        const seated = c.clip === 'sit_idle' || before?.seated === true;
        if (before && !seated && before.floor === c.floor) {
          expect(walls[c.floor]!.some((w) => crosses([before.x, before.z], [c.x, c.z], [w.x1, w.z1, w.x2, w.z2]))).toBe(false);
        }
        last.set(c.id, { x: c.x, z: c.z, floor: c.floor, seated: c.clip === 'sit_idle' });
      }
      says.push(...kids.says.map((s) => s.text));
      if (kids.children.length) gone = t;
      else if (t > 10) expect(kids.nextMove).toBeNull();
    });
    expect(gone).toBeGreaterThan(STAY);
    expect(gone).toBeLessThan(STAY + 60);
    for (const list of kinds.values()) expect(new Set(list).size).toBeGreaterThan(5);
    expect(says.some((s) => (LINES.answer as readonly string[]).includes(s) || (LINES.answerVisit as readonly string[]).includes(s))).toBe(true);
  });

  it('goes home with its parent', () => {
    const children = new Children(0, { forced: [0], random: seeded(5) });
    let gone = 0;
    run(children, 120, (kids, t) => { if (kids.children.length) gone = t; }, (t) => (t > 30 ? { parents: [] } : {}));
    expect(gone).toBeGreaterThan(30);
    expect(gone).toBeLessThan(60);
  });

  it('only stands and sits with reduced motion, and lets the renderer sleep', () => {
    const children = new Children(0, { forced: [0, 1], random: seeded(9) });
    run(children, 300, (kids, t) => {
      for (const c of kids.children) expect(c.moving).toBe(false);
      for (const { kind } of children.doing()) expect(['in', 'parent', 'screen', 'sofa', 'rug', 'talk']).toContain(kind);
      if (kids.children.length) expect(kids.nextMove).toBeGreaterThanOrEqual(t);
    }, () => ({ reduced: true }));
  });
});

describe('two children', () => {
  const together = (seed: number, leave: boolean) => {
    const children = new Children(0, { forced: [0, 1], tag: true, random: seeded(seed) });
    const games = new Set<string>();
    let caught = 0;
    let dropped = '';
    run(children, 900, (kids) => {
      const doing = children.doing();
      const playing = doing.filter((c) => c.kind === 'tag' || c.kind === 'talk');
      if (playing.length) {
        // Both or neither, in the same game.
        expect(playing.length).toBe(2);
        expect(playing[0]!.kind).toBe(playing[1]!.kind);
        games.add(playing[0]!.kind);
        if (leave) dropped ||= playing[0]!.parent;
      }
      caught += kids.says.filter((s) => (LINES.tag as readonly string[]).includes(s.text)).length;
    }, () => ({ parents: parents.filter((p) => p.id !== dropped) }));
    return { games, caught };
  };

  it('play tag and talk, beginning and ending together', () => {
    const games = new Set<string>();
    let caught = 0;
    for (const seed of [1, 2, 3, 4]) {
      const result = together(seed, false);
      result.games.forEach((g) => games.add(g));
      caught += result.caught;
    }
    expect(games).toEqual(new Set(['tag', 'talk']));
    // Frames with a fresh catch on screen: several catches, not one lucky one.
    expect(caught).toBeGreaterThan(60);
  });

  it('end the game together when one has to leave', () => {
    expect(together(1, true).games.size).toBeGreaterThan(0);
  });
});

it('has many short lines, each once', () => {
  const lines = Object.values(LINES).flat();
  expect(lines.length).toBeGreaterThanOrEqual(85);
  expect(new Set(lines).size).toBe(lines.length);
  for (const line of [...lines, ...TALKS.flat()]) expect(line.length).toBeLessThanOrEqual(40);
});
