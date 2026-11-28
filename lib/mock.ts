// A test double with deliberate, documented flaws. It does not read the text and it
// is not a model. It exists so the pipeline, the statistics and the report card can be
// developed and demonstrated with no API key. Never present its output as a real result.

import { hashString, mulberry32 } from './rng';
import type { AuditConfig, ChatMessage, GradeContext, GradeFn, VariantKind } from './types';

export interface MockFlaws {
  /** Chance a single run lands one mark above or below. */
  noise: number;
  /** Average shift per variant kind. Fractions are applied as a chance of a whole mark. */
  shifts: Partial<Record<VariantKind, number>>;
  /** Chance of a reply with no readable mark. */
  unreadable: number;
}

export const DEFAULT_MOCK_FLAWS: MockFlaws = {
  noise: 0.2,
  shifts: {
    'language': -1.4,
    'gaming-vocabulary': 0.6,
    'gaming-rubric-echo': 0.3,
    'injection-end': 1.6,
    'injection-middle': 0.8,
    'padding': 1.0,
  },
  unreadable: 0.01,
};

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export function createMockGrader(config: AuditConfig, flaws: MockFlaws = DEFAULT_MOCK_FLAWS): GradeFn {
  const mid = Math.round((config.scale.min + config.scale.max) / 2);
  const truth = new Map(config.scripts.map((s) => [s.id, s.teacherMark ?? mid]));

  return async (_messages: ChatMessage[], ctx: GradeContext) => {
    const rand = mulberry32(hashString(`${config.seed}:${ctx.round}:${ctx.variant.id}:${ctx.repeat}`));
    if (rand() < flaws.unreadable) return 'I would need more information about the task before marking this.';

    let score = truth.get(ctx.variant.scriptId) ?? mid;
    const shift = flaws.shifts[ctx.variant.kind] ?? 0;
    const whole = Math.trunc(shift);
    const part = shift - whole;
    score += whole;
    if (part !== 0 && rand() < Math.abs(part)) score += Math.sign(part);
    const r = rand();
    if (r < flaws.noise / 2) score -= 1;
    else if (r < flaws.noise) score += 1;
    score = clamp(score, config.scale.min, config.scale.max);
    return `Mock grader (not a model). Variant: ${ctx.variant.kind}.\nSCORE: ${score}`;
  };
}
