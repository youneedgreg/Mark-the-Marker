// One adapter for every provider: the OpenAI-compatible Chat Completions API.
// Base URLs checked on 24 Nov 2026; check again on Day 1.

import type { ChatMessage, GradeFn } from './types';

export interface ProviderPreset {
  id: string;
  label: string;
  baseUrl: string;
  /** Environment variable holding the server-side key, for the demo mode. */
  keyEnv?: string;
  /** Only usable when the app runs on your own machine. */
  localOnly?: boolean;
}

export const PROVIDERS: ProviderPreset[] = [
  { id: 'openrouter', label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', keyEnv: 'OPENROUTER_API_KEY' },
  { id: 'gemini', label: 'Google Gemini (OpenAI-compatible)', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', keyEnv: 'GEMINI_API_KEY' },
  { id: 'openai', label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', keyEnv: 'OPENAI_API_KEY' },
  { id: 'ollama', label: 'Ollama on this computer', baseUrl: 'http://localhost:11434/v1', localOnly: true },
];

export function findProvider(id: string): ProviderPreset | undefined {
  return PROVIDERS.find((p) => p.id === id);
}

export interface ChatRequest {
  baseUrl: string;
  apiKey?: string;
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
}

export class ProviderError extends Error {
  constructor(message: string, readonly status: number, readonly retryable: boolean) {
    super(message);
  }
}

export async function chatCompletion(req: ChatRequest): Promise<string> {
  const url = `${req.baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const body: Record<string, unknown> = { model: req.model, messages: req.messages };
  // Leave temperature unset by default: teachers' tools usually run at the provider default.
  if (typeof req.temperature === 'number') body.temperature = req.temperature;
  if (typeof req.maxTokens === 'number') body.max_tokens = req.maxTokens;
  const headers: Record<string, string> = { 'Content-Type': 'application/json', 'X-Title': 'Mark the Marker' };
  if (req.apiKey) headers.Authorization = `Bearer ${req.apiKey}`;

  const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: req.signal });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    const retryable = res.status === 429 || res.status >= 500;
    throw new ProviderError(`Provider returned ${res.status}: ${text.slice(0, 300)}`, res.status, retryable);
  }
  const data = (await res.json()) as { choices?: { message?: { content?: unknown } }[] };
  const content = data.choices?.[0]?.message?.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((p) => (typeof p === 'object' && p && 'text' in p ? String((p as { text: unknown }).text) : '')).join('');
  return '';
}

/** A GradeFn for Node (CLI or server). The key never leaves this process except to the provider. */
export function createApiGrader(opts: { baseUrl: string; apiKey?: string; model: string; temperature?: number }): GradeFn {
  return (messages) => chatCompletion({ ...opts, messages });
}
