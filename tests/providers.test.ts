import { afterEach, describe, expect, it, vi } from 'vitest';
import { baseUrlFor, callModel, callModelWithUsage, findProvider, isAwsRegion, PROVIDERS, ProviderError, redactAccountIds, retryAfterFrom } from '../lib/providers';
import type { ChatMessage } from '../lib/types';

// Response bodies follow the shapes in each provider's API reference (Bedrock Converse
// "Response Syntax"; Groq's OpenAI-compatible chat completion object), not the mock's replies.
const CONVERSE_RESPONSE = {
  output: { message: { role: 'assistant', content: [{ text: 'Clear argument, thin evidence.\n' }, { text: 'SCORE: 4' }] } },
  stopReason: 'end_turn',
  usage: { inputTokens: 612, outputTokens: 14, totalTokens: 626 },
  metrics: { latencyMs: 803 },
};

const GROQ_RESPONSE = {
  id: 'chatcmpl-f51b2cd2-bef7-417e-964e-a08f0b513c22',
  object: 'chat.completion',
  created: 1730241104,
  model: 'llama-3.1-8b-instant',
  choices: [{ index: 0, message: { role: 'assistant', content: 'SCORE: 3' }, logprobs: null, finish_reason: 'stop' }],
  usage: { prompt_tokens: 618, completion_tokens: 4, total_tokens: 622 },
  system_fingerprint: 'fp_179b0f92c9',
  x_groq: { id: 'req_01jbd6g2qdfw2adyrt2az8hz4w' },
};

const messages: ChatMessage[] = [
  { role: 'system', content: 'You are an examiner.' },
  { role: 'user', content: 'Mark this essay. End with SCORE: <n>.' },
];

function stubFetch(status: number, body: unknown) {
  const fn = vi.fn(async (_url: string, _init: RequestInit) =>
    new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }),
  );
  vi.stubGlobal('fetch', fn);
  return fn;
}

afterEach(() => vi.unstubAllGlobals());

const bedrock = findProvider('bedrock')!;
const groq = findProvider('groq')!;
const env = { BEDROCK_REGION: 'eu-west-1' };

describe('presets', () => {
  it('has Groq and Bedrock, each with a server-side key variable', () => {
    expect(groq).toMatchObject({ api: 'openai-chat', baseUrl: 'https://api.groq.com/openai/v1', keyEnv: 'GROQ_API_KEY' });
    expect(bedrock).toMatchObject({ api: 'bedrock-converse', keyEnv: 'BEDROCK_API_KEY' });
  });

  it('gives every non-local preset an https base URL or the Bedrock adapter', () => {
    for (const p of PROVIDERS.filter((x) => !x.localOnly)) {
      if (p.api === 'bedrock-converse') expect(p.baseUrl).toBeUndefined();
      else expect(p.baseUrl).toMatch(/^https:\/\//);
    }
  });
});

describe('Bedrock region', () => {
  it.each(['eu-west-1', 'us-east-1', 'ap-southeast-2', 'us-gov-west-1', 'eu-central-2'])('accepts %s', (r) => {
    expect(isAwsRegion(r)).toBe(true);
  });

  it.each(['', 'eu', 'evil.com/', 'eu-west-1.attacker.com', 'eu-west-1#', 'EU-WEST-1', 'localhost'])('refuses %j', (r) => {
    expect(isAwsRegion(r)).toBe(false);
    expect(() => baseUrlFor(bedrock, { BEDROCK_REGION: r })).toThrow(ProviderError);
  });

  it('builds the runtime host from the region only', () => {
    expect(baseUrlFor(bedrock, env)).toBe('https://bedrock-runtime.eu-west-1.amazonaws.com');
  });
});

describe('Bedrock Converse adapter', () => {
  it('posts to /model/{id}/converse with a Bearer key, system split out, and reads every text part', async () => {
    const fetch = stubFetch(200, CONVERSE_RESPONSE);
    const out = await callModel({ preset: bedrock, apiKey: 'test-key', model: 'eu.amazon.nova-2-lite-v1:0', messages, env });
    expect(out).toBe('Clear argument, thin evidence.\nSCORE: 4');

    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('https://bedrock-runtime.eu-west-1.amazonaws.com/model/eu.amazon.nova-2-lite-v1%3A0/converse');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer test-key');
    const body = JSON.parse(String(init.body));
    expect(body.system).toEqual([{ text: 'You are an examiner.' }]);
    expect(body.messages).toEqual([{ role: 'user', content: [{ text: 'Mark this essay. End with SCORE: <n>.' }] }]);
    expect(body.inferenceConfig).toBeUndefined(); // provider defaults unless asked
  });

  it('sends temperature and max tokens as inferenceConfig when given', async () => {
    const fetch = stubFetch(200, CONVERSE_RESPONSE);
    await callModel({ preset: bedrock, apiKey: 'k', model: 'm', messages, env, temperature: 0, maxTokens: 50 });
    expect(JSON.parse(String(fetch.mock.calls[0][1].body)).inferenceConfig).toEqual({ temperature: 0, maxTokens: 50 });
  });

  it('cannot be pointed elsewhere by the model id', async () => {
    const fetch = stubFetch(200, CONVERSE_RESPONSE);
    await callModel({ preset: bedrock, apiKey: 'k', model: '../../evil?x=', messages, env });
    expect(fetch.mock.calls[0][0]).toBe('https://bedrock-runtime.eu-west-1.amazonaws.com/model/..%2F..%2Fevil%3Fx%3D/converse');
  });

  it('marks throttling as retryable and access errors as not', async () => {
    stubFetch(429, { message: 'Too many requests, please wait before trying again.' });
    await expect(callModel({ preset: bedrock, apiKey: 'k', model: 'm', messages, env })).rejects.toMatchObject({ status: 429, retryable: true });
    stubFetch(403, { message: 'You don\'t have access to the model with the specified model ID.' });
    await expect(callModel({ preset: bedrock, apiKey: 'k', model: 'm', messages, env })).rejects.toMatchObject({ status: 403, retryable: false });
  });

  it('returns an empty string (an unreadable reply) when there is no text', async () => {
    stubFetch(200, { output: { message: { role: 'assistant', content: [] } }, stopReason: 'max_tokens' });
    await expect(callModel({ preset: bedrock, apiKey: 'k', model: 'm', messages, env })).resolves.toBe('');
  });
});

describe('Groq (OpenAI-compatible) adapter', () => {
  it('posts to /chat/completions with the messages as given and reads the reply', async () => {
    const fetch = stubFetch(200, GROQ_RESPONSE);
    const out = await callModel({ preset: groq, apiKey: 'gk', model: 'llama-3.1-8b-instant', messages });
    expect(out).toBe('SCORE: 3');
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer gk');
    expect(JSON.parse(String(init.body))).toEqual({ model: 'llama-3.1-8b-instant', messages });
  });

  it('marks a rate limit as retryable, keeps the wait it asks for, and drops the account id', async () => {
    // The shape Groq returned on 28 Nov 2026 (organisation id replaced).
    stubFetch(429, {
      error: {
        message: 'Rate limit reached for model `openai/gpt-oss-20b` in organization `org_01abcdefghijklmnopqrstuvwx` service tier `on_demand` on tokens per minute (TPM): Limit 8000, Used 7489, Requested 1222. Please try again in 5.3325s.',
        type: 'tokens',
        code: 'rate_limit_exceeded',
      },
    });
    const err = await callModel({ preset: groq, apiKey: 'gk', model: 'x', messages }).catch((e) => e);
    expect(err).toMatchObject({ status: 429, retryable: true, retryAfterMs: 5333 });
    expect(err.message).not.toMatch(/org_01abc/);
    expect(err.message).toContain('org_…');
  });
});

describe('call time limit', () => {
  it('gives up on a call that never answers, with a TimeoutError', async () => {
    vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(init.signal?.reason))),
    ));
    const err = await callModel({ preset: groq, apiKey: 'gk', model: 'x', messages, timeoutMs: 20 }).catch((e) => e);
    expect(err).toMatchObject({ name: 'TimeoutError' });
  });
});

describe('daily limits', () => {
  it('does not retry a used-up daily token quota', async () => {
    // The shape Groq returned on 29 Nov 2026 (organisation id replaced).
    stubFetch(429, {
      error: {
        message: 'Rate limit reached for model `openai/gpt-oss-20b` in organization `org_01abcdefghijklmnopqrstuvwx` service tier `on_demand` on tokens per day (TPD): Limit 200000, Used 199743, Requested 1100. Please try again in 1m44.112s.',
        type: 'tokens',
        code: 'rate_limit_exceeded',
      },
    });
    const err = await callModel({ preset: groq, apiKey: 'gk', model: 'x', messages }).catch((e) => e);
    expect(err).toMatchObject({ status: 429, retryable: false });
    expect(err.message).toMatch(/daily limit/);
    expect(err.message).not.toMatch(/org_01abc/);
  });
});

describe('rate-limit hints', () => {
  it.each([
    ['5', '', 5000],
    [null, 'Please try again in 5.3325s.', 5333],
    [null, 'Please try again in 820ms.', 820],
    [null, 'Please try again in 1m5.5s.', 65500],
    [null, 'Slow down.', undefined],
  ])('header %j / text %j → %j ms', (header, text, ms) => {
    expect(retryAfterFrom(header, text)).toBe(ms);
  });

  it('redacts organisation ids', () => {
    expect(redactAccountIds('in organization `org_01zzzzzzzzzzzzzzzzzzzzzzzz` service')).toBe('in organization `org_…` service');
  });
});

describe('token usage', () => {
  it('reads Bedrock Converse usage', async () => {
    stubFetch(200, CONVERSE_RESPONSE);
    await expect(callModelWithUsage({ preset: bedrock, apiKey: 'k', model: 'm', messages, env })).resolves.toEqual({
      text: 'Clear argument, thin evidence.\nSCORE: 4',
      usage: { inputTokens: 612, outputTokens: 14 },
    });
  });

  it('reads OpenAI-compatible usage', async () => {
    stubFetch(200, GROQ_RESPONSE);
    await expect(callModelWithUsage({ preset: groq, apiKey: 'gk', model: 'x', messages })).resolves.toEqual({
      text: 'SCORE: 3',
      usage: { inputTokens: 618, outputTokens: 4 },
    });
  });

  it('leaves usage out when the provider does not report it, or reports nonsense', async () => {
    stubFetch(200, { choices: [{ message: { content: 'SCORE: 2' } }] });
    await expect(callModelWithUsage({ preset: groq, apiKey: 'gk', model: 'x', messages })).resolves.toEqual({ text: 'SCORE: 2' });
    stubFetch(200, { ...CONVERSE_RESPONSE, usage: { inputTokens: -1, outputTokens: 'many' } });
    await expect(callModelWithUsage({ preset: bedrock, apiKey: 'k', model: 'm', messages, env })).resolves.not.toHaveProperty('usage');
  });

  it('keeps callModel returning the text alone', async () => {
    stubFetch(200, GROQ_RESPONSE);
    await expect(callModel({ preset: groq, apiKey: 'gk', model: 'x', messages })).resolves.toBe('SCORE: 3');
  });
});
