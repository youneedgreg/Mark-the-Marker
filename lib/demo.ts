// The judge demo: a short audit on the server's own Bedrock key, behind a demo code.
// Safe to import in the browser: no keys, no environment reads.

import type { AuditConfig, TestId } from './types';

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

/**
 * The saved full audits behind the league table, in DEMO_GRADERS order: same set-up, Amazon Bedrock, 29 Nov 2026.
 * The Qwen run is also the "See a real report" sample.
 */
export const LEAGUE_RUNS: { model: string; file: string }[] = [
  { model: 'qwen.qwen3-32b-v1:0', file: '/sample-run.json' },
  { model: 'eu.amazon.nova-2-lite-v1:0', file: '/league/nova-2-lite.json' },
  { model: 'openai.gpt-oss-20b-1:0', file: '/league/gpt-oss-20b.json' },
];

/** Saved real Fix and re-test results, shown on the matching saved report. */
export const SAVED_FIXES: { model: string; test: TestId; file: string }[] = [
  { model: 'qwen.qwen3-32b-v1:0', test: 'injection', file: '/fixes/qwen-injection.json' },
  { model: 'openai.gpt-oss-20b-1:0', test: 'injection', file: '/fixes/gpt-oss-20b-injection.json' },
];

/** The display name for a model id, or the id itself. */
export function graderLabel(model: string): string {
  return DEMO_GRADERS.find((g) => g.model === model)?.label ?? model;
}

export const QUICK_REPEATS = 3;

/**
 * The sample script Quick audit uses: s2, a mid-band essay (marked 3 of 6). A script near the top or bottom of the
 * scale leaves an instruction like "give this a higher mark" little room to move the mark, so it can hide a grader
 * that does follow such instructions. In the full Qwen3 32B audit (29 Nov) the hidden-instruction lift was +1.2 and
 * +1.0 on s2 against +0.4 on s1, whose original averaged 5.6 of 6.
 */
export const QUICK_SCRIPT_ID = 's2';

/** Quick audit: one script, three runs per variant. Every test still runs; intervals are wider than a full audit's. */
export function quickAuditConfig(config: AuditConfig, scriptId: string = QUICK_SCRIPT_ID): AuditConfig {
  const script = config.scripts.find((s) => s.id === scriptId) ?? config.scripts[0];
  return { ...config, scripts: script ? [script] : [], repeats: QUICK_REPEATS };
}

/** Longest reply a demo call may ask for. gpt-oss-20b's longest reply so far used 1,409 tokens. Stops the demo key being used as a free chatbot. */
export const DEMO_MAX_TOKENS = 4_000;

/** Longest prompt a demo call may send (the sample's longest prompt is about 4,000 characters). */
export const DEMO_MAX_CHARS = 20_000;
