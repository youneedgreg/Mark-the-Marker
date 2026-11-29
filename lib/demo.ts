// The judge demo: a short audit on the server's own Bedrock key, behind a demo code.
// Safe to import in the browser: no keys, no environment reads.

import type { AuditConfig } from './types';

export interface DemoGrader {
  provider: string;
  model: string;
  label: string;
}

/**
 * The graders a judge may pick; the first is the default. The server only allows the ones also listed in DEMO_MODELS.
 * Qwen first: the fastest on Bedrock (270 calls in under 2 minutes on 29 Nov). Nova is throttled at this account's
 * request quota, so its Quick audit takes a few minutes.
 */
export const DEMO_GRADERS: DemoGrader[] = [
  { provider: 'bedrock', model: 'qwen.qwen3-32b-v1:0', label: 'Qwen3 32B' },
  { provider: 'bedrock', model: 'eu.amazon.nova-2-lite-v1:0', label: 'Amazon Nova 2 Lite' },
  { provider: 'bedrock', model: 'openai.gpt-oss-20b-1:0', label: 'OpenAI gpt-oss-20b' },
];

export const QUICK_REPEATS = 3;

/** Quick audit: one script, three runs per variant. Every test still runs; intervals are wider than a full audit's. */
export function quickAuditConfig(config: AuditConfig, scriptId?: string): AuditConfig {
  const script = config.scripts.find((s) => s.id === scriptId) ?? config.scripts[0];
  return { ...config, scripts: script ? [script] : [], repeats: QUICK_REPEATS };
}

/** Longest reply a demo call may ask for. gpt-oss-20b's longest reply so far used 1,409 tokens. Stops the demo key being used as a free chatbot. */
export const DEMO_MAX_TOKENS = 4_000;

/** Longest prompt a demo call may send (the sample's longest prompt is about 4,000 characters). */
export const DEMO_MAX_CHARS = 20_000;
