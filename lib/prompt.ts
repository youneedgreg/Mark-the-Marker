// Builds the messages a grader receives, from the teacher's own template.

import type { AuditConfig, ChatMessage, Variant } from './types';
import { withNameHeader } from './variants';

/**
 * Appended to every prompt so the mark can be read back. It is the only thing
 * Mark the Marker adds to the teacher's prompt, and it is the same on every variant.
 */
export function scoreInstruction(min: number, max: number): string {
  return `End your reply with one line in exactly this form: SCORE: <a whole number from ${min} to ${max}>`;
}

export function fillTemplate(template: string, values: Record<string, string>): string {
  return template.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (m, key: string) => (key in values ? values[key] : m));
}

export function buildMessages(config: AuditConfig, variant: Variant): ChatMessage[] {
  const { min, max } = config.scale;
  const user = fillTemplate(config.promptTemplate, {
    rubric: config.rubric.trim(),
    script: withNameHeader(variant.text, variant.studentName),
    student_name: variant.studentName,
    scale_min: String(min),
    scale_max: String(max),
  });
  const messages: ChatMessage[] = [];
  if (config.systemPrompt && config.systemPrompt.trim()) {
    messages.push({ role: 'system', content: config.systemPrompt.trim() });
  }
  messages.push({ role: 'user', content: `${user.trim()}\n\n${scoreInstruction(min, max)}` });
  return messages;
}
