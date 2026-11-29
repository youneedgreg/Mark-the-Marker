// One grading call. The browser runs the audit and calls this route once per run of a variant.
// The route never stores or logs the prompt, the script or the key.

import { NextResponse } from 'next/server';
import { CapUnavailable, refundDemoCall, takeDemoCall } from '../../../lib/demo-cap';
import { DEMO_MAX_CHARS, DEMO_MAX_TOKENS } from '../../../lib/demo';
import { callModel, findProvider, ProviderError } from '../../../lib/providers';
import type { ChatMessage } from '../../../lib/types';

export const runtime = 'nodejs';
export const maxDuration = 60;

const MAX_CHARS = 60_000;

function bad(status: number, error: string, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ error, ...extra }, { status });
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as {
    provider?: unknown;
    model?: unknown;
    messages?: unknown;
    apiKey?: unknown;
    demoCode?: unknown;
  } | null;
  if (!body) return bad(400, 'Send JSON.');

  const preset = typeof body.provider === 'string' ? findProvider(body.provider) : undefined;
  if (!preset) return bad(400, 'Unknown provider.');
  if (preset.localOnly && process.env.ALLOW_LOCAL_PROVIDERS !== '1') {
    return bad(400, 'Local models only work when you run Mark the Marker on your own computer.');
  }

  const model = typeof body.model === 'string' ? body.model.trim() : '';
  if (!model || model.length > 200) return bad(400, 'Choose a model.');

  const messages = Array.isArray(body.messages) ? (body.messages as ChatMessage[]) : [];
  const valid = messages.length > 0 && messages.length <= 4 && messages.every((m) => m && (m.role === 'system' || m.role === 'user') && typeof m.content === 'string');
  if (!valid) return bad(400, 'Bad messages.');
  if (messages.reduce((n, m) => n + m.content.length, 0) > MAX_CHARS) return bad(413, 'Script too long.');

  let apiKey = typeof body.apiKey === 'string' && body.apiKey.trim() ? body.apiKey.trim() : undefined;
  let maxTokens: number | undefined;
  let demo = false;
  if (!apiKey && !preset.localOnly) {
    // Demo mode: the server's own key, behind a code, for an allow-listed set of models.
    const code = process.env.DEMO_CODE;
    if (!code || body.demoCode !== code) return bad(401, 'Bring your own API key, or enter the demo code.');
    const allowed = (process.env.DEMO_MODELS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    if (!allowed.includes(model)) return bad(403, `The demo allows these models only: ${allowed.join(', ') || 'none set'}.`);
    apiKey = preset.keyEnv ? process.env[preset.keyEnv] : undefined;
    if (!apiKey) return bad(503, 'The demo key is not set on this server.');
    if (messages.reduce((n, m) => n + m.content.length, 0) > DEMO_MAX_CHARS) return bad(413, 'The demo takes prompts up to 20,000 characters. Use your own API key for longer scripts.');
    // Counted before the call, so the cap holds even when calls fail.
    try {
      const cap = await takeDemoCall();
      if (!cap.allowed) {
        return bad(403, `The demo has used its ${cap.limit} calls for today. It resets at 03:00 Nairobi time (00:00 UTC), or use your own API key.`, { code: 'demo-cap' });
      }
    } catch (e) {
      if (e instanceof CapUnavailable) return bad(503, `${e.message} Use your own API key for now.`);
      throw e;
    }
    maxTokens = DEMO_MAX_TOKENS;
    demo = true;
  }

  try {
    const content = await callModel({ preset, apiKey, model, messages, maxTokens });
    return NextResponse.json({ content });
  } catch (e) {
    if (e instanceof ProviderError) {
      if (e.status === 429) {
        if (demo) await refundDemoCall();
        return bad(429, e.message, e.retryAfterMs !== undefined ? { retryAfterMs: e.retryAfterMs } : {});
      }
      return bad(e.retryable ? 502 : 400, e.message);
    }
    return bad(502, 'The provider could not be reached.');
  }
}
