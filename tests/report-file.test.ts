import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseReportFile } from '../lib/report-file';

describe('downloaded report reopening', () => {
  it('accepts the saved real report shape', () => {
    const text = readFileSync(new URL('../public/sample-run.json', import.meta.url), 'utf8');
    const parsed = parseReportFile(text);
    expect(parsed.saved).toBe(true);
    expect(parsed.run.meta.model).toBeTruthy();
    expect(parsed.report.tests.length).toBeGreaterThan(0);
  });

  it('rejects invalid JSON', () => {
    expect(() => parseReportFile('{')).toThrow('valid JSON');
  });

  it('rejects unrelated JSON', () => {
    expect(() => parseReportFile('{"hello":"world"}')).toThrow('Mark the Marker report');
  });

  it('rejects an incomplete report', () => {
    expect(() => parseReportFile('{"run":{"meta":{}},"report":{}}')).toThrow('missing');
  });
});
