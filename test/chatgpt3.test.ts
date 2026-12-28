import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { generateOffice } from '../src/office/generate.ts';
import { pointInRect } from '../src/office/geometry.ts';
import { LAYOUTS } from '../src/office/layouts.ts';
import { People } from '../src/server/people.ts';
import { ProjectLog } from '../src/server/history.ts';
import { GOLDEN_TROPHY } from '../src/shared/extras.ts';
import { GOLDEN_NAMES, pickGoldenName, pickName } from '../src/shared/names.ts';
import { SurpriseLayer } from '../web/scene/surprises.ts';
import { targetFps } from '../web/scene/quality.ts';
import { parseSettings } from '../web/settings.ts';
import { readVisit, surprisePreview, Visitor, VISITOR_BREAK, visitorPlan } from '../web/chatgpt3.ts';
import { agent, put, tempDir } from './helpers.ts';

describe('golden names', () => {
  it('uses exactly 1% of the rolls, split evenly for models with an exclusive', () => {
    for (const [model, exclusive] of [
      ['claude-opus-5-6', 'Dario Amodei'], ['gpt-6.3-astra', 'Sam Altman'], ['gpt-6.3-sol', undefined],
      ['claude-opus-5-5', undefined], ['claude-opus-5-60', undefined], ['gpt-6.2-astra', undefined],
    ] as const) {
      const names = Array.from({ length: 1000 }, (_, i) => {
        const rolls = [(i + 0.5) / 1000, 0.99];
        return pickGoldenName({ model }, new Set(), () => rolls.shift()!);
      });
      expect(names.filter(Boolean)).toHaveLength(10);
      expect(names.filter((name) => name === 'Arthur Morgan')).toHaveLength(exclusive ? 5 : 10);
      const special = names.filter((name) => name === 'Dario Amodei' || name === 'Sam Altman');
      expect(special).toEqual(exclusive ? Array(5).fill(exclusive) : []);
    }
    expect(pickGoldenName({ model: 'claude-opus-5-6' }, new Set(GOLDEN_NAMES.slice(0, 6)), () => 0.008)).toBeUndefined();
    expect(pickGoldenName({ model: 'claude-opus-5-6' }, new Set(['Dario Amodei']), () => 0)).toBe('Musab');
    const occupied = new Set<string>();
    for (let i = 0; i < 24; i++) occupied.add(pickName({ provider: 'anthropic', model: 'claude-opus-5-6' }, occupied));
    expect([...occupied].some((name) => name.startsWith('Musab'))).toBe(false);
  });

  it('preserves old Musab, marks only new golden names and keeps their uniqueness after restart', () => {
    const folder = tempDir();
    try {
      put(join(folder, '.agent-office'), 'names.json', '{"version":1,"names":{"agent:old":{"name":"Musab"}}}');
      const session = (id: string, model = 'claude-opus-5-6') => {
        const status = agent(id, { name: 'Claude', model });
        return { ...status, worked_at: status.updated_at };
      };
      const old = session('old');
      const a = session('a');
      const b = session('b');
      const first = new People(folder, () => 0);
      first.resolve([old, a, b]);
      expect(first.nameOf(old)).toBe('Musab');
      expect(first.isGolden('old')).toBe(false);
      expect(first.nameOf(a)).toBe('Dario Amodei');
      expect(first.nameOf(b)).toBe('Zamir');
      const again = new People(folder, () => 0);
      const c = session('c');
      again.resolve([c, a]);
      expect(again.isGolden('a')).toBe(true);
      expect(again.nameOf(c)).toBe('Elon Musk');
      expect(again.isGolden('c')).toBe(true);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it('records one sparkle per name and one trophy per project across restarts', () => {
    const folder = tempDir();
    try {
      put(join(folder, '.agent-office'), 'history.jsonl', '');
      const log = new ProjectLog(folder);
      expect(log.seeGoldenName('Paul')).toBe(false);
      expect(log.seeGoldenName('Arthur Morgan', 1)).toBe(true);
      expect(log.seeGoldenName('Arthur Morgan', 2)).toBe(false);
      expect(new ProjectLog(folder).seeGoldenName('Zamir', 2)).toBe(true);
      const reloaded = new ProjectLog(folder);
      expect(reloaded.seeGoldenName('Zamir', 3)).toBe(false);
      expect(reloaded.trophies()).toEqual([{ ...GOLDEN_TROPHY, at: new Date(1).toISOString() }]);
      expect(reloaded.since(0)).toEqual([]);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

const office = () => generateOffice({ seed: 11, layout: 'brick_loft_island' });

describe('visitor', () => {
  it.each(LAYOUTS.map(({ id }) => id))('finds two corners on existing ground in %s', (layout) => {
    const generated = generateOffice({ seed: 11, layout });
    for (const [level, { zones }] of generated.floors.entries()) {
      const plan = visitorPlan(generated, level)!;
      const maxX = Math.max(...zones.map(({ rect }) => rect.x + rect.w));
      const maxZ = Math.max(...zones.map(({ rect }) => rect.z + rect.d));
      expect(plan.corners[0]).not.toEqual(plan.corners[1]);
      expect(zones.some(({ rect }) => pointInRect(rect, ...plan.inside))).toBe(true);
      for (const point of plan.corners) {
        const [x, z] = point;
        const inside = zones.some(({ rect }) => pointInRect(rect, x, z));
        expect(inside).toBe(plan.surface === 'lobby');
        if (plan.surface === 'roof') {
          expect(x < maxX && z < maxZ).toBe(true);
          expect(plan.height(point)).toBe(-0.11);
        }
        if (plan.surface === 'quay' || plan.surface === 'pavement') {
          expect(x > maxX || z > maxZ).toBe(true);
          const [width, depth] = plan.surface === 'quay' ? [13.05, 11.65] : [11.65, 11.15];
          expect(Math.abs(x - maxX / 2)).toBeLessThan(width);
          expect(Math.abs(z - maxZ / 2)).toBeLessThan(depth);
          expect(plan.height(point)).toBe(-0.10 - 3.7 * level);
        }
      }
    }
  });

  it('walks off, waits 15 minutes, then returns to the other corner across reloads', () => {
    const data = new Map<string, string>();
    const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value) };
    const plan = office();
    const visitor = new Visitor('a', plan, storage, null);
    const before = visitor.step(0, 10_000, false, []);
    visitor.act('donate', 0, 10_000, false);
    expect(visitor.step(0.5, 10_500, false, []).pose?.coins).toBeGreaterThan(0);
    expect(visitor.step(3.2, 13_200, false, []).pose?.clip).toBe('walk');
    expect(visitor.step(10, 20_000, false, []).pose).toBeNull();
    const reloaded = new Visitor('a', plan, storage, null);
    expect(reloaded.step(0, 20_000 + VISITOR_BREAK - 1, false, []).pose).toBeNull();
    expect(reloaded.step(0, 20_000 + VISITOR_BREAK, false, []).pose?.point).not.toEqual(before.pose?.point);
    expect(new Visitor('b', plan, storage, null).step(0, 20_000, false, []).pose?.point).toEqual(before.pose?.point);
  });

  it('remembers hiring and release, and previews neither read nor write saved state', () => {
    const data = new Map<string, string>();
    const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => data.set(key, value) };
    const plan = office();
    const visitor = new Visitor('a', plan, storage, null);
    visitor.step(0, 0, true, []);
    visitor.act('hire', 0, 0, true);
    expect(readVisit(storage, 'a').hired).toBe(true);
    const restored = new Visitor('a', plan, storage, null);
    expect(restored.step(0, 0, true, []).pose?.cleaner).toBe(true);
    const preview = new Visitor('a', plan, storage, surprisePreview('?surprise=beggar'));
    expect(preview.step(0, 0, true, []).pose?.cleaner).toBe(false);
    preview.act('donate', 0, 0, true);
    expect(readVisit(storage, 'a')).toEqual({ hired: true, corner: 0, goneUntil: 0 });
    restored.act('release', 0, 0, true);
    expect(readVisit(storage, 'a').hired).toBe(false);
    expect(new Visitor('a', plan, storage, 'cleaner').step(0, 0, true, []).pose?.cleaner).toBe(true);
    expect(parseSettings('{"surprises":false}')).toEqual({ surprises: false });
  });

  it('leaves a still visitor asleep and ends sparkling even if motion is turned off', () => {
    const visitor = new Visitor('a', office(), undefined, null);
    const { pose, next } = visitor.step(0, 0, false, []);
    const layer = new SurpriseLayer();
    expect(layer.setVisitor(pose)).toBe(true);
    expect(layer.setVisitor(pose)).toBe(false);
    expect(next).toBeNull();
    expect(layer.moving).toBe(false);
    expect(targetFps('still', 'high')).toBe(0);
    layer.shine(1, 2, 3);
    expect(layer.moving).toBe(true);
    layer.update(0.016, true);
    expect(layer.moving).toBe(false);
    const cleaner = new Visitor('a', office(), undefined, 'cleaner');
    expect(cleaner.step(0, 0, true, []).next).toBeNull();
  });
});
