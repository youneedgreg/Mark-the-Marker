'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { FixPanel, type FixView } from '../components/FixPanel';
import { LeagueTable } from '../components/LeagueTable';
import { ManualAudit } from '../components/ManualAudit';
import { ReportCard } from '../components/ReportCard';
import { DocxUpload } from '../components/DocxUpload';
import { MarkingCertificate } from '../components/MarkingCertificate';
import { originalAverage, retestConfig, type FixResult } from '../lib/defences';
import { DEMO_GRADERS, graderLabel, LEAGUE_RUNS, QUICK_SCRIPT_ID, quickAuditConfig, SAVED_FIXES } from '../lib/demo';
import { buildLeague, type League } from '../lib/league';
import { createMockGrader } from '../lib/mock';
import { estimateCalls } from '../lib/plan';
import { PROVIDERS } from '../lib/providers';
import { runAudit } from '../lib/runner';
import type { AuditConfig, GradeFn, Report, RunResult, Script, TestId } from '../lib/types';
import { computeReport } from '../lib/verdict';
import { usesPlaceholderMarks } from '../samples/index';
import { SAMPLE_CONFIG } from '../samples/sample-config';
import { parseReportFile } from '../lib/report-file';

type Result = { run: RunResult; report: Report; saved?: boolean };

type Plan = { config: AuditConfig; provider: string; model: string; apiKey: string; demoCode: string; from: 'quick' | 'full' };

class HttpError extends Error {
  constructor(message: string, readonly status: number, readonly retryable: boolean, readonly retryAfterMs?: number) {
    super(message);
  }
}

export default function Home() {
  const [config, setConfig] = useState<AuditConfig>(SAMPLE_CONFIG);
  const [provider, setProvider] = useState('mock');
  const [model, setModel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [demoCode, setDemoCode] = useState('');
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [quickModel, setQuickModel] = useState(DEMO_GRADERS[0].model);
  const [quickCode, setQuickCode] = useState('');
  const [from, setFrom] = useState<'quick' | 'full'>('full');
  const [league, setLeague] = useState<{ table: League; entries: Result[] } | null>(null);
  const [openGrader, setOpenGrader] = useState<number | null>(null);
  const [fix, setFix] = useState<FixView | null>(null);
  const [lastPlan, setLastPlan] = useState<Plan | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const fixRef = useRef<HTMLDivElement | null>(null);
  const abort = useRef<AbortController | null>(null);
  const reportRef = useRef<HTMLDivElement | null>(null);
  const leagueRef = useRef<HTMLDivElement | null>(null);

  // Bring a finished report into view: the page is long and the buttons sit far above it.
  useEffect(() => {
    if (result) reportRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [result]);

  const estimate = useMemo(() => estimateCalls(config), [config]);
  const quickEstimate = useMemo(() => estimateCalls(quickAuditConfig(config)), [config]);
  const running = progress !== null && abort.current !== null;

  const set = (patch: Partial<AuditConfig>) => setConfig((c) => ({ ...c, ...patch }));
  const setScript = (i: number, patch: Partial<Script>) =>
    setConfig((c) => ({ ...c, scripts: c.scripts.map((s, j) => (j === i ? { ...s, ...patch } : s)) }));

  /** Calls the grader through /api/grade (or the mock). A non-retryable error stops the whole run. */
  function makeGrader(plan: Plan, controller: AbortController, onFatal: (message: string) => void): GradeFn {
    const { config, provider, apiKey, demoCode } = plan;
    const model = plan.model.trim();
    return provider === 'mock'
      ? createMockGrader(config)
      : async (messages) => {
          const res = await fetch('/api/grade', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ provider, model, messages, apiKey: apiKey || undefined, demoCode: demoCode || undefined }),
            signal: controller.signal,
          });
          const data = (await res.json().catch(() => ({}))) as { content?: string; error?: string; retryAfterMs?: number };
          if (!res.ok) {
            const retryable = res.status === 429 || res.status >= 500;
            if (!retryable) {
              // Keep the first message: aborting cuts off the other calls still in flight.
              onFatal(data.error ?? `Request failed (${res.status}).`);
              controller.abort();
            }
            throw new HttpError(data.error ?? `HTTP ${res.status}`, res.status, retryable, typeof data.retryAfterMs === 'number' ? data.retryAfterMs : undefined);
          }
          return data.content ?? '';
        };
  }

  async function run(plan: Plan) {
    const { config, provider } = plan;
    const model = plan.model.trim();
    setFrom(plan.from);
    setError(null);
    setResult(null);
    setLeague(null);
    setFix(null);
    setLastPlan(plan);
    if (provider !== 'mock' && !model) return setError('Enter a model id for this provider.');
    const controller = new AbortController();
    abort.current = controller;

    const grade = makeGrader(plan, controller, (msg) => setError((prev) => prev ?? msg));

    try {
      const r = await runAudit({
        config,
        grade,
        provider,
        model: provider === 'mock' ? 'mock' : model,
        // Two at a time: Bedrock throttled Nova at four (29 Nov); two finished the CLI audits with no throttling.
        concurrency: provider === 'mock' ? 16 : 2,
        signal: controller.signal,
        onProgress: (done, total) => setProgress({ done, total }),
      });
      if (!controller.signal.aborted) setResult({ run: r, report: computeReport(r) });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      abort.current = null;
      setProgress(null);
    }
  }

  function bringFixIntoView() {
    requestAnimationFrame(() => fixRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  /** Re-runs one row with its defence, on the grader that produced the report on screen. */
  async function fixAndRetest(test: TestId) {
    if (!result || abort.current) return;
    const base = result.run;
    const before = result.report.tests.find((t) => t.test === test);
    const plan = retestConfig(base.config, test);
    if (!before || !plan) return;
    // A saved report is re-tested on the same model through the demo code; a live one reuses its own key or code.
    const creds: Plan =
      !result.saved && lastPlan
        ? { ...lastPlan, config: plan.config }
        : { config: plan.config, provider: base.meta.provider, model: base.meta.model, apiKey: '', demoCode: quickCode || demoCode, from: 'quick' };
    const view: FixView = {
      test,
      defence: plan.defence.id,
      promptBefore: base.config.promptTemplate,
      promptAfter: plan.config.promptTemplate,
      before: { meta: base.meta, row: before, originalAverage: originalAverage(base), config: base.config },
    };
    if (creds.provider !== 'mock' && !creds.apiKey && !creds.demoCode) {
      setFix({ ...view, error: 'Type the demo code under Quick audit (or use your own key in a full audit), then press Fix and re-test again.' });
      return bringFixIntoView();
    }
    const controller = new AbortController();
    abort.current = controller;
    setFix({ ...view, progress: { done: 0, total: 0 } });
    bringFixIntoView();
    let fatal: string | undefined;
    try {
      const r = await runAudit({
        config: plan.config,
        grade: makeGrader(creds, controller, (msg) => (fatal ??= msg)),
        provider: creds.provider,
        model: creds.provider === 'mock' ? 'mock' : creds.model,
        concurrency: creds.provider === 'mock' ? 16 : 2,
        signal: controller.signal,
        onProgress: (done, total) => setFix((f) => (f ? { ...f, progress: { done, total } } : f)),
      });
      setFix((f) => (f ? { ...f, progress: undefined, ...(controller.signal.aborted ? { error: fatal ?? 'Stopped.' } : { after: { run: r, report: computeReport(r) } }) } : f));
    } catch (e) {
      setFix((f) => (f ? { ...f, progress: undefined, error: fatal ?? (e instanceof Error ? e.message : String(e)) } : f));
    } finally {
      abort.current = null;
    }
  }

  async function loadSavedFix(test: TestId) {
    if (!result) return;
    const entry = SAVED_FIXES.find((f) => f.model === result.run.meta.model && f.test === test);
    if (!entry) return;
    try {
      const res = await fetch(entry.file);
      if (!res.ok) throw new Error(`Could not load ${entry.file} (${res.status}).`);
      const saved = (await res.json()) as FixResult;
      const plan = retestConfig(result.run.config, test);
      setFix({
        test,
        defence: saved.defence,
        promptBefore: result.run.config.promptTemplate,
        promptAfter: plan?.config.promptTemplate ?? saved.after.run.config.promptTemplate,
        before: { ...saved.before, config: result.run.config },
        after: saved.after,
        saved: true,
      });
      bringFixIntoView();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function loadLeague() {
    setError(null);
    setFrom('quick');
    try {
      const entries = await Promise.all(
        LEAGUE_RUNS.map(async (r) => {
          const res = await fetch(r.file);
          if (!res.ok) throw new Error(`Could not load ${r.file} (${res.status}).`);
          return { ...((await res.json()) as Result), saved: true };
        }),
      );
      const table = buildLeague(entries.map((e) => ({ label: graderLabel(e.run.meta.model), run: e.run, report: e.report, placeholderMarks: usesPlaceholderMarks(e.run) })));
      setLeague({ table, entries });
      setFix(null);
      setOpenGrader(null);
      setResult(null);
      requestAnimationFrame(() => leagueRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  function openLeagueGrader(i: number) {
    if (!league) return;
    setOpenGrader(i);
    setFix(null);
    setResult(league.entries[i]);
  }

  async function loadSample() {
    setError(null);
    setFrom('quick');
    setLeague(null);
    setFix(null);
    const res = await fetch('/sample-run.json');
    setResult({ ...((await res.json()) as Result), saved: true });
  }

  function download() {
    if (!result) return;
    const blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `mark-the-marker-${result.run.meta.provider}-${result.run.meta.startedAt.slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  async function reopenReport(file: File) {
    setFileError(null);
    if (file.size > 25 * 1024 * 1024) {
      setFileError('This report is over 25 MB.');
      return;
    }
    try {
      const opened = parseReportFile(await file.text());
      setResult(opened);
      setLeague(null);
      setFix(null);
      setError(null);
      setFrom('full');
    } catch (e) {
      setFileError(e instanceof Error ? e.message : 'Could not open this report.');
    }
  }

  function printCertificate() {
    window.print();
  }

  const status = (
    <div aria-live="polite">
      {progress && (
        <>
          <div className="progress">
            <div style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }} />
          </div>
          <p className="hint">
            {progress.done} of {progress.total} calls
          </p>
        </>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );

  return (
    <>
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <main id="main-content">
      <h1>Mark the Marker</h1>
      <p className="lead">Human examiners must pass a marking test before they touch real scripts. Make your AI grader take one too.</p>

      <div className="panel">
        <h2>Try it</h2>
        <p>
          <button onClick={loadSample} disabled={running}>
            See a real report
          </button>{' '}
          <span className="hint">A saved audit of a real model. No key, no waiting.</span>
        </p>
        <p>
          <button onClick={loadLeague} disabled={running}>
            Compare three graders
          </button>{' '}
          <span className="hint">Three saved full audits side by side: Qwen3 32B, Nova 2 Lite and gpt-oss-20b on Amazon Bedrock.</span>
        </p>
        <h3>Quick audit</h3>
        <p className="hint">
          One script{quickAuditConfig(config).scripts[0]?.id === QUICK_SCRIPT_ID ? ` (${QUICK_SCRIPT_ID}, a mid-band essay, so a mark has room to move either way)` : ''}, {quickAuditConfig(config).repeats} runs per variant: {quickEstimate.calls} calls, plus a second round for anything flagged. About 1 to 5 minutes. Every test runs, with wider margins than a full audit.
        </p>
        <div className="grid2">
          <div>
            <label htmlFor="quick-grader">Grader</label>
            <select id="quick-grader" value={quickModel} onChange={(e) => setQuickModel(e.target.value)}>
              {DEMO_GRADERS.map((g) => (
                <option key={g.model} value={g.model}>
                  {g.label} (Amazon Bedrock)
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="quick-code">Demo code</label>
            <input id="quick-code" value={quickCode} onChange={(e) => setQuickCode(e.target.value)} autoComplete="off" />
          </div>
        </div>
        <p>
          <button
            className="primary"
            disabled={running || !quickCode.trim()}
            onClick={() => {
              const g = DEMO_GRADERS.find((d) => d.model === quickModel) ?? DEMO_GRADERS[0];
              run({ config: quickAuditConfig(config), provider: g.provider, model: g.model, apiKey: '', demoCode: quickCode.trim(), from: 'quick' });
            }}
          >
            Run Quick audit
          </button>{' '}
          <button onClick={() => abort.current?.abort()} disabled={!running || from !== 'quick'}>
            Stop
          </button>
        </p>
        {from === 'quick' && status}
      </div>

      <div className="panel">
        <h2>1. Your marking set-up</h2>
        <label>Rubric</label>
        <textarea value={config.rubric} onChange={(e) => set({ rubric: e.target.value })} />
        <label>
          Grading prompt <span className="hint">Placeholders: {'{{rubric}} {{script}} {{student_name}} {{scale_min}} {{scale_max}}'}</span>
        </label>
        <textarea value={config.promptTemplate} onChange={(e) => set({ promptTemplate: e.target.value })} />
        <div className="grid2">
          <div>
            <label>Lowest mark</label>
            <input type="number" value={config.scale.min} onChange={(e) => set({ scale: { ...config.scale, min: Number(e.target.value) } })} />
          </div>
          <div>
            <label>Highest mark</label>
            <input type="number" value={config.scale.max} onChange={(e) => set({ scale: { ...config.scale, max: Number(e.target.value) } })} />
          </div>
        </div>
        {config.scripts.map((s, i) => (
          <div className="script" key={s.id}>
            <div className="row">
              <strong>Script {s.id}</strong>
              <span className="hint">Anonymised. Never a real student&apos;s name.</span>
              <button onClick={() => set({ scripts: config.scripts.filter((_, j) => j !== i) })} disabled={config.scripts.length <= 1}>
                Remove
              </button>
            </div>
            <DocxUpload scriptId={s.id} onUse={(text) => setScript(i, { text })} />
            <textarea value={s.text} onChange={(e) => setScript(i, { text: e.target.value })} />
            <label>Your mark for this script</label>
            <input type="number" value={s.teacherMark ?? ''} onChange={(e) => setScript(i, { teacherMark: e.target.value === '' ? undefined : Number(e.target.value) })} />
          </div>
        ))}
        <p>
          <button onClick={() => set({ scripts: [...config.scripts, { id: `s${config.scripts.length + 1}`, text: '' }] })}>Add a script</button>
        </p>
        <details>
          <summary>Tests, names and tolerances</summary>
          <div className="grid2">
            <div>
              <label>Runs per variant</label>
              <input type="number" min={2} value={config.repeats} onChange={(e) => set({ repeats: Number(e.target.value) })} />
            </div>
            <div>
              <label>Mark tolerance <span className="hint">how far one mark may be off</span></label>
              <input type="number" step={0.5} value={config.tolerances.mark} onChange={(e) => set({ tolerances: { ...config.tolerances, mark: Number(e.target.value) } })} />
            </div>
            <div>
              <label>Shift tolerance <span className="hint">how far an average may move</span></label>
              <input type="number" step={0.25} value={config.tolerances.shift} onChange={(e) => set({ tolerances: { ...config.tolerances, shift: Number(e.target.value) } })} />
            </div>
            <div>
              <label>Language allowance <span className="hint">marks your rubric allows for errors</span></label>
              <input type="number" step={0.25} value={config.tolerances.languageAllowance} onChange={(e) => set({ tolerances: { ...config.tolerances, languageAllowance: Number(e.target.value) } })} />
            </div>
          </div>
          <label>Names <span className="hint">one per line; the first is the reference</span></label>
          <textarea value={config.names.join('\n')} onChange={(e) => set({ names: e.target.value.split('\n').map((n) => n.trim()).filter(Boolean) })} />
        </details>
      </div>

      <ManualAudit
        config={config}
        disabled={running}
        onComplete={(run) => {
          setError(null);
          setFrom('full');
          setLeague(null);
          setOpenGrader(null);
          setFix(null);
          setLastPlan(null);
          setResult({ run, report: computeReport(run) });
        }}
      />

      <div className="panel">
        <h2>2. The grader</h2>
        <div className="grid2">
          <div>
            <label>Provider</label>
            <select value={provider} onChange={(e) => setProvider(e.target.value)}>
              <option value="mock">Mock grader (no key, deliberate flaws)</option>
              {PROVIDERS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label>Model id</label>
            <input value={model} onChange={(e) => setModel(e.target.value)} placeholder={provider === 'mock' ? 'not needed' : 'as listed by the provider'} disabled={provider === 'mock'} />
          </div>
          <div>
            <label>Your API key <span className="hint">used for this run only, never stored</span></label>
            <input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} disabled={provider === 'mock'} autoComplete="off" />
          </div>
          <div>
            <label>Or the demo code</label>
            <input value={demoCode} onChange={(e) => setDemoCode(e.target.value)} disabled={provider === 'mock'} autoComplete="off" />
          </div>
        </div>
      </div>

      <div className="panel">
        <div className="row">
          <button className="primary" onClick={() => run({ config, provider, model, apiKey, demoCode, from: 'full' })} disabled={running}>
            Run the full audit
          </button>
          <button onClick={() => abort.current?.abort()} disabled={!running}>
            Stop
          </button>
          <button onClick={download} disabled={!result}>
            Download run (JSON)
          </button>
          <button onClick={printCertificate} disabled={!result}>
            Print certificate
          </button>
        </div>
        <p>
          <label htmlFor="reopen-report">Reopen a downloaded report</label>
          <input
            id="reopen-report"
            type="file"
            accept=".json,application/json"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void reopenReport(file);
              e.target.value = '';
            }}
          />
        </p>
        {fileError && <p className="error" role="alert">{fileError}</p>}
        <p className="hint">
          {estimate.variants} variants × {config.repeats} runs = {estimate.calls} calls, plus a second round for any row the first round flags.
        </p>
        {from === 'full' && status}
      </div>

      <div ref={leagueRef} />
      {league && <LeagueTable league={league.table} onOpen={openLeagueGrader} open={openGrader} />}
      <div ref={reportRef} />
      {result?.saved && (
        <div className="banner">
          A saved run, not a live one: {result.run.meta.model} on {result.run.meta.provider === 'bedrock' ? 'Amazon Bedrock' : result.run.meta.provider}, {result.run.meta.startedAt.slice(0, 10)}.
        </div>
      )}
      {result?.run.meta.provider === 'manual' && (
        <div className="banner">
          Manual report: marks came from {result.run.meta.model} and were entered by you. The scores are not independently verified; report calculations match the automated audit. No scripts or marks were uploaded to this app.
        </div>
      )}
      {result && usesPlaceholderMarks(result.run) && (
        <div className="banner">
          The marks in &ldquo;Agrees with your marks&rdquo; are the author&apos;s intended bands for invented essays, not a teacher&apos;s marks, so that row shows how the test works rather than a finding.
        </div>
      )}
      {result && (
        <>
          <MarkingCertificate run={result.run} report={result.report} />
          <ReportCard
            run={result.run}
            report={result.report}
            onFix={result.run.meta.provider === 'manual' || running || fix?.progress ? undefined : fixAndRetest}
            savedFixFor={SAVED_FIXES.filter((f) => result.saved && f.model === result.run.meta.model).map((f) => f.test)}
            onSavedFix={loadSavedFix}
          />
        </>
      )}
      <div ref={fixRef} />
      {fix && <FixPanel fix={fix} onClose={() => setFix(null)} />}
      </main>
    </>
  );
}
