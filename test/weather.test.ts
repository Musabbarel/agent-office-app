import { describe, expect, it } from 'vitest';
import { lightAt } from '../web/daylight.ts';
import { officeStep, weatherAt, weatherLight } from '../web/weather.ts';

const hours = (year: number) => Array.from({ length: 365 * 24 }, (_, i) => new Date(year, 0, 1, i, 50));

describe('weather', () => {
  it('is the same for the same moment', () => {
    expect(weatherAt(new Date(2027, 2, 3, 14, 5))).toEqual(weatherAt(new Date(2027, 2, 3, 14, 5)));
  });

  it('is mostly clear, has every kind, and snows only in winter', () => {
    const all = hours(2027).map((date) => ({ date, kind: weatherAt(date).kind }));
    const count = (kind: string) => all.filter((w) => w.kind === kind).length;
    for (const kind of ['cloudy', 'rain', 'snow', 'fog']) {
      expect(count(kind)).toBeGreaterThan(0);
      expect(count('clear')).toBeGreaterThan(count(kind));
    }
    expect(all.filter((w) => w.kind === 'snow').every((w) => [11, 0, 1].includes(w.date.getMonth()))).toBe(true);
  });

  it('changes smoothly, over midnight too', () => {
    let last = weatherAt(new Date(2027, 0, 1));
    for (let minute = 1; minute < 40 * 1440; minute++) {
      const next = weatherAt(new Date(2027, 0, 1, 0, minute));
      for (const k of ['cloud', 'rain', 'snow', 'fog'] as const) expect(Math.abs(next[k] - last[k])).toBeLessThan(0.05);
      last = next;
    }
  }, 60_000);

  it('leaves a clear sky alone and dims the sun under clouds', () => {
    const light = lightAt({ hour: 12, month: 6 });
    expect(weatherLight(light, { kind: 'clear', cloud: 0, rain: 0, snow: 0, fog: 0 })).toEqual(light);
    const rain = weatherLight(light, { kind: 'rain', cloud: 1, rain: 1, snow: 0, fog: 0 });
    expect(rain.sun.intensity).toBeLessThan(light.sun.intensity / 2);
    expect(rain.hemi.intensity).toBeGreaterThan(light.hemi.intensity);
    for (const color of [rain.sun.color, rain.background, rain.cityTint]) expect(color).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('keys a step by what it looks like', () => {
    const a = officeStep(new Date(2027, 5, 1, 12, 45));
    const b = officeStep(new Date(2027, 5, 1, 12, 55));
    expect(a.key).toBe(b.key);
  });
});
