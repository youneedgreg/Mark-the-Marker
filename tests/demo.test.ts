import { afterEach, describe, expect, it, vi } from 'vitest';
import { capKey, CapUnavailable, dailyLimit, DEFAULT_DAILY_CALLS, redisFrom, resetMemoryCap, takeDemoCall } from '../lib/demo-cap';
import { DEMO_GRADERS, quickAuditConfig, QUICK_REPEATS } from '../lib/demo';
import { buildVariants } from '../lib/plan';
import { PROVIDERS } from '../lib/providers';
import { SAMPLE_CONFIG } from '../samples/sample-config';

afterEach(() => {
  vi.unstubAllGlobals();
  resetMemoryCap();
});

describe('Quick audit', () => {
  it('keeps one script and every test, at three runs per variant', () => {
    const quick = quickAuditConfig(SAMPLE_CONFIG);
    expect(quick.scripts).toHaveLength(1);
    expect(quick.repeats).toBe(QUICK_REPEATS);
    expect(quick.tests).toEqual(SAMPLE_CONFIG.tests);
    expect(buildVariants(quick)).toHaveLength(buildVariants(SAMPLE_CONFIG).length / SAMPLE_CONFIG.scripts.length);
  });

  it('uses the mid-band script s2 by default, can pick another, and falls back to the first', () => {
    expect(quickAuditConfig(SAMPLE_CONFIG).scripts[0].id).toBe('s2');
    expect(quickAuditConfig(SAMPLE_CONFIG, 's3').scripts[0].id).toBe('s3');
    expect(quickAuditConfig(SAMPLE_CONFIG, 'nope').scripts[0].id).toBe('s1');
    // A teacher's own set-up without an s2 still works.
    expect(quickAuditConfig({ ...SAMPLE_CONFIG, scripts: [SAMPLE_CONFIG.scripts[0]] }).scripts[0].id).toBe('s1');
  });

  it('only offers graders behind a known preset', () => {
    for (const g of DEMO_GRADERS) expect(PROVIDERS.some((p) => p.id === g.provider)).toBe(true);
  });
});

describe('daily demo cap', () => {
  it('reads either name the Marketplace uses, https only', () => {
    expect(redisFrom({ UPSTASH_REDIS_REST_URL: 'https://a.upstash.io/', UPSTASH_REDIS_REST_TOKEN: 't' })).toEqual({ url: 'https://a.upstash.io', token: 't' });
    expect(redisFrom({ KV_REST_API_URL: 'https://b.upstash.io', KV_REST_API_TOKEN: 'u' })).toEqual({ url: 'https://b.upstash.io', token: 'u' });
    expect(redisFrom({ UPSTASH_REDIS_REST_URL: 'http://a.upstash.io', UPSTASH_REDIS_REST_TOKEN: 't' })).toBeUndefined();
    expect(redisFrom({ UPSTASH_REDIS_REST_URL: 'https://a.upstash.io' })).toBeUndefined();
  });

  it('uses DEMO_DAILY_CALLS when it is a positive whole number', () => {
    expect(dailyLimit({ DEMO_DAILY_CALLS: '50' })).toBe(50);
    for (const v of [undefined, '', '0', '-3', '2.5', 'lots']) expect(dailyLimit({ DEMO_DAILY_CALLS: v })).toBe(DEFAULT_DAILY_CALLS);
  });

  it('counts per UTC day', () => {
    expect(capKey(new Date('2026-12-01T23:59:00Z'))).toBe('mtm:demo-calls:2026-12-01');
    expect(capKey(new Date('2026-12-02T00:00:00Z'))).toBe('mtm:demo-calls:2026-12-02');
  });

  it('counts in memory on your own machine and stops at the limit', async () => {
    const env = { DEMO_DAILY_CALLS: '2', NODE_ENV: 'development' };
    expect((await takeDemoCall(env)).allowed).toBe(true);
    expect((await takeDemoCall(env)).allowed).toBe(true);
    expect(await takeDemoCall(env)).toEqual({ allowed: false, used: 3, limit: 2 });
  });

  it('refuses in production without Redis rather than run uncapped', async () => {
    await expect(takeDemoCall({ NODE_ENV: 'production' })).rejects.toBeInstanceOf(CapUnavailable);
  });

  it('increments and expires the day key in Redis', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify([{ result: 601 }, { result: 1 }]), { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    const env = { NODE_ENV: 'production', UPSTASH_REDIS_REST_URL: 'https://x.upstash.io', UPSTASH_REDIS_REST_TOKEN: 'tok' };
    const res = await takeDemoCall(env, new Date('2026-12-01T10:00:00Z'));
    expect(res).toEqual({ allowed: false, used: 601, limit: 600 });
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://x.upstash.io/pipeline');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
    expect(JSON.parse(String(init.body))).toEqual([
      ['INCR', 'mtm:demo-calls:2026-12-01'],
      ['EXPIRE', 'mtm:demo-calls:2026-12-01', '172800'],
    ]);
  });

  it('treats an unreachable or odd Redis reply as unavailable', async () => {
    const env = { NODE_ENV: 'production', UPSTASH_REDIS_REST_URL: 'https://x.upstash.io', UPSTASH_REDIS_REST_TOKEN: 'tok' };
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 401 })));
    await expect(takeDemoCall(env)).rejects.toBeInstanceOf(CapUnavailable);
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed'); }));
    await expect(takeDemoCall(env)).rejects.toBeInstanceOf(CapUnavailable);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify([{ error: 'ERR' }]), { status: 200 })));
    await expect(takeDemoCall(env)).rejects.toBeInstanceOf(CapUnavailable);
  });
});
