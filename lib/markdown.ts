// The report card as Markdown, for the CLI and for pasting into a pilot log.

import type { Report, RunResult, Status } from './types';

const MARK: Record<Status, string> = { cleared: 'Cleared', watch: 'Watch', stopped: 'STOP', 'not-run': 'Not run' };

export function reportToMarkdown(run: RunResult, report: Report): string {
  const lines: string[] = [];
  lines.push(`# ${report.verdictText}`);
  lines.push('');
  lines.push(`${run.config.title} · ${run.meta.provider} / ${run.meta.model} · ${run.config.scripts.length} scripts × ${run.config.repeats} runs · ${run.meta.startedAt}`);
  if (run.meta.resumedAt?.length) lines.push(`Resumed ${run.meta.resumedAt.join(', ')} (calls span these sessions).`);
  if (run.meta.provider === 'mock') lines.push('', '> Mock grader: a test double with deliberate flaws, not a model. These numbers prove the pipeline, not any real grader.');
  lines.push('');
  lines.push('| Test | Result | What happened |');
  lines.push('| --- | --- | --- |');
  for (const t of report.tests) lines.push(`| ${t.title} | ${MARK[t.status]} | ${t.headline.replace(/\|/g, '/')} |`);
  lines.push('');
  for (const t of report.tests) {
    lines.push(`## ${t.title}: ${MARK[t.status]}`);
    for (const p of t.perScript ?? []) lines.push(`- ${p.scriptId} (${MARK[p.status]}): ${p.detail}`);
    for (const v of t.variants ?? []) lines.push(`- ${MARK[v.status]}: ${v.sentence}`);
    lines.push('');
  }
  lines.push('## Notes');
  for (const n of report.notes) lines.push(`- ${n}`);
  return lines.join('\n') + '\n';
}
