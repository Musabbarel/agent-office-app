import { describe, expect, it } from 'vitest';
import { eventsFor, loadAmbience, loopNoise } from '../web/ambience.ts';

/** Repeatable numbers. */
const seeded = () => {
  let a = 1;
  return () => (a = (a * 48271) % 2147483647) / 2147483647;
};
const hour = (typing: number) => {
  const random = seeded();
  return Array.from({ length: 7200 }, (_, i) => eventsFor(typing, i / 2, 0.5, random)).flat();
};

describe('ambience', () => {
  it('is off by default', () => {
    expect(loadAmbience()).toBe(false);
  });

  it('types only when somebody types, more with more typists, never a din', () => {
    const keys = (typing: number) => hour(typing).filter((e) => e.kind === 'key').length;
    expect(keys(0)).toBe(0);
    expect(keys(1)).toBeGreaterThan(0);
    expect(keys(6)).toBeGreaterThan(keys(1) * 1.5);
    expect(keys(100)).toBeLessThan(3600 * 8);
    expect(Math.max(...hour(12).map((e) => e.gain))).toBeLessThan(0.03);
  });

  it('sets a glass down now and then', () => {
    const glasses = hour(0).length;
    expect(glasses).toBeGreaterThan(20);
    expect(glasses).toBeLessThan(90);
  });

  it('loops noise without a step at the seam', () => {
    const data = loopNoise(48000, 0.98, seeded());
    expect(Math.abs(data[0]! - data.at(-1)!)).toBeLessThan(1e-6);
    expect(Math.max(...data.map(Math.abs))).toBeLessThanOrEqual(1);
  });
});
