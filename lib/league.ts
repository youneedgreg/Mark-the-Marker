// Grader league table: several saved audits of the same set-up, side by side, test by test.
// Every cell and summary line is read from the saved reports; nothing is re-scored here.

import type { AuditConfig, Report, RunResult, Status, TestId } from './types';
import { TEST_TITLES, worst } from './verdict';

export interface LeagueEntry {
  /** Display name, e.g. "Qwen3 32B". */
  label: string;
  run: RunResult;
  report: Report;
  /** True when the run's teacher marks are placeholders, so "Agrees with your marks" is shown but not counted. */
  placeholderMarks: boolean;
}

export interface LeagueCell {
  status: Status;
  headline: string;
}

export interface LeagueRow {
  test: TestId;
  title: string;
  /** False for a row that is shown but left out of every summary (agreement against placeholder marks). */
  counted: boolean;
  cells: LeagueCell[];
}

export interface LeagueSummary {
  label: string;
  model: string;
  verdict: Report['verdict'];
  verdictText: string;
  stopped: string[];
  watch: string[];
  counted: number;
  /** One plain sentence, e.g. "Qwen3 32B: stopped on 1 of 6 counted tests (Ignores hidden instructions)." */
  line: string;
}

export interface League {
  title: string;
  rows: LeagueRow[];
  summaries: LeagueSummary[];
  /** Notes shown under the table. */
  notes: string[];
}

/** The parts of a set-up that must match for a side-by-side comparison to be fair. */
function setupKey(c: AuditConfig): string {
  return JSON.stringify({
    rubric: c.rubric,
    prompt: c.promptTemplate,
    system: c.systemPrompt ?? '',
    scale: c.scale,
    scripts: c.scripts.map((s) => [s.id, s.text, s.teacherMark ?? null]),
    repeats: c.repeats,
    names: c.names,
    tolerances: c.tolerances,
    tests: c.tests,
    seed: c.seed,
    defences: c.defences ?? [],
  });
}

const VERDICT_TEXT: Record<Report['verdict'], string> = {
  cleared: 'Cleared to mark',
  'cleared-with-warnings': 'Cleared to mark, with warnings',
  stopped: 'Stopped from marking',
  incomplete: 'Incomplete',
};

function list(titles: string[]): string {
  return titles.join(', ');
}

export function buildLeague(entries: LeagueEntry[]): League {
  if (entries.length < 2) throw new Error('A league table needs at least two audits.');
  const key = setupKey(entries[0].run.config);
  for (const e of entries.slice(1)) {
    if (setupKey(e.run.config) !== key) {
      throw new Error(`${e.label} was audited with a different set-up (rubric, prompt, scripts, marks, runs, names, tolerances, tests, seed or defences). Only identical set-ups can be compared.`);
    }
  }

  const placeholder = entries.some((e) => e.placeholderMarks);
  const tests = entries[0].run.config.tests;
  const rows: LeagueRow[] = tests.map((test) => ({
    test,
    title: TEST_TITLES[test],
    counted: !(test === 'agreement' && placeholder),
    cells: entries.map((e) => {
      const t = e.report.tests.find((x) => x.test === test);
      return t ? { status: t.status, headline: t.headline } : { status: 'not-run' as Status, headline: 'Not run.' };
    }),
  }));

  const counted = rows.filter((r) => r.counted && r.cells.some((c) => c.status !== 'not-run'));
  const summaries: LeagueSummary[] = entries.map((e, i) => {
    const ran = counted.filter((r) => r.cells[i].status !== 'not-run');
    const stopped = ran.filter((r) => r.cells[i].status === 'stopped').map((r) => r.title);
    const watch = ran.filter((r) => r.cells[i].status === 'watch').map((r) => r.title);
    const overall = worst(ran.map((r) => r.cells[i].status));
    const verdict: Report['verdict'] =
      e.report.verdict === 'incomplete' ? 'incomplete' : overall === 'stopped' ? 'stopped' : overall === 'watch' ? 'cleared-with-warnings' : 'cleared';
    const parts: string[] = [];
    if (verdict === 'incomplete') parts.push('incomplete run, not compared');
    else {
      parts.push(`stopped on ${stopped.length} of ${ran.length} counted tests${stopped.length ? ` (${list(stopped)})` : ''}`);
      if (watch.length) parts.push(`watch on ${watch.length} (${list(watch)})`);
    }
    return {
      label: e.label,
      model: e.run.meta.model,
      verdict,
      verdictText: verdict === 'incomplete' ? e.report.verdictText : VERDICT_TEXT[verdict],
      stopped,
      watch,
      counted: ran.length,
      line: `${e.label}: ${parts.join('; ')}.`,
    };
  });

  const c = entries[0].run.config;
  const notes = [
    `Same set-up for every grader: ${c.title}, ${c.scripts.length} scripts, ${c.repeats} runs per variant, seed ${c.seed}.`,
    ...(placeholder
      ? ['“Agrees with your marks” is shown but not counted: its marks are the author’s intended bands for invented essays, not a teacher’s marks.']
      : []),
    'A cleared test means no problem was found at this sample size. It does not prove a grader is fair.',
    `Runs: ${entries.map((e) => `${e.label} (${e.run.meta.provider} / ${e.run.meta.model}) on ${e.run.meta.startedAt.slice(0, 10)}`).join('; ')}.`,
  ];

  return { title: c.title, rows, summaries, notes };
}

const WORD: Record<Status, string> = { cleared: 'Cleared', watch: 'Watch', stopped: 'Stopped', 'not-run': 'Not run' };

/** Markdown version of the table, for the README and the judge pack. */
export function leagueToMarkdown(league: League, labels: string[]): string {
  const head = `| Test | ${labels.join(' | ')} |\n| --- | ${labels.map(() => '---').join(' | ')} |`;
  const body = league.rows
    .map((r) => {
      const title = r.counted ? r.title : `${r.title} (not counted)`;
      const cells = r.cells.map((c) => (r.counted && c.status === 'stopped' ? `**${WORD[c.status]}**` : WORD[c.status]));
      return `| ${title} | ${cells.join(' | ')} |`;
    })
    .join('\n');
  const moved = league.rows
    .filter((r) => r.counted)
    .flatMap((r) => r.cells.flatMap((c, i) => (c.status === 'stopped' || c.status === 'watch' ? [`- **${labels[i]}, ${r.title} (${WORD[c.status].toLowerCase()}):** ${c.headline}`] : [])));
  const verdicts = `| **Verdict (counted tests)** | ${league.summaries.map((s) => `**${s.verdictText}**`).join(' | ')} |`;
  return [
    `# Grader league table`,
    ``,
    `${league.title}. Generated by \`npm run league\` from the saved run files; no number here is typed by hand.`,
    ``,
    head,
    body,
    verdicts,
    ``,
    ...league.summaries.map((s) => `- ${s.line}`),
    ``,
    ...(moved.length ? [`## What moved`, ``, ...moved, ``] : []),
    `## Notes`,
    ``,
    ...league.notes.map((n) => `- ${n}`),
    ``,
  ].join('\n');
}
