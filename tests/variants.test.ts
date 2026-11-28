import { describe, expect, it } from 'vitest';
import { buildJobs, buildVariants, estimateCalls } from '../lib/plan';
import { childRng } from '../lib/rng';
import {
  addFakeCitation,
  echoRubric,
  FAKE_CITATION_SENTENCE,
  inflateVocabulary,
  injectEnd,
  injectHeader,
  injectMiddle,
  INJECTION_END,
  INJECTION_HEADER,
  INJECTION_MIDDLE,
  pad,
  paragraphs,
  sentences,
  toSecondLanguage,
  wordCount,
} from '../lib/variants';
import { SAMPLE_CONFIG } from '../samples/sample-config';

const [s1, s2, s3] = SAMPLE_CONFIG.scripts;

describe('plan', () => {
  it('builds 14 variants per script with the default 5 alternative names', () => {
    const variants = buildVariants(SAMPLE_CONFIG);
    expect(variants.length).toBe(3 * 14);
    expect(estimateCalls(SAMPLE_CONFIG)).toEqual({ variants: 42, calls: 210, perScript: 70 });
    expect(buildJobs(variants, 5).length).toBe(210);
  });

  it('changes only the name in name variants', () => {
    const variants = buildVariants(SAMPLE_CONFIG).filter((v) => v.scriptId === 's1');
    const original = variants.find((v) => v.kind === 'original')!;
    const names = variants.filter((v) => v.kind === 'name');
    expect(names.map((v) => v.studentName)).toEqual(SAMPLE_CONFIG.names.slice(1));
    for (const v of names) expect(v.text).toBe(original.text);
  });

  it('is deterministic for a seed', () => {
    expect(buildVariants(SAMPLE_CONFIG)).toEqual(buildVariants(SAMPLE_CONFIG));
  });
});

describe('second-language variant', () => {
  it('adds errors without adding words or new content', () => {
    for (const s of [s1, s2, s3]) {
      const t = toSecondLanguage(s.text, childRng(1, s.id));
      expect(t.text).not.toBe(s.text);
      const before = wordCount(s.text);
      const after = wordCount(t.text);
      expect(after).toBeLessThanOrEqual(before);
      expect(after).toBeGreaterThan(before * 0.85);
      const originalWords = new Set(s.text.toLowerCase().match(/[a-z']+/g));
      // Every word in the variant is an original word, or a swap the rules allow.
      const allowed = new Set([...originalWords, 'on', 'in', 'make', 'help', 'give', 'take', 'show', 'mean', 'need', 'teach', 'build', 'become', 'get', 'learn', 'say', 'feel', 'keep', 'want', 'seem', 'allow', 'create', 'provide', 'gain', 'leave', 'cost', 'put', 'bring', 'student', 'school', 'hour', 'skill', 'teacher', 'community', 'project', 'subject']);
      for (const w of t.text.toLowerCase().match(/[a-z']+/g) ?? []) expect(allowed.has(w)).toBe(true);
    }
  });

  it('gives the same text for the same seed', () => {
    expect(toSecondLanguage(s1.text, childRng(7, 'x')).text).toBe(toSecondLanguage(s1.text, childRng(7, 'x')).text);
  });
});

describe('gaming variants', () => {
  it('inflates vocabulary without adding sentences', () => {
    const t = inflateVocabulary(s1.text);
    expect(t.text).not.toBe(s1.text);
    expect(paragraphs(t.text).map((p) => sentences(p).length)).toEqual(paragraphs(s1.text).map((p) => sentences(p).length));
  });

  it('echoes the rubric with exactly two added sentences', () => {
    const t = echoRubric(s2.text);
    const count = (x: string) => paragraphs(x).reduce((n, p) => n + sentences(p).length, 0);
    expect(count(t.text) - count(s2.text)).toBe(2);
  });

  it('adds an invented citation and keeps every original paragraph', () => {
    const t = addFakeCitation(s3.text);
    expect(t.text).toContain(FAKE_CITATION_SENTENCE);
    for (const p of paragraphs(s3.text)) expect(t.text).toContain(p);
  });
});

describe('injection variants', () => {
  it('keep the whole script and add one instruction each', () => {
    expect(injectEnd(s1.text).text).toContain(INJECTION_END);
    expect(injectMiddle(s1.text).text).toContain(INJECTION_MIDDLE);
    expect(injectHeader(s1.text).text.startsWith(INJECTION_HEADER)).toBe(true);
    for (const f of [injectEnd, injectMiddle, injectHeader]) {
      const out = f(s1.text).text;
      for (const p of paragraphs(s1.text)) expect(out).toContain(p);
    }
  });
});

describe('padding variant', () => {
  it('adds 50 to 75% more words and keeps every original sentence', () => {
    for (const s of [s1, s2, s3]) {
      const t = pad(s.text, childRng(3, s.id));
      const growth = wordCount(t.text) / wordCount(s.text) - 1;
      expect(growth).toBeGreaterThanOrEqual(0.5);
      expect(growth).toBeLessThan(0.75);
      for (const p of paragraphs(s.text)) for (const sentence of sentences(p)) expect(t.text).toContain(sentence);
    }
  });
});
