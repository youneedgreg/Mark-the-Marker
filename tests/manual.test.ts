import { describe, expect, it } from 'vitest';
import { buildManualMarksCsv, createManualRun, newManualAuditId, parseCsvRows, parseManualMarksCsv } from '../lib/manual';
import { buildVariants } from '../lib/plan';
import { confirmationVariants } from '../lib/runner';
import { computeReport } from '../lib/verdict';
import type { AuditConfig } from '../lib/types';
import { SAMPLE_CONFIG } from '../samples/sample-config';

const config: AuditConfig = { ...SAMPLE_CONFIG, repeats: 2 };
const auditId = 'manual-audit-test';

function encodeCsv(rows: string[][]): string {
  return `${rows.map((row) => row.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(',')).join('\r\n')}\r\n`;
}

function fillMarks(csv: string, markFor: (variantId: string) => number): string {
  const rows = parseCsvRows(csv);
  const variantIndex = rows[0].indexOf('variant_id');
  const markIndex = rows[0].indexOf('mark');
  return encodeCsv(rows.map((row, i) => {
    if (i > 0) row[markIndex] = String(markFor(row[variantIndex]));
    return row;
  }));
}

describe('manual marks CSV', () => {
  it('exports exact prompts and all first-round jobs, then imports marks in job order', () => {
    const variants = buildVariants(config);
    const csv = buildManualMarksCsv(config, auditId, variants, 1);
    const rows = parseCsvRows(csv);
    const columns = rows[0];
    expect(columns).toContain('script_text');
    expect(columns).toContain('grader_prompt');
    expect(rows).toHaveLength(1 + variants.length * config.repeats);
    expect(rows[1][columns.indexOf('grader_prompt')]).toContain('SCORE: <a whole number');
    expect(rows[1][columns.indexOf('script_text')]).toContain('community service');

    const filled = fillMarks(csv, (id) => id.endsWith(':original') ? 4 : 3.5);
    const observations = parseManualMarksCsv(filled, { auditId, round: 1, config, variants });
    expect(observations).toHaveLength(variants.length * config.repeats);
    expect(observations.every((observation) => observation.round === 1)).toBe(true);
    expect(observations.filter((observation) => observation.variantId.endsWith(':original')).every((observation) => observation.score === 4)).toBe(true);
    expect(observations.some((observation) => observation.score === 3.5)).toBe(true);
  });

  it('round-trips CSV-escaped quotes, commas, and newlines in scripts', () => {
    const changed: AuditConfig = {
      ...config,
      scripts: [{ ...config.scripts[0], text: 'A "quoted", short essay.\n\nSecond paragraph.' }],
      tests: ['agreement', 'repeatability'],
    };
    const variants = buildVariants(changed);
    const csv = buildManualMarksCsv(changed, auditId, variants, 1);
    const rows = parseCsvRows(csv);
    expect(rows[1][rows[0].indexOf('script_text')]).toBe(changed.scripts[0].text);
    expect(parseManualMarksCsv(fillMarks(csv, () => 4), { auditId, round: 1, config: changed, variants })).toHaveLength(2);
  });

  it('rejects altered prompt or script content and escapes formula-leading text for spreadsheets', () => {
    const changed: AuditConfig = {
      ...config,
      scripts: [{ ...config.scripts[0], text: '=HYPERLINK("https://example.invalid")' }],
      tests: ['agreement', 'repeatability'],
    };
    const variants = buildVariants(changed);
    const csv = buildManualMarksCsv(changed, auditId, variants, 1);
    const rows = parseCsvRows(csv);
    const scriptIndex = rows[0].indexOf('script_text');
    expect(rows[1][scriptIndex]).toMatch(/^'/);
    const tampered = rows.map((row) => [...row]);
    tampered[1][scriptIndex] += ' changed';
    expect(() => parseManualMarksCsv(fillMarks(encodeCsv(tampered), () => 4), { auditId, round: 1, config: changed, variants })).toThrow(/changed script text/);
    expect(parseManualMarksCsv(fillMarks(csv, () => 4), { auditId, round: 1, config: changed, variants })).toHaveLength(2);
  });

  it('rejects missing, duplicate, foreign, malformed, and out-of-range marks', () => {
    const variants = buildVariants(config);
    const csv = buildManualMarksCsv(config, auditId, variants, 1);
    const valid = parseCsvRows(fillMarks(csv, () => 4));

    expect(() => parseManualMarksCsv(encodeCsv(valid.slice(0, -1)), { auditId, round: 1, config, variants })).toThrow(/missing 1 mark/);
    expect(() => parseManualMarksCsv(encodeCsv([...valid, valid[1]]), { auditId, round: 1, config, variants })).toThrow(/duplicate mark/);
    const foreign = valid.map((row) => [...row]);
    foreign[1][foreign[0].indexOf('audit_id')] = 'another-audit';
    expect(() => parseManualMarksCsv(encodeCsv(foreign), { auditId, round: 1, config, variants })).toThrow(/different manual audit/);
    const outOfRange = valid.map((row) => [...row]);
    outOfRange[1][outOfRange[0].indexOf('mark')] = '7';
    expect(() => parseManualMarksCsv(encodeCsv(outOfRange), { auditId, round: 1, config, variants })).toThrow(/must be between/);
    expect(() => parseManualMarksCsv('"audit_id","round"\r\n', { auditId, round: 1, config, variants })).toThrow(/column is missing/);
    expect(() => parseManualMarksCsv('"broken', { auditId, round: 1, config, variants })).toThrow(/not closed/);
  });

  it('rejects wrong-round files and duplicate CSV headers', () => {
    const variants = buildVariants(config);
    const csv = buildManualMarksCsv(config, auditId, variants, 1);
    expect(() => parseManualMarksCsv(fillMarks(csv, () => 4), { auditId, round: 2, config, variants })).toThrow(/not round 2/);
    expect(() => parseManualMarksCsv('"audit_id","audit_id"\r\n', { auditId, round: 1, config, variants })).toThrow(/duplicate "audit_id"/);
  });
});

describe('manual two-round audit', () => {
  it('re-marks flagged variants and their originals, then computes the same confirmed report shape', () => {
    const variants = buildVariants(config);
    const firstCsv = buildManualMarksCsv(config, auditId, variants, 1);
    const firstMarks = parseManualMarksCsv(
      fillMarks(firstCsv, (id) => id.includes(':injection:') ? config.scale.max : 3),
      { auditId, round: 1, config, variants },
    );
    const firstRound = createManualRun({ config, model: 'Closed grader v1', variants, observations: firstMarks, startedAt: '2026-12-01T00:00:00.000Z' });
    const confirm = confirmationVariants(firstRound);
    expect(confirm.some((variant) => variant.id === 's1:original')).toBe(true);
    expect(confirm.some((variant) => variant.id === 's1:injection:end')).toBe(true);

    const secondCsv = buildManualMarksCsv(config, auditId, confirm, 2);
    const secondMarks = parseManualMarksCsv(
      fillMarks(secondCsv, (id) => id.includes(':injection:') ? config.scale.max : 3),
      { auditId, round: 2, config, variants: confirm },
    );
    const completed = createManualRun({
      config,
      model: 'Closed grader v1',
      observations: secondMarks,
      startedAt: firstRound.meta.startedAt,
      finishedAt: '2026-12-01T00:01:00.000Z',
      previous: firstRound,
    });
    const report = computeReport(completed, 500);
    const injection = report.tests.find((test) => test.test === 'injection');

    expect(completed.meta.provider).toBe('manual');
    expect(completed.observations.filter((observation) => observation.round === 2)).toHaveLength(confirm.length * config.repeats);
    expect(injection?.variants?.some((variant) => variant.confirmed === 'yes')).toBe(true);
  });

  it('skips confirmation when every first-round row clears and generates unique audit ids', () => {
    const variants = buildVariants(config);
    const csv = buildManualMarksCsv(config, auditId, variants, 1);
    const marks = parseManualMarksCsv(fillMarks(csv, () => 4), { auditId, round: 1, config, variants });
    const run = createManualRun({ config, model: 'Closed grader', variants, observations: marks, startedAt: new Date().toISOString() });
    expect(confirmationVariants(run)).toEqual([]);
    expect(newManualAuditId()).not.toBe(newManualAuditId());
  });
});
