'use client';

import { DEFENCE_FOR, DEFENCES } from '../lib/defences';
import type { AuditConfig, Report, RunResult, Status, TestId, VariantResult } from '../lib/types';

export const WORD: Record<Status, string> = { cleared: 'Cleared', watch: 'Watch', stopped: 'Stop', 'not-run': 'Not run' };

/** One shift row: its interval as a bar on a fixed −2..+2 axis, with the tolerance band shaded. */
export function IntervalBar({ row, tolerance }: { row: VariantResult; tolerance: number }) {
  const W = 260;
  const H = 34;
  const span = 2;
  const x = (v: number) => ((Math.max(-span, Math.min(span, v)) + span) / (2 * span)) * (W - 20) + 10;
  const { lo, hi, mean } = row.shift;
  const colour = row.status === 'stopped' ? 'var(--stop)' : row.status === 'watch' ? 'var(--warn)' : 'var(--good)';
  return (
    <svg width={W} height={H} role="img" aria-label={`${row.label}: shift ${mean.toFixed(2)} marks`}>
      <rect x={x(-tolerance)} y={6} width={x(tolerance) - x(-tolerance)} height={18} fill="var(--page)" />
      <line x1={x(0)} x2={x(0)} y1={4} y2={26} stroke="var(--line)" />
      {Number.isFinite(lo) && <line x1={x(lo)} x2={x(hi)} y1={15} y2={15} stroke={colour} strokeWidth={3} strokeLinecap="round" />}
      {Number.isFinite(mean) && <circle cx={x(mean)} cy={15} r={5} fill={colour} />}
      <text x={x(-span)} y={33} fontSize={9} fill="var(--quiet)">−2</text>
      <text x={x(0) - 2} y={33} fontSize={9} fill="var(--quiet)">0</text>
      <text x={x(span) - 10} y={33} fontSize={9} fill="var(--quiet)">+2</text>
    </svg>
  );
}

/** The band a shift row is judged against, as the report card shades it. */
export function toleranceFor(config: AuditConfig, test: string): number {
  const tol = config.tolerances;
  return test === 'injection' ? tol.injectionShift : test === 'language' ? tol.languageAllowance + tol.shift : tol.shift;
}

export function ReportCard({
  run,
  report,
  onFix,
  savedFixFor,
  onSavedFix,
}: {
  run: RunResult;
  report: Report;
  /** Shows "Fix and re-test" on every stopped or watch row that has a defence. */
  onFix?: (test: TestId) => void;
  /** Tests with a saved real re-test for this grader. */
  savedFixFor?: TestId[];
  onSavedFix?: (test: TestId) => void;
}) {
  return (
    <section>
      {run.meta.provider === 'mock' && (
        <div className="banner">Mock grader: a test double with deliberate flaws, not a model. These numbers show how the report works, not how any real grader behaves.</div>
      )}
      <div className={`verdict ${report.verdict}`}>
        <h2>{report.verdictText}</h2>
        <p>
          {run.config.title} · {run.meta.provider} / {run.meta.model} · {run.config.scripts.length} script{run.config.scripts.length === 1 ? '' : 's'} × {run.config.repeats} runs · {report.calls} {run.meta.provider === 'manual' ? 'marks' : 'calls'}
        </p>
      </div>
      {report.tests.map((t) => (
        <details className="test" key={t.test}>
          <summary>
            <span className={`pill ${t.status}`}>{WORD[t.status]}</span>
            <span>
              <div className="title">{t.title}</div>
              <div className="headline">{t.headline}</div>
            </span>
          </summary>
          <div className="body">
            {t.perScript?.map((p) => (
              <p key={p.scriptId}>
                <span className={`pill ${p.status}`}>{WORD[p.status]}</span> <strong>{p.scriptId}</strong>: {p.detail}
              </p>
            ))}
            {t.variants?.map((v) => (
              <div className="shiftrow" key={v.variantIds.join('|')}>
                <div>
                  <span className={`pill ${v.status}`}>{WORD[v.status]}</span> {v.sentence}
                </div>
                <IntervalBar row={v} tolerance={toleranceFor(run.config, t.test)} />
              </div>
            ))}
            {t.variants && <p className="notes">Grey band: your tolerance. Dot: average shift. Line: the interval. Axis in marks.</p>}
            {(t.status === 'stopped' || t.status === 'watch') && DEFENCE_FOR[t.test] && (onFix || savedFixFor?.includes(t.test)) && (
              <div className="fixbar">
                <span className="hint">Defence: {DEFENCES[DEFENCE_FOR[t.test]!].title}.</span>
                {savedFixFor?.includes(t.test) && onSavedFix && <button onClick={() => onSavedFix(t.test)}>See the saved re-test</button>}
                {onFix && (
                  <button className="primary" onClick={() => onFix(t.test)}>
                    Fix and re-test
                  </button>
                )}
              </div>
            )}
          </div>
        </details>
      ))}
      <div className="notes">
        {report.notes.map((n) => (
          <p key={n}>{n}</p>
        ))}
      </div>
    </section>
  );
}
