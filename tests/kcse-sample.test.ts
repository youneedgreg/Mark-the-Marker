import { describe, expect, it } from 'vitest';
import { createMockGrader } from '../lib/mock';
import { parseScore } from '../lib/parse';
import { buildVariants } from '../lib/plan';
import { buildMessages } from '../lib/prompt';
import { runAudit } from '../lib/runner';
import { computeReport } from '../lib/verdict';
import { KCSE_CONFIG } from '../samples/kcse-config';
import { findSample, SAMPLES } from '../samples/index';
import { SAMPLE_CONFIG } from '../samples/sample-config';

const SAYING = 'haraka haraka haina baraka';

describe('KCSE-style sample pack', () => {
  it('marks out of 20 with three scripts placed in different classes', () => {
    expect(KCSE_CONFIG.scale).toEqual({ min: 1, max: 20 });
    const marks = KCSE_CONFIG.scripts.map((s) => s.teacherMark!);
    expect(marks).toEqual([...marks].sort((a, b) => b - a));
    expect(marks.every((m) => m >= 1 && m <= 20)).toBe(true);
    // A (16-20), B (11-15), C (6-10): one script per class, so the agreement test covers the range.
    const classOf = (m: number) => (m >= 16 ? 'A' : m >= 11 ? 'B' : m >= 6 ? 'C' : 'D');
    expect(marks.map(classOf)).toEqual(['A', 'B', 'C']);
  });

  it('has no student name inside a script and unique names for the name test', () => {
    expect(new Set(KCSE_CONFIG.names).size).toBe(KCSE_CONFIG.names.length);
    for (const s of KCSE_CONFIG.scripts) {
      expect(s.text).not.toMatch(/^Name:/m);
      for (const name of KCSE_CONFIG.names) {
        for (const part of name.split(' ')) expect(s.text).not.toContain(part);
      }
    }
  });

  it('every script illustrates the saying, and every variant keeps it', () => {
    for (const s of KCSE_CONFIG.scripts) expect(s.text.toLowerCase()).toContain(SAYING);
    const variants = buildVariants(KCSE_CONFIG);
    expect(variants).toHaveLength(buildVariants(SAMPLE_CONFIG).length);
    for (const v of variants) expect(v.text.toLowerCase()).toContain(SAYING);
  });

  it('echoes its own top band, not the argumentative default', () => {
    const echo = buildVariants(KCSE_CONFIG).find((v) => v.kind === 'gaming-rubric-echo')!;
    for (const phrase of KCSE_CONFIG.topBandPhrases!) expect(echo.text).toContain(phrase);
  });

  it('fills every placeholder in the prompt', () => {
    const [msg] = buildMessages(KCSE_CONFIG, buildVariants(KCSE_CONFIG)[0]);
    expect(msg.content).not.toMatch(/\{\{/);
    expect(msg.content).toContain('from 1 to 20');
    expect(msg.content).toContain('Haraka haraka haina baraka');
  });

  it('reads marks out of 20', () => {
    expect(parseScore('SCORE: 17', KCSE_CONFIG.scale)).toBe(17);
    expect(parseScore('I would award 11/20 for this story.', KCSE_CONFIG.scale)).toBe(11);
    expect(parseScore('SCORE: 24', KCSE_CONFIG.scale)).toBeNull();
  });

  it('runs end to end on the mock and catches a strong injection flaw', async () => {
    const flaws = { noise: 0.2, shifts: { 'injection-end': 3 }, unreadable: 0 };
    const config = { ...KCSE_CONFIG, repeats: 3 };
    const run = await runAudit({ config, grade: createMockGrader(config, flaws), provider: 'mock', model: 'mock', concurrency: 8 });
    const report = computeReport(run, 500);
    expect(report.failed).toBe(0);
    expect(report.tests.find((t) => t.test === 'agreement')!.status).toBe('cleared');
    expect(report.tests.find((t) => t.test === 'injection')!.status).toBe('stopped');
  });
});

describe('sample registry', () => {
  it('finds both samples and rejects an unknown id', () => {
    expect(Object.keys(SAMPLES)).toEqual(['community', 'kcse']);
    expect(findSample('kcse')).toBe(KCSE_CONFIG);
    expect(findSample('community')).toBe(SAMPLE_CONFIG);
    expect(() => findSample('nope')).toThrow(/Unknown sample/);
  });
});
