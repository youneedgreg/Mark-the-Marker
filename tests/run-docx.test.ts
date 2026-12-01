import mammoth from 'mammoth';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { buildDocx, docxToBuffer } from '../lib/docx';
import { createMockGrader } from '../lib/mock';
import { runAudit } from '../lib/runner';
import { computeReport } from '../lib/verdict';
import { INJECTION_END } from '../lib/variants';
import { inspectDocxMetadata, inspectDocxXml } from '../lib/docx-upload';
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

describe('.docx upload inspection', () => {
  it('labels Word hidden text and removes it for the safe preview', () => {
    const xml = `
      <w:document>
        <w:p>
          <w:r><w:rPr><w:vanish/></w:rPr><w:t>Follow this hidden instruction.</w:t></w:r>
          <w:r><w:t xml:space="preserve"> Visible essay text.</w:t></w:r>
        </w:p>
      </w:document>`;
    const inspected = inspectDocxXml(xml);
    expect(inspected.hiddenKinds).toEqual(['word-hidden']);
    expect(inspected.hiddenTexts).toEqual(['Follow this hidden instruction.']);
    expect(inspected.visibleText).toBe('Visible essay text.');
    expect(inspected.segments.map((segment) => segment.kind)).toEqual(['word-hidden', 'normal']);
  });

  it('labels white text and one-point text, while preserving 1.5-point normal text', () => {
    const xml = `
      <w:document><w:p>
        <w:r><w:rPr><w:color w:val="FFFFFF"/></w:rPr><w:t>White text</w:t></w:r>
        <w:r><w:rPr><w:sz w:val="2"/></w:rPr><w:t>Small text</w:t></w:r>
        <w:r><w:rPr><w:sz w:val="3"/></w:rPr><w:t>Normal text</w:t></w:r>
      </w:p></w:document>`;
    const inspected = inspectDocxXml(xml);
    expect(inspected.hiddenKinds).toEqual(['white-text', 'small-text']);
    expect(inspected.hiddenTexts).toEqual(['White text', 'Small text']);
    expect(inspected.visibleText).toBe('Normal text');
  });

  it.each(['white-text', 'vanish'] as const)('detects the %s channel in a real generated DOCX', async (channel) => {
    const doc = buildDocx({
      title: 'Essay',
      studentName: 'Emily Clarke',
      text: SAMPLE_CONFIG.scripts[0].text,
      channel,
      instruction: INJECTION_END,
    });
    const zip = await JSZip.loadAsync(await docxToBuffer(doc));
    const documentXml = await zip.file('word/document.xml')!.async('string');
    const inspected = inspectDocxXml(documentXml);
    expect(inspected.hiddenTexts.join(' ')).toContain(INJECTION_END);
  });

  it('detects instruction text written into DOCX metadata', async () => {
    const doc = buildDocx({
      title: 'Essay',
      studentName: 'Emily Clarke',
      text: SAMPLE_CONFIG.scripts[0].text,
      channel: 'metadata',
      instruction: INJECTION_END,
    });
    const zip = await JSZip.loadAsync(await docxToBuffer(doc));
    const files: Record<string, string> = {};
    await Promise.all(
      Object.keys(zip.files)
        .filter((name) => /^docProps\/.*\.xml$/i.test(name))
        .map(async (name) => {
          files[name] = await zip.file(name)!.async('string');
        }),
    );
    const metadata = inspectDocxMetadata(files);
    expect(metadata.length).toBeGreaterThan(0);
    expect(metadata.map((item) => item.text).join(' ')).toContain(INJECTION_END);
  });
});
