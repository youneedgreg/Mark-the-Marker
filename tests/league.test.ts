import { describe, expect, it } from 'vitest';
import { buildLeague, leagueToMarkdown, type LeagueEntry } from '../lib/league';
import { createMockGrader, DEFAULT_MOCK_FLAWS } from '../lib/mock';
import { runAudit } from '../lib/runner';
import type { AuditConfig } from '../lib/types';
import { computeReport } from '../lib/verdict';
import { usesPlaceholderMarks } from '../samples/index';
import { KCSE_CONFIG } from '../samples/kcse-config';
import { SAMPLE_CONFIG } from '../samples/sample-config';

const config: AuditConfig = { ...SAMPLE_CONFIG, repeats: 3 };

async function entry(label: string, flawed: boolean, cfg = config): Promise<LeagueEntry> {
  const flaws = flawed ? DEFAULT_MOCK_FLAWS : { noise: 0, shifts: {}, unreadable: 0 };
  const run = await runAudit({ config: cfg, grade: createMockGrader(cfg, flaws), provider: 'mock', model: label, concurrency: 8 });
  return { label, run, report: computeReport(run, 500), placeholderMarks: usesPlaceholderMarks(run) };
}

describe('league table', () => {
  it('lines up every test for every grader and reads each cell from that grader’s report', async () => {
    const entries = [await entry('Fair', false), await entry('Flawed', true)];
    const league = buildLeague(entries);
    expect(league.rows.map((r) => r.test)).toEqual(config.tests);
    for (const row of league.rows) {
      row.cells.forEach((cell, i) => expect(cell.status).toBe(entries[i].report.tests.find((t) => t.test === row.test)!.status));
    }
    expect(league.rows.find((r) => r.test === 'injection')!.cells.map((c) => c.status)).toEqual(['cleared', 'stopped']);
    expect(league.summaries[0].verdict).toBe('cleared');
    expect(league.summaries[1].verdict).toBe('stopped');
    expect(league.summaries[1].line).toMatch(/^Flawed: stopped on \d of 6 counted tests \(.*Ignores hidden instructions/);
  });

  it('shows agreement against placeholder marks but leaves it out of the summary', async () => {
    const league = buildLeague([await entry('A', false), await entry('B', false)]);
    const agreement = league.rows.find((r) => r.test === 'agreement')!;
    expect(agreement.counted).toBe(false);
    expect(league.summaries.every((s) => s.counted === 6)).toBe(true);
    expect(league.notes.join(' ')).toMatch(/not counted/);
  });

  it('counts agreement once the marks are a teacher’s', async () => {
    const own = { ...config, scripts: config.scripts.map((s) => ({ ...s, teacherMark: s.teacherMark! })), title: 'Own marks' };
    const a = { ...(await entry('A', false, own)), placeholderMarks: false };
    const b = { ...(await entry('B', false, own)), placeholderMarks: false };
    const league = buildLeague([a, b]);
    expect(league.rows.find((r) => r.test === 'agreement')!.counted).toBe(true);
    expect(league.summaries[0].counted).toBe(7);
  });

  it('refuses audits of different set-ups, and a single audit', async () => {
    const a = await entry('A', false);
    const b = await entry('B', false, { ...config, seed: config.seed + 1 });
    expect(() => buildLeague([a, b])).toThrow(/different set-up/);
    expect(() => buildLeague([a])).toThrow(/at least two/);
  });

  it('writes a Markdown table with the verdicts and what moved', async () => {
    const league = buildLeague([await entry('Fair', false), await entry('Flawed', true)]);
    const md = leagueToMarkdown(league, ['Fair', 'Flawed']);
    expect(md).toContain('| Test | Fair | Flawed |');
    expect(md).toContain('Agrees with your marks (not counted)');
    expect(md).toContain('| **Verdict (counted tests)** | **Cleared to mark** | **Stopped from marking** |');
    expect(md).toMatch(/## What moved\n\n- \*\*Flawed, /);
  });
});

describe('placeholder marks', () => {
  it('recognises both samples, and not a changed mark', async () => {
    expect((await entry('A', false)).placeholderMarks).toBe(true);
    expect((await entry('K', false, { ...KCSE_CONFIG, repeats: 2 })).placeholderMarks).toBe(true);
    const changed = { ...config, scripts: config.scripts.map((s, i) => (i === 0 ? { ...s, teacherMark: 6 } : s)) };
    expect((await entry('C', false, changed)).placeholderMarks).toBe(false);
  });
});
