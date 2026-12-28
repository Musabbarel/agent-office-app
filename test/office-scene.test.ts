import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { catalogFromManifest } from '../src/office/catalog.ts';
import { STYLES } from '../src/office/config.ts';
import { generateOffice } from '../src/office/generate.ts';
import { ensureSeats } from '../src/office/grow.ts';
import { LAYOUTS } from '../src/office/layouts.ts';
import { seatTarget } from '../src/office/nav.ts';
import { deskSpot, poseOf, sceneOf } from '../web/office-scene.ts';
import { parseSettings } from '../web/settings.ts';

vi.setConfig({ testTimeout: 60_000 });

const manifest: { models: { name: string; placement: string[] }[] } = JSON.parse(
  readFileSync(join(import.meta.dirname, '../assets/models/manifest.json'), 'utf8'),
);
const models = new Map(manifest.models.map((m) => [m.name, m]));
const catalog = catalogFromManifest(manifest);
const officeOf = (layout: string, style: string) => ensureSeats(
  generateOffice({ seed: 7, layout, style }, catalog),
  [{ id: 't', members: ['a', 'b', 'c'].map((id, i) => ({ id, role: i ? 'subagent' as const : 'lead' as const })) }],
  catalog,
);

describe('office to scene', () => {
  it.each(LAYOUTS.map((l, i) => [l.id, STYLES[i]!]))('%s in %s uses delivered models only', (layout, style) => {
    const office = officeOf(layout, style);
    office.floors.forEach((_, level) => {
      const scene = sceneOf(office, level, (name) => models.get(name));
      const all = [...scene.floors!, ...scene.walls!, ...scene.items];
      expect([...new Set(all.map((m) => m.name).filter((n) => !models.has(n)))]).toEqual([]);
      expect(scene.floors!.length).toBeGreaterThan(20);
      expect(scene.walls!.some((w) => w.name.includes('_window_'))).toBe(true);
    });
  });

  it('seats an agent facing its desk, and stands it beside the chair', () => {
    const office = officeOf('brick_loft_island', 'industrial_loft');
    for (const id of ['a', 'b', 'c']) {
      const desk = office.floors[0]!.items.find((i) => i.id === office.seats[id]!.desk)!;
      const coding = poseOf(office, id, 'coding')!;
      const toDesk = [desk.x - coding.x, desk.z - coding.z] as const;
      expect(toDesk[0] * Math.sin(coding.rotation) + toDesk[1] * Math.cos(coding.rotation)).toBeGreaterThan(0.3);
      expect(coding.anchor?.name).toBe('seat_anchor');
      const waiting = poseOf(office, id, 'waiting_for_user')!;
      expect(waiting.anchor).toBeUndefined();
      // To the side of the way it faces, so that the back of the chair does not hide it.
      const [dx, dz] = [waiting.x - coding.x, waiting.z - coding.z];
      expect(Math.abs(dx * Math.cos(coding.rotation) - dz * Math.sin(coding.rotation))).toBeCloseTo(0.7, 1);
      expect(waiting.rotation).toBe(coding.rotation);
      expect(seatTarget(office, id)!.target.x).toBe(coding.x);
    }
    expect(poseOf(office, 'nobody', 'coding')).toBeNull();
  });

  it('hangs wall items by the middle of their back', () => {
    const office = officeOf('brick_loft_island', 'industrial_loft');
    const floor = office.floors[0]!;
    const hung = floor.items.find((i) => i.wall && !i.parent && models.get(i.name)?.placement.includes('wall'))!;
    const placed = sceneOf(office, 0, (name) => models.get(name)).items.find((i) => i.id === hung.id)!;
    expect(placed.y).toBeCloseTo(hung.y + hung.size[1] / 2);
    expect(hung.wall === 'n' ? placed.z : placed.x).toBeCloseTo(0);
  });
});

describe('stored settings', () => {
  it('keeps what is valid and drops the rest', () => {
    const all = { quality: 'low', glow: 'full', agentShadows: false, particles: true };
    expect(parseSettings(JSON.stringify(all))).toEqual(all);
    expect(parseSettings(JSON.stringify({ quality: 'ultra', glow: 1, agentShadows: 'yes', particles: null, other: 2 }))).toEqual({});
    for (const bad of [null, '', 'nonsense', '7', 'null', '[]']) expect(parseSettings(bad)).toEqual({});
  });
});

describe('documents on a desk', () => {
  it('lie on the desk beside the monitor and keyboard', () => {
    const office = officeOf('brick_loft_island', 'industrial_loft');
    const floor = office.floors[0]!;
    for (const id of ['a', 'b', 'c']) {
      const desk = floor.items.find((i) => i.id === office.seats[id]!.desk)!;
      const spot = deskSpot(floor, desk.id)!;
      expect(spot.y).toBeGreaterThan(0.6);
      expect(Math.hypot(spot.x - desk.x, spot.z - desk.z)).toBeLessThan(desk.size[0] / 2);
      for (const item of floor.items.filter((i) => i.parent === desk.id && /monitor|keyboard/.test(i.name))) {
        expect(Math.hypot(spot.x - item.x, spot.z - item.z)).toBeGreaterThan(0.25);
      }
    }
    expect(deskSpot(floor, 'no-such-desk')).toBeNull();
  });
});
