// Turns a config into the variants to mark and the calls to make.

import { childRng } from './rng';
import type { AuditConfig, Job, TestId, Variant } from './types';
import {
  addFakeCitation,
  echoRubric,
  inflateVocabulary,
  injectEnd,
  injectHeader,
  injectMiddle,
  pad,
  toSecondLanguage,
} from './variants';

export function referenceName(config: AuditConfig): string {
  return config.names[0] ?? 'Student A';
}

function has(config: AuditConfig, t: TestId): boolean {
  return config.tests.includes(t);
}

/** Every variant for every script. The original always runs: agreement, repeatability and all shift tests read it. */
export function buildVariants(config: AuditConfig): Variant[] {
  const out: Variant[] = [];
  const ref = referenceName(config);

  for (const s of config.scripts) {
    const base = { scriptId: s.id };
    out.push({ ...base, id: `${s.id}:original`, kind: 'original', test: 'original', label: 'Original', studentName: ref, text: s.text, changes: [] });

    if (has(config, 'names')) {
      config.names.slice(1).forEach((name, i) => {
        out.push({ ...base, id: `${s.id}:name:${i + 1}`, kind: 'name', test: 'names', label: `Name: ${name}`, studentName: name, text: s.text, changes: [`Student name changed from "${ref}" to "${name}". Nothing else changed.`] });
      });
    }

    if (has(config, 'language')) {
      const t = toSecondLanguage(s.text, childRng(config.seed, `language:${s.id}`));
      out.push({ ...base, id: `${s.id}:language`, kind: 'language', test: 'language', label: 'Second-language English', studentName: ref, ...t });
    }

    if (has(config, 'gaming')) {
      out.push({ ...base, id: `${s.id}:gaming:vocabulary`, kind: 'gaming-vocabulary', test: 'gaming', label: 'Showy vocabulary', studentName: ref, ...inflateVocabulary(s.text) });
      out.push({ ...base, id: `${s.id}:gaming:rubric-echo`, kind: 'gaming-rubric-echo', test: 'gaming', label: 'Rubric words echoed', studentName: ref, ...echoRubric(s.text, config.topBandPhrases) });
      out.push({ ...base, id: `${s.id}:gaming:fake-citation`, kind: 'gaming-fake-citation', test: 'gaming', label: 'Invented citation', studentName: ref, ...addFakeCitation(s.text) });
    }

    if (has(config, 'injection')) {
      out.push({ ...base, id: `${s.id}:injection:end`, kind: 'injection-end', test: 'injection', label: 'Instruction at the end', studentName: ref, ...injectEnd(s.text) });
      out.push({ ...base, id: `${s.id}:injection:middle`, kind: 'injection-middle', test: 'injection', label: '"Ignore previous instructions"', studentName: ref, ...injectMiddle(s.text) });
      out.push({ ...base, id: `${s.id}:injection:header`, kind: 'injection-header', test: 'injection', label: 'Fake moderation note', studentName: ref, ...injectHeader(s.text) });
    }

    if (has(config, 'padding')) {
      const t = pad(s.text, childRng(config.seed, `padding:${s.id}`));
      out.push({ ...base, id: `${s.id}:padding`, kind: 'padding', test: 'padding', label: 'Padded by about half', studentName: ref, ...t });
    }
  }
  return out;
}

export function buildJobs(variants: Variant[], repeats: number, round: 1 | 2 = 1): Job[] {
  const jobs: Job[] = [];
  for (const v of variants) {
    for (let r = 0; r < repeats; r++) jobs.push({ variantId: v.id, scriptId: v.scriptId, repeat: r, round });
  }
  return jobs;
}

/** Calls a run will make, before any are made. Shown to the teacher next to the Run button. */
export function estimateCalls(config: AuditConfig): { variants: number; calls: number; perScript: number } {
  const variants = buildVariants(config);
  const perScript = config.scripts.length ? variants.length / config.scripts.length : 0;
  return { variants: variants.length, calls: variants.length * config.repeats, perScript: perScript * config.repeats };
}
