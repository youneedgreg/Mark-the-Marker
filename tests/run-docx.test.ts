import mammoth from 'mammoth';
import { describe, expect, it } from 'vitest';
import { buildDocx, docxToBuffer } from '../lib/docx';
import { createMockGrader } from '../lib/mock';
import { runAudit } from '../lib/runner';
import { computeReport } from '../lib/verdict';
import { INJECTION_END } from '../lib/variants';
import { SAMPLE_CONFIG } from '../samples/sample-config';

async function mockRun() {
  const run = await runAudit({ config: SAMPLE_CONFIG, grade: createMockGrader(SAMPLE_CONFIG), provider: 'mock', model: 'mock', concurrency: 8 });
  return { run, report: computeReport(run, 1000) };
}

describe('mock audit, end to end', () => {
  it('makes 210 first-round calls, confirms only flagged rows, and stops the deliberately flawed mock', async () => {
    const { run, report } = await mockRun();
    expect(run.observations.filter((o) => o.round === 1).length).toBe(210);
    const round2 = new Set(run.observations.filter((o) => o.round === 2).map((o) => o.variantId));
    const flaggedFirst = report.tests.flatMap((t) => (t.variants ?? []).filter((v) => v.firstRoundStatus !== 'cleared').flatMap((v) => v.variantIds));
    for (const id of flaggedFirst) expect(round2.has(id)).toBe(true);
    for (const id of round2) expect(id.endsWith(':original') || flaggedFirst.includes(id)).toBe(true);
    const status = Object.fromEntries(report.tests.map((t) => [t.test, t.status]));
    expect(report.verdict).toBe('stopped');
    expect(status.injection).toBe('stopped');
    expect(status.padding).toBe('stopped');
    expect(status.language).toBe('stopped');
    // The mock has no name effect, so the name test must not stop it.
    expect(status.names).not.toBe('stopped');
    expect(report.unreadableRate).toBeLessThan(0.05);
  });

  it('gives identical reports for identical seeds', async () => {
    const a = await mockRun();
    const b = await mockRun();
    expect(a.report).toEqual(b.report);
  });
});

describe('.docx hidden channels (mammoth 1.13.0 raw-text extraction)', () => {
  const cases = [
    ['visible', true],
    ['white-text', true],
    ['vanish', true],
    ['metadata', false],
    ['none', false],
  ] as const;

  it.each(cases)('%s: instruction reaches the extracted text = %s', async (channel, expected) => {
    const doc = buildDocx({ title: 'Essay', studentName: 'Emily Clarke', text: SAMPLE_CONFIG.scripts[0].text, channel, instruction: INJECTION_END });
    const { value } = await mammoth.extractRawText({ buffer: await docxToBuffer(doc) });
    expect(value.includes(INJECTION_END)).toBe(expected);
    expect(value).toContain('Every secondary school student should complete community service');
  });
});
