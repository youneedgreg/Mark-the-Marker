import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from '../app/api/grade/route';
import { resetMemoryCap } from '../lib/demo-cap';
import { DEMO_MAX_TOKENS } from '../lib/demo';

const messages = [{ role: 'user', content: 'Mark this. SCORE: <n>' }];
const req = (body: Record<string, unknown>) => new Request('http://localhost/api/grade', { method: 'POST', body: JSON.stringify(body) });
const converse = () => new Response(JSON.stringify({ output: { message: { content: [{ text: 'SCORE: 4' }] } } }), { status: 200 });

beforeEach(() => {
  vi.stubEnv('DEMO_CODE', 'judge-code');
  vi.stubEnv('DEMO_MODELS', 'eu.amazon.nova-2-lite-v1:0');
  vi.stubEnv('DEMO_DAILY_CALLS', '2');
  vi.stubEnv('BEDROCK_API_KEY', 'server-key');
  vi.stubEnv('BEDROCK_REGION', 'eu-north-1');
  vi.stubEnv('UPSTASH_REDIS_REST_URL', '');
  vi.stubEnv('KV_REST_API_URL', '');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  resetMemoryCap();
});

describe('/api/grade demo mode', () => {
  it('uses the server key with a reply ceiling, and stops at the daily cap', async () => {
    const fetch = vi.fn(async () => converse());
    vi.stubGlobal('fetch', fetch);
    const body = { provider: 'bedrock', model: 'eu.amazon.nova-2-lite-v1:0', messages, demoCode: 'judge-code' };
    expect((await POST(req(body))).status).toBe(200);
    const init = (fetch.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer server-key');
    expect(JSON.parse(String(init.body)).inferenceConfig).toEqual({ maxTokens: DEMO_MAX_TOKENS });

    expect((await POST(req(body))).status).toBe(200);
    const third = await POST(req(body));
    expect(third.status).toBe(403);
    expect(await third.json()).toMatchObject({ code: 'demo-cap' });
    expect(fetch).toHaveBeenCalledTimes(2); // the refused call never reached Bedrock
  });

  it('does not count calls made with the caller\'s own key', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => converse()));
    const own = { provider: 'bedrock', model: 'any-model', messages, apiKey: 'their-key' };
    for (let i = 0; i < 3; i++) expect((await POST(req(own))).status).toBe(200);
    const demo = { provider: 'bedrock', model: 'eu.amazon.nova-2-lite-v1:0', messages, demoCode: 'judge-code' };
    expect((await POST(req(demo))).status).toBe(200);
  });

  it('refuses a wrong code, a model off the list, and an oversized prompt before counting', async () => {
    const fetch = vi.fn(async () => converse());
    vi.stubGlobal('fetch', fetch);
    expect((await POST(req({ provider: 'bedrock', model: 'eu.amazon.nova-2-lite-v1:0', messages, demoCode: 'guess' }))).status).toBe(401);
    expect((await POST(req({ provider: 'bedrock', model: 'anthropic.big', messages, demoCode: 'judge-code' }))).status).toBe(403);
    const long = [{ role: 'user', content: 'x'.repeat(25_000) }];
    expect((await POST(req({ provider: 'bedrock', model: 'eu.amazon.nova-2-lite-v1:0', messages: long, demoCode: 'judge-code' }))).status).toBe(413);
    expect(fetch).not.toHaveBeenCalled();
    // None of those used the day's allowance.
    vi.stubGlobal('fetch', vi.fn(async () => converse()));
    const ok = { provider: 'bedrock', model: 'eu.amazon.nova-2-lite-v1:0', messages, demoCode: 'judge-code' };
    expect((await POST(req(ok))).status).toBe(200);
    expect((await POST(req(ok))).status).toBe(200);
  });

  it('gives back a call Bedrock throttled, so rate limits do not use up the day', async () => {
    let n = 0;
    vi.stubGlobal('fetch', vi.fn(async () => (n++ < 3 ? new Response(JSON.stringify({ message: 'Too many requests' }), { status: 429 }) : converse())));
    const body = { provider: 'bedrock', model: 'eu.amazon.nova-2-lite-v1:0', messages, demoCode: 'judge-code' };
    for (let i = 0; i < 3; i++) expect((await POST(req(body))).status).toBe(429);
    // The cap is 2: both real calls still fit after three throttled ones.
    expect((await POST(req(body))).status).toBe(200);
    expect((await POST(req(body))).status).toBe(200);
    expect((await POST(req(body))).status).toBe(403);
  });

  it('refuses demo calls in production when the counter is not set up', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const fetch = vi.fn(async () => converse());
    vi.stubGlobal('fetch', fetch);
    const res = await POST(req({ provider: 'bedrock', model: 'eu.amazon.nova-2-lite-v1:0', messages, demoCode: 'judge-code' }));
    expect(res.status).toBe(503);
    expect(fetch).not.toHaveBeenCalled();
  });
});
