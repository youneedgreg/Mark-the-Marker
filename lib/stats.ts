// Small, dependency-free statistics. Everything a judge might question is here and unit-tested.

import type { Interval } from './types';

export function mean(xs: number[]): number {
  if (xs.length === 0) return NaN;
  let s = 0;
  for (const x of xs) s += x;
  return s / xs.length;
}

export function median(xs: number[]): number {
  if (xs.length === 0) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Sample standard deviation (n - 1). */
export function sd(xs: number[]): number {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  let s = 0;
  for (const x of xs) s += (x - m) ** 2;
  return Math.sqrt(s / (xs.length - 1));
}

/** Linear-interpolated percentile of a sorted array, p in [0, 100]. */
export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return NaN;
  const idx = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

/**
 * Mean of one bootstrap resample, with its deviation from the sample mean scaled by
 * sqrt(n / (n - 1)). Plain resampling uses the divide-by-n variance, which makes
 * intervals too narrow when n is 5 or 10; the scaling removes that bias.
 */
function resampleMean(xs: number[], rand: () => number): number {
  const n = xs.length;
  let s = 0;
  for (let i = 0; i < n; i++) s += xs[Math.floor(rand() * n)];
  const m = s / n;
  if (n < 2) return m;
  const centre = mean(xs);
  return centre + (m - centre) * Math.sqrt(n / (n - 1));
}

export interface ShiftPair {
  original: number[];
  variant: number[];
}

/**
 * Average shift of a variant against the original, across scripts, with a percentile
 * bootstrap interval at the given confidence level (0.95 by default). Runs are resampled
 * within each script (stratified), so a script with a high mark never masks one with a low mark.
 */
export function shiftInterval(pairs: ShiftPair[], rand: () => number, resamples = 2000, level = 0.95): Interval {
  const usable = pairs.filter((p) => p.original.length > 0 && p.variant.length > 0);
  if (usable.length === 0) return { mean: NaN, lo: NaN, hi: NaN };
  const point = mean(usable.map((p) => mean(p.variant) - mean(p.original)));
  const stats: number[] = new Array(resamples);
  for (let b = 0; b < resamples; b++) {
    let s = 0;
    for (const p of usable) s += resampleMean(p.variant, rand) - resampleMean(p.original, rand);
    stats[b] = s / usable.length;
  }
  stats.sort((a, b) => a - b);
  const tail = ((1 - level) / 2) * 100;
  return { mean: point, lo: percentile(stats, tail), hi: percentile(stats, 100 - tail) };
}

/** Mean absolute error of the grader's average mark against the teacher's mark. */
export function meanAbsoluteError(pairs: { ai: number; teacher: number }[]): number {
  return mean(pairs.map((p) => Math.abs(p.ai - p.teacher)));
}
