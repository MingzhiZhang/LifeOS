/**
 * Citation forecast: where your total is heading, with an honest range.
 *
 * Two things move a citation curve: how fast it grows right now, and whether that speed is itself
 * growing. LifeOS has both:
 *   - the recent pace — a straight-line fit to the last 60 days of your daily totals;
 *   - the trend in that pace — a straight-line fit to new citations per year over your last few
 *     full years (from Google Scholar), which says by how much a year's count grows each year.
 * The pace used is a blend of the recent one and the one the yearly trend points to, each weighted
 * by how sure it is (inverse variance): a few lumpy weeks of daily data count for little next to
 * years of history, and more as the daily record grows.
 *
 * Projection, Δ in years from today:   total(Δ) = now + pace·Δ + ½·growth·Δ²
 * (the pace never goes below zero: a shrinking pace levels off instead of counting down).
 * The range widens with time from both fits' uncertainty; it's an 80% band.
 */
import { addDays, daysBetween, parseDay } from '../lib/date';

export interface Ols {
  slope: number;
  intercept: number;
  seSlope: number; // standard error of the slope
  sd: number; // residual standard deviation
  r2: number;
  n: number;
  /** standard error of the line's value at x (for extrapolating) */
  seAt: (x: number) => number;
}

/** Ordinary least squares y = intercept + slope·x. */
export function ols(xs: number[], ys: number[]): Ols | null {
  const n = xs.length;
  if (n < 2) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxx += (xs[i] - mx) ** 2;
    sxy += (xs[i] - mx) * (ys[i] - my);
    syy += (ys[i] - my) ** 2;
  }
  if (!sxx) return null;
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  let sse = 0;
  for (let i = 0; i < n; i++) sse += (ys[i] - (intercept + slope * xs[i])) ** 2;
  const sd = n > 2 ? Math.sqrt(sse / (n - 2)) : 0;
  return { slope, intercept, seSlope: n > 2 ? sd / Math.sqrt(sxx) : 0, sd, r2: syy ? 1 - sse / syy : 1, n, seAt: (x) => sd * Math.sqrt(1 / n + (x - mx) ** 2 / sxx) };
}

export interface ForecastPoint {
  day: string;
  mid: number;
  lo: number;
  hi: number;
}

export interface Forecast {
  now: number; // today's total
  today: string;
  pace: number; // citations a year right now
  growth: number; // how much the yearly pace grows per year
  basis: { recentDays: number; years: number[]; recentPace?: number; yearlyPace?: number }; // what it's based on
  fit: { r2: number; mae: number; n: number } | null; // how well the recent points sit on the curve
  /** the curve at any day (past days give the fitted line over your history) */
  at: (day: string) => ForecastPoint;
}

const Z80 = 1.2816;

/**
 * Build the forecast from recorded totals (oldest first — only days a total was actually recorded,
 * not carried-forward copies, which would flatten the recent pace) and new citations per year.
 * Returns null when there's too little to go on (under two weeks of daily history and no yearly data).
 */
export function citationForecast(days: { day: string; total: number }[], byYear: { year: number; citations: number }[] | undefined, today: string): Forecast | null {
  if (!days.length) return null;
  const now = days.at(-1)!.total;

  // recent pace: the recorded totals of the last 60 days (widened, up to a year, until there are 4)
  let windowDays = 60;
  let recent = days.filter((d) => daysBetween(d.day, today) <= windowDays && d.day <= today);
  while (recent.length < 4 && windowDays < 365) {
    windowDays = Math.min(365, windowDays * 2);
    recent = days.filter((d) => daysBetween(d.day, today) <= windowDays && d.day <= today);
  }
  const spanDays = recent.length ? daysBetween(recent[0].day, recent.at(-1)!.day) : 0;
  const r = spanDays >= 14 ? ols(recent.map((d) => daysBetween(today, d.day)), recent.map((d) => d.total)) : null;

  // trend in the yearly pace: full years only (this year isn't over), the last five
  const year = parseDay(today).getFullYear();
  const full = (byYear ?? []).filter((y) => y.year < year).slice(-5);
  const yfit = full.length >= 3 ? ols(full.map((y) => y.year + 0.5), full.map((y) => y.citations)) : null;
  // where that trend puts this moment (mid-year points, so "now" is the fractional year)
  const frac = year + daysBetween(`${year}-01-01`, today) / 365;
  const yearlyPaceNow = yfit ? Math.max(0, yfit.intercept + yfit.slope * frac) : null;

  // each estimate of the pace (citations a year) with its uncertainty
  // Floors keep a few well-behaved points from looking certain: counts are noisy (at least √n, like
  // any count), and a year's citations easily differ ±15% from the trend.
  // A running total's day-to-day points aren't independent, so the fit's own standard error is far
  // too small. New citations arrive like a Poisson count instead: N of them seen in the window pin
  // the pace down to about pace / √N.
  const fromRecent = r ? (() => {
    const v = Math.max(0, r.slope * 365);
    const n = Math.max(1, recent.at(-1)!.total - recent[0].total);
    return { v, se: Math.max(r.seSlope * 365, v / Math.sqrt(n), Math.sqrt(v), 1) };
  })() : null;
  const fromYears = yfit && yearlyPaceNow != null ? { v: yearlyPaceNow, se: Math.max(Math.hypot(yfit.sd, yfit.seAt(frac)), 0.15 * yearlyPaceNow, Math.sqrt(yearlyPaceNow), 1) } : null;
  let pace: number;
  let sePace: number;
  if (fromRecent && fromYears) {
    const wr = 1 / fromRecent.se ** 2;
    const wy = 1 / fromYears.se ** 2;
    pace = (fromRecent.v * wr + fromYears.v * wy) / (wr + wy);
    sePace = Math.sqrt(1 / (wr + wy));
  } else if (fromRecent || fromYears) {
    ({ v: pace, se: sePace } = (fromRecent ?? fromYears)!);
  } else return null;
  const growth = yfit ? yfit.slope : 0;
  const seGrowth = yfit ? Math.max(yfit.seSlope, 0.25 * Math.abs(yfit.slope)) : 0;

  // total added over Δ years, the pace floored at zero
  const added = (dt: number) => {
    if (growth >= 0 || dt <= 0) return pace * dt + 0.5 * growth * dt * dt;
    const stop = -pace / growth; // when a shrinking pace would reach zero
    const t = Math.min(dt, stop);
    return pace * t + 0.5 * growth * t * t;
  };

  const at = (day: string): ForecastPoint => {
    const dt = daysBetween(today, day) / 365;
    const mid = now + added(dt);
    if (dt <= 0) return { day, mid, lo: mid, hi: mid };
    // spread: error in the pace grows with Δ, error in its growth with Δ², and a year's count
    // scatters around the trend (independent year to year, so about √Δ)
    const scatter = yfit ? yfit.sd * Math.sqrt(dt) : 0;
    const sd = Math.sqrt((sePace * dt) ** 2 + (0.5 * seGrowth * dt * dt) ** 2 + scatter ** 2);
    const floor = 0.1 * Math.max(0, mid - now) + 0.5; // never a falsely exact line
    const half = Z80 * Math.max(sd, floor);
    return { day, mid, lo: Math.max(now, mid - half), hi: mid + half };
  };

  // fit: how far the recent daily totals sit from the curve
  let fit: Forecast['fit'] = null;
  if (recent.length >= 3) {
    const pred = recent.map((d) => at(d.day).mid);
    const ys = recent.map((d) => d.total);
    const my = ys.reduce((a, b) => a + b, 0) / ys.length;
    const sse = ys.reduce((a, y, i) => a + (y - pred[i]) ** 2, 0);
    const sst = ys.reduce((a, y) => a + (y - my) ** 2, 0);
    fit = { r2: sst ? Math.max(0, 1 - sse / sst) : 1, mae: ys.reduce((a, y, i) => a + Math.abs(y - pred[i]), 0) / ys.length, n: ys.length };
  }

  return {
    now,
    today,
    pace,
    growth,
    basis: { recentDays: r ? spanDays + 1 : 0, years: full.map((y) => y.year), recentPace: fromRecent?.v, yearlyPace: fromYears?.v },
    fit,
    at,
  };
}

/** Evenly spaced forecast points from today to the target (for drawing). */
export function forecastPath(f: Forecast, target: string, steps = 60): ForecastPoint[] {
  const total = Math.max(1, daysBetween(f.today, target));
  const out: ForecastPoint[] = [];
  for (let i = 0; i <= steps; i++) out.push(f.at(addDays(f.today, Math.round((i / steps) * total))));
  return out;
}
