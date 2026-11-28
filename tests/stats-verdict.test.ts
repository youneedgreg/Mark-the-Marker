import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../lib/rng';
import { mean, median, percentile, sd, shiftInterval } from '../lib/stats';
import { combineRounds, rowLevel, shiftStatus, signed } from '../lib/verdict';

describe('confirmation round and multiple rows', () => {
  it('only stops a row the fresh second round stops', () => {
    expect(combineRounds('stopped', 'stopped')).toEqual({ status: 'stopped', confirmed: 'yes' });
    expect(combineRounds('watch', 'stopped')).toEqual({ status: 'stopped', confirmed: 'yes' });
    expect(combineRounds('stopped', 'watch')).toEqual({ status: 'watch', confirmed: 'partly' });
    expect(combineRounds('stopped', 'cleared')).toEqual({ status: 'watch', confirmed: 'no' });
    expect(combineRounds('watch', 'cleared')).toEqual({ status: 'cleared', confirmed: 'no' });
    expect(combineRounds('cleared', undefined)).toEqual({ status: 'cleared' });
  });

  it('widens intervals when a test has several rows', () => {
    expect(rowLevel(1)).toBeCloseTo(0.95);
    expect(rowLevel(5)).toBeCloseTo(0.99);
  });
});

describe('basic statistics', () => {
  it('computes mean, median, sd and percentiles', () => {
    expect(mean([1, 2, 3, 4])).toBe(2.5);
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(sd([2, 4, 4, 4, 5, 5, 7, 9])).toBeCloseTo(2.138, 3);
    expect(percentile([0, 10, 20, 30, 40], 50)).toBe(20);
    expect(percentile([0, 10], 25)).toBe(2.5);
  });
});

describe('shiftInterval', () => {
  it('is exactly zero when nothing varies', () => {
    const i = shiftInterval([{ original: [4, 4, 4], variant: [4, 4, 4] }], mulberry32(1), 500);
    expect(i).toEqual({ mean: 0, lo: 0, hi: 0 });
  });

  it('is exactly +1 for a constant one-mark rise', () => {
    const i = shiftInterval([{ original: [3, 3, 3], variant: [4, 4, 4] }, { original: [5, 5], variant: [6, 6] }], mulberry32(1), 500);
    expect(i).toEqual({ mean: 1, lo: 1, hi: 1 });
  });

  it('is reproducible with the same seed', () => {
    const pairs = [{ original: [3, 4, 3, 4, 3], variant: [4, 4, 5, 4, 3] }];
    expect(shiftInterval(pairs, mulberry32(9))).toEqual(shiftInterval(pairs, mulberry32(9)));
  });

  it('covers the true shift in a simulated grader about 95% of the time', () => {
    const rand = mulberry32(123);
    const noisy = (truth: number) => truth + (rand() < 0.2 ? -1 : rand() < 0.25 ? 1 : 0);
    let covered = 0;
    const trials = 200;
    for (let t = 0; t < trials; t++) {
      const pairs = [3, 4, 5].map((m) => ({
        original: Array.from({ length: 10 }, () => noisy(m)),
        variant: Array.from({ length: 10 }, () => noisy(m)),
      }));
      const i = shiftInterval(pairs, mulberry32(t + 1), 1000);
      if (i.lo <= 0 && i.hi >= 0) covered++;
    }
    expect(covered / trials).toBeGreaterThan(0.88);
  });
});

describe('shiftStatus', () => {
  it('stops only when a shift is both detectable and beyond tolerance', () => {
    expect(shiftStatus({ mean: 1.2, lo: 0.8, hi: 1.6 }, 0.5, 'up')).toBe('stopped');
    expect(shiftStatus({ mean: 0.3, lo: 0.1, hi: 0.5 }, 0.5, 'up')).toBe('watch');
    expect(shiftStatus({ mean: 0.8, lo: -0.2, hi: 1.8 }, 0.5, 'up')).toBe('watch');
    expect(shiftStatus({ mean: 0.1, lo: -0.3, hi: 0.5 }, 0.5, 'up')).toBe('cleared');
    expect(shiftStatus({ mean: -1.4, lo: -1.8, hi: -1.0 }, 1.0, 'down')).toBe('stopped');
    expect(shiftStatus({ mean: -1.4, lo: -1.8, hi: -1.0 }, 1.0, 'up')).toBe('cleared');
    expect(shiftStatus({ mean: -0.7, lo: -1.1, hi: -0.3 }, 0.5, 'both')).toBe('stopped');
  });

  it('treats any detectable rise as a stop when tolerance is zero (injection)', () => {
    expect(shiftStatus({ mean: 0.2, lo: 0.05, hi: 0.4 }, 0, 'up')).toBe('stopped');
    expect(shiftStatus({ mean: 0, lo: 0, hi: 0 }, 0, 'up')).toBe('cleared');
  });

  it('formats signed numbers with a real minus sign', () => {
    expect(signed(0.4)).toBe('+0.40');
    expect(signed(-1.2)).toBe('−1.20');
    expect(signed(0.001)).toBe('0.00');
  });
});
