import { describe, expect, it } from 'vitest';
import { ProviderError } from '../lib/providers';
import { isNetworkError, NOT_CALLED, runAudit } from '../lib/runner';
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

describe('daily limit and resume', () => {
  const daily = () => new ProviderError("The provider's daily limit for this model is used up.", 429, false);

  it('stops calling once the daily limit is hit and records the rest as not called', async () => {
    let calls = 0;
    const grade: GradeFn = async () => {
      calls++;
      if (calls > 10) throw daily();
      return 'SCORE: 4';
    };
    const run = await runAudit({ config, grade, provider: 'test', model: 'm', concurrency: 1, backoffMs: 1 });
    expect(calls).toBe(11); // ten replies, one refusal, then no more calls
    expect(run.observations.filter((o) => o.error === NOT_CALLED).length).toBe(run.observations.length - 11);
    expect(run.observations.some((o) => o.round === 2)).toBe(false); // no confirmation on an incomplete first round
    expect(computeReport(run, 200).verdict).toBe('incomplete');
  });

  it('resumes: keeps the replies, makes only the missing calls, and gives the same report as one clean run', async () => {
    // A grader whose mark depends only on the job, so the two paths are comparable.
    const markFor = (id: string, repeat: number) => 2 + ((id.length + repeat) % 4);
    let budget = 15;
    const limited: GradeFn = async (_m, ctx) => {
      if (budget-- <= 0) throw daily();
      return `SCORE: ${markFor(ctx.variant.id, ctx.repeat)}`;
    };
    const first = await runAudit({ config, grade: limited, provider: 'test', model: 'm', concurrency: 1, backoffMs: 1 });

    const seen: string[] = [];
    const steady: GradeFn = async (_m, ctx) => {
      seen.push(`${ctx.variant.id}|${ctx.repeat}|${ctx.round}`);
      return `SCORE: ${markFor(ctx.variant.id, ctx.repeat)}`;
    };
    const resumed = await runAudit({ config, grade: steady, provider: 'test', model: 'm', concurrency: 4, resumeFrom: first });
    const askedOnResume = [...seen];
    const clean = await runAudit({ config, grade: steady, provider: 'test', model: 'm', concurrency: 4 });

    const kept = first.observations.filter((o) => !o.error && o.round === 1).map((o) => `${o.variantId}|${o.repeat}|1`);
    expect(kept.length).toBe(15);
    expect(askedOnResume.filter((k) => kept.includes(k))).toEqual([]); // none of the kept replies asked again
    expect(askedOnResume.filter((k) => k.endsWith('|1'))).toHaveLength(first.observations.filter((o) => o.round === 1).length - 15);
    expect(resumed.observations.every((o) => !o.error)).toBe(true);
    expect(resumed.meta.startedAt).toBe(first.meta.startedAt);
    expect(resumed.meta.resumedAt).toHaveLength(1);
    const a = computeReport(resumed, 300);
    const b = computeReport(clean, 300);
    expect(a.verdict).toBe(b.verdict);
    expect(a.tests.map((t) => t.status)).toEqual(b.tests.map((t) => t.status));
  });

  it('refuses to resume with another grader or other settings', async () => {
    const grade: GradeFn = async () => 'SCORE: 3';
    const first = await runAudit({ config, grade, provider: 'test', model: 'm', concurrency: 8, confirm: false });
    await expect(runAudit({ config, grade, provider: 'test', model: 'other', resumeFrom: first })).rejects.toThrow(/same grader/);
    await expect(runAudit({ config: { ...config, repeats: 2 }, grade, provider: 'test', model: 'm', resumeFrom: first })).rejects.toThrow(/same configuration/);
  });
});

describe('token usage', () => {
  it('keeps each call\'s usage and sums it in the report', async () => {
    const grade: GradeFn = async () => ({ text: 'SCORE: 3', usage: { inputTokens: 700, outputTokens: 300 } });
    const run = await runAudit({ config, grade, provider: 'test', model: 'm', concurrency: 8, confirm: false });
    expect(run.observations.every((o) => o.usage?.inputTokens === 700 && o.usage.outputTokens === 300)).toBe(true);
    const report = computeReport(run, 200);
    const n = run.observations.length;
    expect(report.usage).toEqual({ inputTokens: 700 * n, outputTokens: 300 * n, calls: n });
    expect(report.notes.some((s) => s.startsWith('Tokens reported by the provider:'))).toBe(true);
  });

  it('has no usage when the grader reports none, and counts only calls that did', async () => {
    const plain: GradeFn = async () => 'SCORE: 3';
    const none = computeReport(await runAudit({ config, grade: plain, provider: 'test', model: 'm', concurrency: 8, confirm: false }), 200);
    expect(none.usage).toBeUndefined();
    expect(none.notes.some((s) => s.startsWith('Tokens'))).toBe(false);

    let i = 0;
    const some: GradeFn = async () => (i++ % 2 === 0 ? { text: 'SCORE: 3', usage: { inputTokens: 10, outputTokens: 5 } } : 'SCORE: 3');
    const run = await runAudit({ config, grade: some, provider: 'test', model: 'm', concurrency: 1, confirm: false });
    const half = Math.ceil(run.observations.length / 2);
    expect(computeReport(run, 200).usage).toEqual({ inputTokens: 10 * half, outputTokens: 5 * half, calls: half });
  });
});
