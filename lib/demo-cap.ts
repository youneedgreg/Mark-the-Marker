// A daily cap on calls made with the server's own key (demo mode), shared by every server instance.
// The counter lives in Upstash Redis (free tier, through the Vercel Marketplace), reached over its REST API.
// Without Redis the cap is only per process, so production refuses demo calls rather than run uncapped.

export const DEFAULT_DAILY_CALLS = 600;

export interface CapResult {
  allowed: boolean;
  used: number;
  limit: number;
}

export interface CapEnv {
  [name: string]: string | undefined;
}

/** The Marketplace has used both names over time; accept either. */
export function redisFrom(env: CapEnv): { url: string; token: string } | undefined {
  const url = env.UPSTASH_REDIS_REST_URL ?? env.KV_REST_API_URL;
  const token = env.UPSTASH_REDIS_REST_TOKEN ?? env.KV_REST_API_TOKEN;
  if (!url || !token || !/^https:\/\//.test(url)) return undefined;
  return { url: url.replace(/\/+$/, ''), token };
}

export function dailyLimit(env: CapEnv): number {
  const n = Number(env.DEMO_DAILY_CALLS);
  return Number.isInteger(n) && n > 0 ? n : DEFAULT_DAILY_CALLS;
}

/** The day the cap counts against, in UTC, so it resets at 03:00 Nairobi. */
export function capKey(now: Date = new Date()): string {
  return `mtm:demo-calls:${now.toISOString().slice(0, 10)}`;
}

const memory = new Map<string, number>();

export class CapUnavailable extends Error {}

/**
 * Counts one demo call and says whether it may go ahead. Counting comes first, so two instances
 * racing at the limit cannot both slip through.
 */
export async function takeDemoCall(env: CapEnv = process.env, now: Date = new Date()): Promise<CapResult> {
  const limit = dailyLimit(env);
  const key = capKey(now);
  const redis = redisFrom(env);
  let used: number;
  if (redis) {
    const res = await fetch(`${redis.url}/pipeline`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${redis.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify([
        ['INCR', key],
        ['EXPIRE', key, String(2 * 24 * 60 * 60)],
      ]),
      signal: AbortSignal.timeout(5_000),
    }).catch(() => undefined);
    const data = res?.ok ? ((await res.json().catch(() => null)) as { result?: unknown }[] | null) : null;
    const count = Array.isArray(data) ? Number(data[0]?.result) : NaN;
    if (!Number.isFinite(count)) throw new CapUnavailable('The demo call counter could not be reached.');
    used = count;
  } else {
    if (env.NODE_ENV === 'production') throw new CapUnavailable('The demo call counter is not set up on this server.');
    used = (memory.get(key) ?? 0) + 1;
    memory.set(key, used);
  }
  return { allowed: used <= limit, used, limit };
}

/**
 * Gives back a call the provider throttled (HTTP 429): it did no work and charged nothing, and the
 * browser will ask again. Without this, a provider's rate limit would eat the day's allowance.
 * Best effort: if Redis cannot be reached, the call simply stays counted.
 */
export async function refundDemoCall(env: CapEnv = process.env, now: Date = new Date()): Promise<void> {
  const key = capKey(now);
  const redis = redisFrom(env);
  if (redis) {
    await fetch(`${redis.url}/pipeline`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${redis.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify([['DECR', key]]),
      signal: AbortSignal.timeout(5_000),
    }).catch(() => undefined);
  } else if (memory.has(key)) {
    memory.set(key, Math.max(0, memory.get(key)! - 1));
  }
}

/** Tests only. */
export function resetMemoryCap(): void {
  memory.clear();
}
