import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { catalogFromManifest } from '../src/office/catalog.ts';
import { generateOffice } from '../src/office/generate.ts';
import { wallsOf } from '../src/office/geometry.ts';
import { ensureSeats } from '../src/office/grow.ts';
import { LAYOUTS } from '../src/office/layouts.ts';
import type { Office } from '../src/office/schema.ts';
import { cellOf, floorsOf } from '../web/choreography-floor.ts';
import { crosses, type Critter, Critters, GIANT_SCALE, GIANT_SECONDS } from '../web/critters.ts';
import { parseSettings } from '../web/settings.ts';
import { bubbleSpot, ClickCount } from '../web/surprises.ts';

const catalog = catalogFromManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../assets/models/manifest.json'), 'utf8')));
const officeOf = (seed: number): Office =>
  ensureSeats(
    generateOffice({ seed, layout: LAYOUTS[seed % LAYOUTS.length]!.id, style: 'industrial_loft' }, catalog),
    [{ id: 't', members: Array.from({ length: 5 }, (_, i) => ({ id: `a${i}`, role: i ? 'subagent' as const : 'lead' as const })) }],
    catalog,
  );
const office = officeOf(2);

/** Stepped like the page does; checks walls and walkable floor all the way. */
function crossesWall(o: Office, a: { floor: number; x: number; z: number }, b: { floor: number; x: number; z: number }): boolean {
  return a.floor === b.floor && wallsOf(o.floors[a.floor]!).some((w) => crosses([a.x, a.z], [b.x, b.z], [w.x1, w.z1, w.x2, w.z2]));
}

describe('click count', () => {
  it('fires on the tenth quick click on the same mascot', () => {
    const c = new ClickCount();
    for (let i = 0; i < 9; i++) expect(c.add('m', i * 0.9)).toBe(false);
    expect(c.add('m', 8.1)).toBe(true);
    expect(c.add('m', 8.2)).toBe(false);
  });
  it('starts over after a pause or another mascot', () => {
    const c = new ClickCount();
    for (let i = 0; i < 9; i++) c.add('m', i * 0.5);
    expect(c.add('m', 6)).toBe(false);
    for (let i = 0; i < 8; i++) c.add('m', 6 + i * 0.1);
    expect(c.add('n', 7)).toBe(false);
    expect(c.add('m', 7.1)).toBe(false);
  });
});

describe('giant mascot', () => {
  const start = () => {
    const critters = new Critters(office);
    critters.step(0, [], 3);
    return critters;
  };
  const mascot = (list: Critter[]) => list.find((c) => c.kind === 'mascot')!;

  it('grows, races over free floor without crossing walls, and ends in time', () => {
    const critters = start();
    expect(critters.giant('cat:0', 1)).toBe(false);
    expect(critters.giant('mascot:0', 1)).toBe(true);
    expect(critters.giant('mascot:0', 1)).toBe(false);
    const infos = floorsOf(office);
    let last = mascot(critters.step(1, [], 3).critters);
    let run = 0;
    let top = 0;
    for (let t = 1.05; t < GIANT_SECONDS; t += 0.05) {
      const m = mascot(critters.step(t, [], 3).critters);
      expect(crossesWall(office, last, m)).toBe(false);
      // A straight stretch may clip the corner of a cell.
      expect([[0, 0], [0.1, 0], [-0.1, 0], [0, 0.1], [0, -0.1]].some(([dx, dz]) =>
        infos[m.floor]!.reached[cellOf(infos[m.floor]!.nav.grid, m.x + dx!, m.z + dz!)])).toBe(true);
      run += Math.hypot(m.x - last.x, m.z - last.z);
      top = Math.max(top, m.scale ?? 1);
      last = m;
    }
    expect(top).toBe(GIANT_SCALE);
    expect(run).toBeGreaterThan(GIANT_SECONDS);
    const after = critters.step(GIANT_SECONDS + 2, [], 3);
    expect(critters.giantId).toBeNull();
    expect(mascot(after.critters).scale).toBeUndefined();
  });

  it('ends on a changed office and on reduced motion, and the renderer may sleep', () => {
    const critters = start();
    critters.giant('mascot:0', 1);
    critters.setOffice(officeOf(3));
    expect(critters.giantId).toBeNull();
    critters.giant('mascot:0', 2);
    critters.setReducedMotion(true);
    expect(critters.giantId).toBeNull();
    expect(critters.giant('mascot:0', 3)).toBe(false);
    expect(critters.step(4, [], 3).nextMove).toBeNull();
  });
});

it('keeps the bubble off the labels, or hides it', () => {
  const stage = { width: 800, height: 600 };
  const spot = bubbleSpot({ x: 400, y: 300 }, 100, 24, [[340, 260, 460, 300]], stage)!;
  expect(spot.x >= 460 || spot.x + 100 <= 340 || spot.y + 24 <= 260 || spot.y >= 300).toBe(true);
  expect(bubbleSpot({ x: 400, y: 300 }, 100, 24, [[0, 0, 800, 600]], stage)).toBeNull();
});

it('stores the surprises setting', () => {
  expect(parseSettings('{"surprises":false}')).toEqual({ surprises: false });
});
