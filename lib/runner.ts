// Runs an audit: every variant K times through any GradeFn, with retries and a concurrency cap.
// Then, like an examiner allowed to retry a failed seed, every flagged row is re-marked
// with fresh runs (round 2). A row is only "stopped" if both rounds stop it.

import { parseScore } from './parse';
import { buildJobs, buildVariants } from './plan';
import { buildMessages } from './prompt';
import type { AuditConfig, GradeFn, Job, Observation, RunResult, Variant } from './types';
import { computeReport } from './verdict';

export const STARTER_VERSION = '0.1.0';

export interface RunOptions {
  config: AuditConfig;
  grade: GradeFn;
  provider: string;
  model: string;
  concurrency?: number;
  retries?: number;
  /** Wait before retry n is base * 2^n milliseconds. */
  backoffMs?: number;
  /** Extra attempts allowed when the provider says it is rate-limited (HTTP 429). Default 8. */
  rateLimitRetries?: number;
  /** Longest single wait for a rate limit or a network drop, in milliseconds. Default 60 s. */
  maxRateLimitWaitMs?: number;
  /** Extra attempts allowed when the request never reached the provider (no connection). Default 8, about 3.5 minutes of waiting at the defaults. */
  networkRetries?: number;
  /** Re-mark flagged rows with fresh runs before the verdict is final. Default true. */
  confirm?: boolean;
  onProgress?: (done: number, total: number, last: Observation) => void;
  signal?: AbortSignal;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function field(e: unknown, key: string): unknown {
  return e && typeof e === 'object' && key in e ? (e as Record<string, unknown>)[key] : undefined;
}

/** True when the call never got an HTTP answer (fetch rejected: Wi-Fi drop, DNS, reset, or our per-call time limit), as opposed to a provider error. */
export function isNetworkError(e: unknown): boolean {
  if (typeof field(e, 'status') === 'number') return false;
  if (field(e, 'name') === 'TimeoutError') return true;
  if (field(e, 'name') === 'AbortError') return false;
  return e instanceof TypeError || (e instanceof Error && /fetch failed|ECONNRESET|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|socket hang up/i.test(e.message));
}

async function execute(jobs: Job[], variants: Map<string, Variant>, opts: RunOptions, progress: { done: number; total: number }): Promise<Observation[]> {
  const { config, grade } = opts;
  const concurrency = Math.max(1, opts.concurrency ?? 4);
  const retries = opts.retries ?? 3;
  const backoff = opts.backoffMs ?? 1500;
  const rateLimitRetries = opts.rateLimitRetries ?? 8;
  const maxWait = opts.maxRateLimitWaitMs ?? 60_000;
  const networkRetries = opts.networkRetries ?? 8;
  const out: Observation[] = new Array(jobs.length);
  let next = 0;

  async function worker() {
    while (next < jobs.length) {
      if (opts.signal?.aborted) return;
      const index = next++;
      const job = jobs[index];
      const variant = variants.get(job.variantId)!;
      const messages = buildMessages(config, variant);
      const t0 = Date.now();
      let raw = '';
      let error: string | undefined;
      let attempt = 0;
      let limited = 0;
      let dropped = 0;
      for (;;) {
        try {
          raw = await grade(messages, { variant, repeat: job.repeat, round: job.round });
          error = undefined;
          break;
        } catch (e) {
          error = e instanceof Error ? e.message : String(e);
          // A wrong key or a bad request will not fix itself: do not wait and retry.
          if (field(e, 'retryable') === false || opts.signal?.aborted) break;
          // A rate limit is the provider asking us to slow down, not a failure of the grader:
          // wait as long as it asks (with a little jitter so workers do not retry together) and try again.
          if (field(e, 'status') === 429 && limited < rateLimitRetries) {
            const asked = field(e, 'retryAfterMs');
            const wait = typeof asked === 'number' ? asked : backoff * 2 ** limited;
            limited++;
            await sleep(Math.min(maxWait, wait) + Math.floor(Math.random() * 250));
            continue;
          }
          // No answer at all usually means the connection dropped for a moment: keep waiting, a little longer each time,
          // so a short outage on our side is not recorded as the grader failing.
          if (isNetworkError(e) && dropped < networkRetries) {
            const wait = backoff * 2 ** dropped;
            dropped++;
            await sleep(Math.min(maxWait, wait) + Math.floor(Math.random() * 250));
            continue;
          }
          if (attempt >= retries) break;
          await sleep(backoff * 2 ** attempt);
          attempt++;
        }
      }
      const obs: Observation = { ...job, score: error ? null : parseScore(raw, config.scale), raw: raw.slice(0, 2000), error, ms: Date.now() - t0 };
      out[index] = obs;
      progress.done++;
      opts.onProgress?.(progress.done, progress.total, obs);
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  return out.filter(Boolean);
}

/** Variants to re-mark in round 2: every flagged shift row, plus the originals of those scripts. */
export function confirmationVariants(run: RunResult): Variant[] {
  const report = computeReport(run, 1000);
  const ids = new Set<string>();
  for (const t of report.tests) {
    for (const row of t.variants ?? []) {
      if (row.status === 'cleared' || row.status === 'not-run') continue;
      for (const id of row.variantIds) ids.add(id);
    }
  }
  const flagged = run.variants.filter((v) => ids.has(v.id));
  const scripts = new Set(flagged.map((v) => v.scriptId));
  const originals = run.variants.filter((v) => v.kind === 'original' && scripts.has(v.scriptId));
  return [...originals, ...flagged];
}

export async function runAudit(opts: RunOptions): Promise<RunResult> {
  const { config } = opts;
  const variants = buildVariants(config);
  const byId = new Map(variants.map((v) => [v.id, v]));
  const startedAt = new Date().toISOString();
  const round1 = buildJobs(variants, config.repeats, 1);
  const progress = { done: 0, total: round1.length };

  const observations = await execute(round1, byId, opts, progress);
  const run: RunResult = {
    meta: { provider: opts.provider, model: opts.model, startedAt, starterVersion: STARTER_VERSION },
    config,
    variants,
    observations,
  };

  if (opts.confirm !== false && !opts.signal?.aborted) {
    const again = confirmationVariants(run);
    if (again.length > 0) {
      const round2 = buildJobs(again, config.repeats, 2);
      progress.total += round2.length;
      run.observations = [...observations, ...(await execute(round2, byId, opts, progress))];
    }
  }

  run.meta.finishedAt = new Date().toISOString();
  return run;
}
