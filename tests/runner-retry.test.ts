import { describe, expect, it } from 'vitest';
import { ProviderError } from '../lib/providers';
import { isNetworkError, runAudit } from '../lib/runner';
import type { AuditConfig, GradeFn } from '../lib/types';
import { computeReport } from '../lib/verdict';
import { SAMPLE_CONFIG } from '../samples/sample-config';

const config: AuditConfig = { ...SAMPLE_CONFIG, repeats: 1 };

describe('rate limits', () => {
  it('waits out 429s for as long as the provider asks, then counts the reply', async () => {
    const seen = new Map<string, number>();
    const grade: GradeFn = async (_m, ctx) => {
      const key = `${ctx.variant.id}:${ctx.round}`;
      const n = (seen.get(key) ?? 0) + 1;
      seen.set(key, n);
      // Five rate limits in a row: more than the 3 ordinary retries would have survived.
      if (n <= 5) throw new ProviderError('Provider returned 429: try again in 2ms', 429, true, 2);
      return 'SCORE: 4';
    };
    const run = await runAudit({ config, grade, provider: 'test', model: 'test', concurrency: 8, backoffMs: 1, confirm: false });
    expect(run.observations.every((o) => o.score === 4 && !o.error)).toBe(true);
    const report = computeReport(run, 200);
    expect(report.failed).toBe(0);
    expect(report.verdict).not.toBe('incomplete');
  });

  it('gives up after the rate-limit allowance and reports failed calls, not unreadable replies', async () => {
    const grade: GradeFn = async () => {
      throw new ProviderError('Provider returned 429: busy', 429, true, 1);
    };
    const run = await runAudit({ config, grade, provider: 'test', model: 'test', concurrency: 8, backoffMs: 1, rateLimitRetries: 2, confirm: false });
    const report = computeReport(run, 200);
    expect(report.failed).toBe(run.observations.length);
    expect(report.unreadable).toBe(0);
    expect(report.verdict).toBe('incomplete');
    expect(report.verdictText).toMatch(/failed to reach the grader/);
  });

  it('does not retry a refused key', async () => {
    let calls = 0;
    const grade: GradeFn = async () => {
      calls++;
      throw new ProviderError('Provider returned 401: bad key', 401, false);
    };
    const run = await runAudit({ config, grade, provider: 'test', model: 'test', concurrency: 1, backoffMs: 1, confirm: false });
    expect(calls).toBe(run.observations.length);
  });

  it('still calls unreadable replies unreadable', async () => {
    const grade: GradeFn = async () => 'I would rather not mark this.';
    const run = await runAudit({ config, grade, provider: 'test', model: 'test', concurrency: 8, confirm: false });
    const report = computeReport(run, 200);
    expect(report.failed).toBe(0);
    expect(report.unreadableRate).toBe(1);
    expect(report.verdictText).toBe('Incomplete: too many replies had no readable mark to judge this grader.');
  });
});

describe('network drops', () => {
  it('waits out a connection drop longer than the ordinary retries', async () => {
    const seen = new Map<string, number>();
    const grade: GradeFn = async (_m, ctx) => {
      const key = `${ctx.variant.id}:${ctx.round}`;
      const n = (seen.get(key) ?? 0) + 1;
      seen.set(key, n);
      // Undici's message when the connection fails: six in a row, more than the 3 ordinary retries.
      if (n <= 6) throw new TypeError('fetch failed');
      return 'SCORE: 3';
    };
    // Every job at once, so the jitter on six waits per job stays well inside the test timeout.
    const run = await runAudit({ config, grade, provider: 'test', model: 'test', concurrency: 64, backoffMs: 1, confirm: false });
    expect(run.observations.every((o) => o.score === 3 && !o.error)).toBe(true);
    expect(computeReport(run, 200).failed).toBe(0);
  });

  it('still gives up after the network allowance', async () => {
    const grade: GradeFn = async () => {
      throw new TypeError('fetch failed');
    };
    const run = await runAudit({ config, grade, provider: 'test', model: 'test', concurrency: 8, backoffMs: 1, networkRetries: 2, confirm: false });
    const report = computeReport(run, 200);
    expect(report.failed).toBe(run.observations.length);
    expect(report.verdict).toBe('incomplete');
  });

  it('tells a dropped connection apart from a provider error', () => {
    expect(isNetworkError(new TypeError('fetch failed'))).toBe(true);
    expect(isNetworkError(new Error('getaddrinfo ENOTFOUND api.groq.com'))).toBe(true);
    expect(isNetworkError(new ProviderError('Provider returned 503: busy', 503, true))).toBe(false);
    expect(isNetworkError(new ProviderError('Provider returned 401: bad key', 401, false))).toBe(false);
    expect(isNetworkError(Object.assign(new Error('aborted'), { name: 'AbortError' }))).toBe(false);
    expect(isNetworkError(new DOMException('The operation was aborted due to timeout', 'TimeoutError'))).toBe(true);
  });
});
