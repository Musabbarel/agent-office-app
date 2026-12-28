import { describe, expect, it } from 'vitest';
import { EVENING, lightAt, stepOf, sunTimes } from '../web/daylight.ts';

const months = Array.from({ length: 12 }, (_, i) => i + 1);
const numbers = (value: unknown): number[] =>
  typeof value === 'number'
    ? [value]
    : typeof value === 'string'
      ? [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16) / 255)
      : Object.values(value as object).flatMap(numbers);
const change = (a: unknown, b: unknown): number => {
  const other = numbers(b);
  return Math.max(...numbers(a).map((v, i) => Math.abs(v - other[i]!)));
};

describe('daylight', () => {
  it('is continuous over the whole day, midnight included, in every month', () => {
    for (const month of months) {
      for (let minute = 0; minute < 1440; minute++) {
        const a = lightAt({ hour: minute / 60, month });
        const b = lightAt({ hour: ((minute + 1) % 1440) / 60, month });
        expect(change(a, b)).toBeLessThan(0.12);
        expect(Math.hypot(...a.sun.dir)).toBeCloseTo(1, 5);
        expect(a.sun.dir[1]).toBeGreaterThan(0.3);
      }
    }
  }, 60_000);

  it('gives today evening before sunset, in every month', () => {
    for (const month of months) {
      const light = lightAt({ hour: sunTimes(month).set - 0.6, month });
      expect(change(light, EVENING)).toBeLessThan(0.002);
    }
  });

  it('tells morning, day, evening and night apart, and keeps agents lit at night', () => {
    const at = (hour: number) => lightAt({ hour, month: 9 });
    const four = [at(8.5), at(13), at(18), at(1)];
    for (const [i, a] of four.entries()) for (const b of four.slice(i + 1)) expect(change(a, b)).toBeGreaterThan(0.2);
    expect(at(1).liveKey.intensity).toBeGreaterThanOrEqual(EVENING.liveKey.intensity);
    expect(at(1).lamps).toBeGreaterThan(1);
  });

  it('keeps the day bright and flat from an hour after sunrise until the late afternoon', () => {
    for (const month of months) {
      const { rise, set } = sunTimes(month);
      for (let hour = rise + 1.2; hour < set - 3.5; hour += 0.25) {
        const light = lightAt({ hour, month });
        expect(light.hemi.intensity).toBeGreaterThan(1.8);
        expect(light.lift).toBeGreaterThan(0.2);
        expect(light.lamps).toBeLessThan(0.4);
      }
    }
    expect(lightAt({ hour: 1, month: 6 }).lift).toBe(0);
  });

  it('re-bakes rarely: few different pictures a day, and no big jumps between them', () => {
    for (const month of months) {
      const steps = [];
      for (let minute = 0; minute < 1440; minute++) {
        const step = stepOf(new Date(2027, month - 1, 15, 0, minute));
        if (steps.at(-1)?.key !== step.key) steps.push(step);
      }
      expect(steps.length).toBeLessThan(45);
      for (let i = 1; i < steps.length; i++) expect(change(steps[i - 1]!.light, steps[i]!.light)).toBeLessThan(2.2);
    }
    expect(stepOf(new Date(2027, 0, 1, 12, 0)).key).toBe(stepOf(new Date(2027, 0, 1, 12, 59)).key);
  });
});
