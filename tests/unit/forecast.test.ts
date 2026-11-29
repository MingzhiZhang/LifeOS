import { describe, expect, it } from 'vitest';
import { addDays } from '../../src/lib/date';
import { citationForecast, forecastPath, ols } from '../../src/store/forecast';

const T = '2026-11-29';
const series = (n: number, perDay: number, start = 100, noise = 0) =>
  Array.from({ length: n }, (_, i) => ({ day: addDays(T, i - n + 1), total: Math.round(start + perDay * i + (noise ? Math.sin(i * 1.7) * noise : 0)) }));

describe('least squares', () => {
  it('recovers a straight line exactly', () => {
    const r = ols([0, 1, 2, 3], [1, 3, 5, 7])!;
    expect(r.slope).toBeCloseTo(2);
    expect(r.intercept).toBeCloseTo(1);
    expect(r.r2).toBeCloseTo(1);
  });
  it('needs some spread in x', () => expect(ols([1, 1], [1, 2])).toBeNull());
});

describe('citation forecast', () => {
  it('is quiet with too little history', () => {
    expect(citationForecast(series(10, 1), undefined, T)).toBeNull();
    expect(citationForecast([], [{ year: 2024, citations: 10 }], T)).toBeNull();
  });
  it('steady 1 a day, no yearly data: a straight line, ~365 more in a year', () => {
    const f = citationForecast(series(60, 1), undefined, T)!;
    expect(f.pace).toBeCloseTo(365, 0);
    expect(f.growth).toBe(0);
    const y = f.at(addDays(T, 365));
    expect(y.mid).toBeCloseTo(f.now + 365, -1);
    expect(y.lo).toBeLessThan(y.mid);
    expect(y.hi).toBeGreaterThan(y.mid);
    expect(f.fit!.r2).toBeGreaterThan(0.99);
  });
  it('a growing yearly pace bends the curve upward', () => {
    const byYear = [2021, 2022, 2023, 2024, 2025].map((year, i) => ({ year, citations: 100 + 100 * i })); // +100 a year each year
    const f = citationForecast(series(60, 1.4), byYear, T)!;
    expect(f.growth).toBeCloseTo(100, 0);
    const lin = f.now + f.pace * 2;
    expect(f.at(addDays(T, 730)).mid).toBeCloseTo(lin + 0.5 * 100 * 4, -1); // + ½·growth·Δ²
  });
  it('a shrinking pace levels off, never counts down', () => {
    const byYear = [2021, 2022, 2023, 2024, 2025].map((year, i) => ({ year, citations: 400 - 90 * i }));
    const f = citationForecast(series(60, 0.2), byYear, T)!;
    const a = f.at(addDays(T, 365 * 3)).mid;
    const b = f.at(addDays(T, 365 * 10)).mid;
    expect(b).toBeGreaterThanOrEqual(a);
    expect(b).toBeGreaterThanOrEqual(f.now);
  });
  it('yearly data alone is enough when daily history is short', () => {
    const byYear = [2022, 2023, 2024, 2025, 2026].map((year, i) => ({ year, citations: 200 + 50 * i }));
    const f = citationForecast(series(5, 1), byYear, T)!;
    expect(f.basis.recentDays).toBe(0);
    expect(f.basis.years).toEqual([2022, 2023, 2024, 2025]); // this year isn't over: left out
    expect(f.pace).toBeGreaterThan(300);
  });
  it('the range widens with time and the past sits on the curve', () => {
    const f = citationForecast(series(60, 1, 100, 3), undefined, T)!;
    const p = forecastPath(f, addDays(T, 365), 4);
    const widths = p.map((x) => x.hi - x.lo);
    for (let i = 1; i < widths.length; i++) expect(widths[i]).toBeGreaterThanOrEqual(widths[i - 1]);
    expect(f.fit!.mae).toBeLessThan(4);
    const past = f.at(addDays(T, -30));
    expect(past.lo).toBe(past.mid);
  });
});
