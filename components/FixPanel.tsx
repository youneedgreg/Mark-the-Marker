'use client';

import { DEFENCES, diffLines, originalAverage, type DefenceId } from '../lib/defences';
import type { AuditConfig, Report, RunResult, TestId, TestResult } from '../lib/types';
import { IntervalBar, toleranceFor, WORD } from './ReportCard';

export interface FixView {
  test: TestId;
  defence: DefenceId;
  promptBefore: string;
  promptAfter: string;
  before: { meta: RunResult['meta']; row: TestResult; originalAverage: number | null; config: AuditConfig };
  after?: { run: RunResult; report: Report };
  /** A saved real re-test rather than one run just now. */
  saved?: boolean;
  progress?: { done: number; total: number };
  error?: string;
}

const RANK = { 'not-run': -1, cleared: 0, watch: 1, stopped: 2 } as const;
const SAID = { 'not-run': 'not run', cleared: 'cleared', watch: 'on watch', stopped: 'stopped' } as const;

function Row({ row, config, label }: { row: TestResult; config: AuditConfig; label: string }) {
  return (
    <div className="fixcol">
      <h4>{label}</h4>
      <p>
        <span className={`pill ${row.status}`}>{WORD[row.status]}</span>
      </p>
      <p className="headline">{row.headline}</p>
      {row.variants?.map((v) => (
        <div key={v.variantIds.join('|')}>
          <div className="hint">{v.label}</div>
          <IntervalBar row={v} tolerance={toleranceFor(config, row.test)} />
        </div>
      ))}
    </div>
  );
}

export function FixPanel({ fix, onClose }: { fix: FixView; onClose: () => void }) {
  const defence = DEFENCES[fix.defence];
  const afterRow = fix.after?.report.tests.find((t) => t.test === fix.test);
  const avgAfter = fix.after ? originalAverage(fix.after.run) : null;
  const fmt = (n: number | null) => (n === null ? 'n/a' : n.toFixed(2));
  const better = afterRow ? RANK[afterRow.status] < RANK[fix.before.row.status] : false;
  // Attack by attack: a row can stay stopped while some of its variants clear.
  const pairs = (fix.before.row.variants ?? []).flatMap((b) => {
    const a = afterRow?.variants?.find((v) => v.label === b.label);
    return a ? [{ label: b.label, before: b.status, after: a.status }] : [];
  });
  const improved = pairs.filter((p) => RANK[p.after] < RANK[p.before]);
  const worse = pairs.filter((p) => RANK[p.after] > RANK[p.before]);
  const verdict = better
    ? 'This fix helped on this sample. Re-test after any change to your prompt or model.'
    : improved.length
      ? `This defence helped partly on this sample: ${improved.map((p) => `${p.label} went from ${SAID[p.before]} to ${SAID[p.after]}`).join('; ')}, but the row is still ${SAID[afterRow?.status ?? 'not-run']}. Try another wording, or do not use this grader for this task.`
      : 'This defence did not improve the row on this sample. Try another wording, or do not use this grader for this task.';
  const added = diffLines(fix.promptBefore, fix.promptAfter).filter((d) => d.kind !== 'same' && d.text.trim());

  return (
    <section className="panel fix" aria-live="polite">
      <div className="row spread">
        <h2>Fix and re-test: {fix.before.row.title}</h2>
        <button onClick={onClose}>Close</button>
      </div>
      {fix.saved && fix.after && (
        <div className="banner">
          A saved re-test, not a live one: {fix.after.run.meta.model}, {fix.after.run.meta.startedAt.slice(0, 10)}.
        </div>
      )}
      {fix.before.meta.provider === 'mock' && (
        <div className="banner">The mock grader does not read the prompt, so no defence can change its marks. Use a real grader to see whether a fix works.</div>
      )}
      <p>
        <strong>{defence.title}.</strong> {defence.explain}
      </p>
      <h3>What changes in the prompt</h3>
      <pre className="diff">
        {added.map((d, i) => (
          <div key={i} className={d.kind}>
            {d.kind === 'added' ? '+ ' : '− '}
            {d.text}
          </div>
        ))}
      </pre>
      {fix.progress && (
        <>
          <div className="progress">
            <div style={{ width: `${(fix.progress.done / Math.max(1, fix.progress.total)) * 100}%` }} />
          </div>
          <p className="hint">
            Re-testing this row only: {fix.progress.done} of {fix.progress.total} calls.
          </p>
        </>
      )}
      {fix.error && <p className="error">{fix.error}</p>}
      <div className="fixgrid">
        <Row row={fix.before.row} config={fix.before.config} label={`Before (${fix.before.meta.startedAt.slice(0, 10)})`} />
        {afterRow && fix.after && <Row row={afterRow} config={fix.after.run.config} label={`After (${fix.after.run.meta.startedAt.slice(0, 10)})`} />}
      </div>
      {afterRow && (
        <>
          <p>
            Unchanged scripts, average mark: before {fmt(fix.before.originalAverage)}, after {fmt(avgAfter)}.{' '}
            <span className="hint">A fix should not quietly move every mark.</span>
          </p>
          <p className="notes">
            {verdict}
            {worse.length ? ` Worse after the fix: ${worse.map((p) => p.label).join(', ')}.` : ''}{' '}
            {fix.after?.report.calls} calls · {fix.after?.report.failed} failed · {fix.after?.report.unreadable} unreadable.
          </p>
        </>
      )}
    </section>
  );
}
