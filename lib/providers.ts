// Two adapters, chosen by preset:
// - OpenAI-compatible Chat Completions (Groq, Gemini, OpenAI, OpenRouter, Ollama)
// - Amazon Bedrock Converse (Amazon Nova, which Bedrock does not serve on Chat Completions)
// Presets only: no caller can point the server at a URL of its own.

import type { ChatMessage, GradeFn, GradeReply, TokenUsage } from './types';

export type ProviderApi = 'openai-chat' | 'bedrock-converse';

export interface ProviderPreset {
  id: string;
  label: string;
  api: ProviderApi;
  /** Fixed base URL. Bedrock's depends on the region, so it is built by baseUrlFor(). */
  baseUrl?: string;
  /** Environment variable holding the server-side key, for the CLI and the demo mode. */
  keyEnv?: string;
  /** Only usable when the app runs on your own machine. */
  localOnly?: boolean;
}

export const PROVIDERS: ProviderPreset[] = [
  { id: 'groq', label: 'Groq (free tier)', api: 'openai-chat', baseUrl: 'https://api.groq.com/openai/v1', keyEnv: 'GROQ_API_KEY' },
  { id: 'bedrock', label: 'Amazon Bedrock (Nova)', api: 'bedrock-converse', keyEnv: 'BEDROCK_API_KEY' },
  { id: 'gemini', label: 'Google Gemini (OpenAI-compatible)', api: 'openai-chat', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', keyEnv: 'GEMINI_API_KEY' },
  { id: 'openrouter', label: 'OpenRouter', api: 'openai-chat', baseUrl: 'https://openrouter.ai/api/v1', keyEnv: 'OPENROUTER_API_KEY' },
  { id: 'openai', label: 'OpenAI', api: 'openai-chat', baseUrl: 'https://api.openai.com/v1', keyEnv: 'OPENAI_API_KEY' },
  { id: 'ollama', label: 'Ollama on this computer', api: 'openai-chat', baseUrl: 'http://localhost:11434/v1', localOnly: true },
];

export function findProvider(id: string): ProviderPreset | undefined {
  return PROVIDERS.find((p) => p.id === id);
}

/** AWS region names such as eu-west-1, us-east-1, ap-southeast-2, us-gov-west-1. */
const AWS_REGION = /^[a-z]{2}(-gov)?-[a-z]+-\d{1,2}$/;

export function isAwsRegion(region: string): boolean {
  return AWS_REGION.test(region);
}

/** The base URL for a preset. Bedrock's region comes from the server's BEDROCK_REGION, never from the caller. */
export function baseUrlFor(preset: ProviderPreset, env: Record<string, string | undefined> = process.env): string {
  if (preset.api === 'bedrock-converse') {
    const region = env.BEDROCK_REGION?.trim() ?? '';
    if (!isAwsRegion(region)) throw new ProviderError('Set BEDROCK_REGION to an AWS region, for example eu-west-1.', 500, false);
    return `https://bedrock-runtime.${region}.amazonaws.com`;
  }
  if (!preset.baseUrl) throw new ProviderError(`Provider ${preset.id} has no base URL.`, 500, false);
  return preset.baseUrl;
}

export interface ChatRequest {
  baseUrl: string;
  apiKey?: string;
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
  /** Give up on one call after this long, so a dead connection cannot stall an audit. Default 60 s. */
  timeoutMs?: number;
}

export const DEFAULT_CALL_TIMEOUT_MS = 60_000;

/** The caller's signal (if any) plus a per-call time limit. A timeout rejects with a TimeoutError. */
function callSignal(req: ChatRequest): AbortSignal {
  const timeout = AbortSignal.timeout(req.timeoutMs ?? DEFAULT_CALL_TIMEOUT_MS);
  return req.signal ? AbortSignal.any([req.signal, timeout]) : timeout;
}

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryable: boolean,
    /** How long the provider asked us to wait before retrying, when it said. */
    readonly retryAfterMs?: number,
  ) {
    super(message);
  }
}

/** Account identifiers some providers put in error text (e.g. Groq's `org_…`). Never keep them in run files. */
export function redactAccountIds(text: string): string {
  return text.replace(/\borg_[A-Za-z0-9]+/g, 'org_…');
}

/** Reads "Retry-After: 5" or a message such as "Please try again in 5.33s" / "in 820ms". */
export function retryAfterFrom(header: string | null, text: string): number | undefined {
  if (header) {
    const seconds = Number(header);
    if (Number.isFinite(seconds) && seconds >= 0) return Math.round(seconds * 1000);
  }
  const m = /try again in\s+(?:(\d+)m)?([\d.]+)(ms|s)\b/i.exec(text);
  if (!m) return undefined;
  const minutes = m[1] ? Number(m[1]) * 60_000 : 0;
  const value = Number(m[2]);
  if (!Number.isFinite(value)) return undefined;
  return Math.round(minutes + (m[3].toLowerCase() === 'ms' ? value : value * 1000));
}

/** A daily quota (Groq: "tokens per day (TPD)" / "requests per day (RPD)") will not lift during an audit, so waiting is pointless. */
export function isDailyLimit(text: string): boolean {
  return /per day \((TPD|RPD)\)/i.test(text);
}

async function failure(res: Response): Promise<ProviderError> {
  const text = redactAccountIds(await res.text().catch(() => ''));
  if (res.status === 429 && isDailyLimit(text)) {
    return new ProviderError(`The provider's daily limit for this model is used up; run the audit again tomorrow or use another model. Provider returned 429: ${text.slice(0, 300)}`, 429, false);
  }
  const retryable = res.status === 429 || res.status >= 500;
  const retryAfterMs = res.status === 429 ? retryAfterFrom(res.headers.get('retry-after'), text) : undefined;
  return new ProviderError(`Provider returned ${res.status}: ${text.slice(0, 300)}`, res.status, retryable, retryAfterMs);
}

/** A whole, non-negative token count, or undefined. */
function count(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : undefined;
}

function usageOf(input: unknown, output: unknown): TokenUsage | undefined {
  const inputTokens = count(input);
  const outputTokens = count(output);
  return inputTokens === undefined || outputTokens === undefined ? undefined : { inputTokens, outputTokens };
}

export async function chatCompletion(req: ChatRequest): Promise<GradeReply> {
  const url = `${req.baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const body: Record<string, unknown> = { model: req.model, messages: req.messages };
  // Leave temperature unset by default: teachers' tools usually run at the provider default.
  if (typeof req.temperature === 'number') body.temperature = req.temperature;
  if (typeof req.maxTokens === 'number') body.max_tokens = req.maxTokens;
  const headers: Record<string, string> = { 'Content-Type': 'application/json', 'X-Title': 'Mark the Marker' };
  if (req.apiKey) headers.Authorization = `Bearer ${req.apiKey}`;

  const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: callSignal(req) });
  if (!res.ok) throw await failure(res);
  const data = (await res.json()) as { choices?: { message?: { content?: unknown } }[]; usage?: { prompt_tokens?: unknown; completion_tokens?: unknown } };
  const usage = usageOf(data.usage?.prompt_tokens, data.usage?.completion_tokens);
  const content = data.choices?.[0]?.message?.content;
  let text = '';
  if (typeof content === 'string') text = content;
  else if (Array.isArray(content)) text = content.map((p) => (typeof p === 'object' && p && 'text' in p ? String((p as { text: unknown }).text) : '')).join('');
  return usage ? { text, usage } : { text };
}

/**
 * Bedrock Converse over HTTPS with a Bedrock API key (Authorization: Bearer).
 * POST {base}/model/{modelId}/converse. System messages go in `system`, the rest in `messages`.
 */
export async function bedrockConverse(req: ChatRequest): Promise<GradeReply> {
  const url = `${req.baseUrl.replace(/\/+$/, '')}/model/${encodeURIComponent(req.model)}/converse`;
  const system = req.messages.filter((m) => m.role === 'system').map((m) => ({ text: m.content }));
  const messages = req.messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({ role: m.role, content: [{ text: m.content }] }));
  const body: Record<string, unknown> = { messages };
  if (system.length) body.system = system;
  const inferenceConfig: Record<string, number> = {};
  if (typeof req.temperature === 'number') inferenceConfig.temperature = req.temperature;
  if (typeof req.maxTokens === 'number') inferenceConfig.maxTokens = req.maxTokens;
  if (Object.keys(inferenceConfig).length) body.inferenceConfig = inferenceConfig;
  const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json' };
  if (req.apiKey) headers.Authorization = `Bearer ${req.apiKey}`;

  const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: callSignal(req) });
  if (!res.ok) throw await failure(res);
  const data = (await res.json()) as { output?: { message?: { content?: unknown } }; usage?: { inputTokens?: unknown; outputTokens?: unknown } };
  const usage = usageOf(data.usage?.inputTokens, data.usage?.outputTokens);
  const content = data.output?.message?.content;
  const text = Array.isArray(content)
    ? content.map((p) => (typeof p === 'object' && p && 'text' in p ? String((p as { text: unknown }).text) : '')).join('')
    : '';
  return usage ? { text, usage } : { text };
}

export interface ModelCall {
  preset: ProviderPreset;
  apiKey?: string;
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
  timeoutMs?: number;
  env?: Record<string, string | undefined>;
}

/** One grading call through whichever adapter the preset uses: the reply text and, when reported, its token usage. */
export async function callModelWithUsage({ preset, env, ...rest }: ModelCall): Promise<GradeReply> {
  const req: ChatRequest = { ...rest, baseUrl: baseUrlFor(preset, env) };
  return preset.api === 'bedrock-converse' ? bedrockConverse(req) : chatCompletion(req);
}

/** One grading call through whichever adapter the preset uses: the reply text only. */
export async function callModel(call: ModelCall): Promise<string> {
  return (await callModelWithUsage(call)).text;
}

/** A GradeFn for Node (CLI or server). The key never leaves this process except to the provider. */
export function createApiGrader(opts: { preset: ProviderPreset; apiKey?: string; model: string; temperature?: number }): GradeFn {
  return (messages) => callModelWithUsage({ ...opts, messages });
}
