import { describe, expect, it } from 'vitest';
import { pieceOf } from '../src/office/catalog.ts';
import { spansCross, trophyWall, TROPHY_SHELF } from '../src/office/geometry.ts';
import { generateOffice } from '../src/office/generate.ts';
import { LAYOUTS } from '../src/office/layouts.ts';
import { sceneOf, shelfOn } from '../web/office-scene.ts';

const offices = LAYOUTS.map((l, i) => generateOffice({ layout: l.id, seed: 500 + i }));

describe('trophy shelf', () => {
  it('hangs on free wall, also in offices saved without one', () => {
    for (const office of offices) {
      const floor = office.floors[0]!;
      const saved = { ...floor, items: floor.items.filter((i) => pieceOf(i.name) !== 'trophy_shelf') };
      const spot = trophyWall(saved)!;
      const here = { side: spot.side, from: spot.at - TROPHY_SHELF.width / 2, to: spot.at + TROPHY_SHELF.width / 2 };
      const shelf = shelfOn(saved)!;
      for (const other of saved.items) {
        if (!other.wall || other.parent || spot.hides.includes(other.id) || other.id === shelf.id) continue;
        const centre = other.wall === 'n' ? other.x : other.z;
        expect(spansCross(here, { side: other.wall, from: centre - other.size[0] / 2, to: centre + other.size[0] / 2 })).toBe(false);
      }
      // The saved office itself is untouched.
      expect(saved.items.some((i) => pieceOf(i.name) === 'trophy_shelf')).toBe(false);
    }
  });
});

describe('loose decor', () => {
  it('stands at most twice per room', () => {
    for (const office of offices) {
      for (const floor of office.floors) {
        const count = new Map<string, number>();
        for (const item of floor.items) {
          const piece = pieceOf(item.name);
          if (!['suitcase', 'floor_lamp', 'bin', 'box', 'box_stack', 'backpack'].includes(piece)) continue;
          const key = `${item.zone}/${piece}`;
          count.set(key, (count.get(key) ?? 0) + 1);
        }
        expect(Math.max(0, ...count.values())).toBeLessThanOrEqual(2);
      }
    }
  });
});

describe('stairwell', () => {
  it('has no floor or rug over it', () => {
    let seen = 0;
    for (const office of offices) {
      if (office.floors.length < 2) continue;
      const scene = sceneOf(office, 1, () => ({ placement: ['floor'] }));
      const well = scene.stairwell;
      if (!well) continue;
      seen++;
      for (const item of [...scene.floors!, ...scene.items]) {
        if (!/^(architecture\/floors|decor\/rugs)\//.test(item.name) || (item.y ?? 0) < -1) continue;
        expect(item.x > well.x && item.x < well.x + well.w && item.z > well.z && item.z < well.z + well.d).toBe(false);
      }
    }
    expect(seen).toBeGreaterThan(0);
  });
});
