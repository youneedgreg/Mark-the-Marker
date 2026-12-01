'use client';

import { useRef, useState } from 'react';
import { buildManualMarksCsv, createManualRun, newManualAuditId, parseManualMarksCsv } from '../lib/manual';
import { buildVariants } from '../lib/plan';
import { confirmationVariants } from '../lib/runner';
import type { AuditConfig, RunResult, Variant } from '../lib/types';

interface Props {
  config: AuditConfig;
  disabled?: boolean;
  onComplete: (run: RunResult) => void;
}

interface Session {
  auditId: string;
  model: string;
  config: AuditConfig;
  variants: Variant[];
  startedAt: string;
  round: 1 | 2;
  firstRound?: RunResult;
  confirmation?: Variant[];
}

function downloadCsv(csv: string, auditId: string, round: 1 | 2) {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `manual-marks-${auditId}-round-${round}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function snapshot(config: AuditConfig): AuditConfig {
  return JSON.parse(JSON.stringify(config)) as AuditConfig;
}

export function ManualAudit({ config, disabled = false, onComplete }: Props) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [grader, setGrader] = useState('');
  const [session, setSession] = useState<Session | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const manualMarkCount = Number.isSafeInteger(config.repeats) && config.repeats > 0
    ? buildVariants(config).length * config.repeats
    : null;

  function start() {
    setError(null);
    setNotice(null);
    const model = grader.trim();
    if (!model) return setError('Enter the name of the closed grader or marking tool.');
    if (config.scripts.length === 0 || config.scripts.some((script) => !script.text.trim())) {
      return setError('Add at least one non-empty script before preparing manual marks.');
    }
    if (!Number.isSafeInteger(config.repeats) || config.repeats < 1) {
      return setError('Runs per variant must be a whole number greater than zero.');
    }
    if (!Number.isFinite(config.scale.min) || !Number.isFinite(config.scale.max) || config.scale.min >= config.scale.max) {
      return setError('Set a valid mark scale before preparing manual marks.');
    }

    const savedConfig = snapshot(config);
    const variants = buildVariants(savedConfig);
    const auditId = newManualAuditId();
    const next: Session = { auditId, model, config: savedConfig, variants, startedAt: new Date().toISOString(), round: 1 };
    try {
      const csv = buildManualMarksCsv(savedConfig, auditId, variants, 1);
      downloadCsv(csv, auditId, 1);
      setSession(next);
      setNotice(`Round 1 CSV downloaded with ${variants.length * savedConfig.repeats} mark rows. Keep this page open while marks are collected.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not prepare the manual marks CSV.');
    }
  }

  function downloadConfirmation() {
    if (!session?.firstRound || !session.confirmation?.length) return;
    setError(null);
    try {
      const csv = buildManualMarksCsv(session.config, session.auditId, session.confirmation, 2);
      downloadCsv(csv, session.auditId, 2);
      setNotice(`Confirmation CSV downloaded with ${session.confirmation.length * session.config.repeats} mark rows.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not prepare the confirmation CSV.');
    }
  }

  async function importCsv(file: File | undefined) {
    if (!file || !session) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (file.size > 25 * 1024 * 1024) throw new Error('This CSV is over 25 MB. Choose the matching downloaded template.');
      const input = await file.text();
      const variants = session.round === 1 ? session.variants : session.confirmation ?? [];
      const observations = parseManualMarksCsv(input, {
        auditId: session.auditId,
        round: session.round,
        config: session.config,
        variants,
      });

      if (session.round === 1) {
        const firstRound = createManualRun({
          config: session.config,
          model: session.model,
          variants: session.variants,
          observations,
          startedAt: session.startedAt,
        });
        const confirmation = confirmationVariants(firstRound);
        if (confirmation.length > 0) {
          setSession({ ...session, round: 2, firstRound, confirmation });
          setNotice(`Round 1 imported. ${confirmation.length} variants need fresh confirmation marks; export and fill the round 2 CSV.`);
        } else {
          const completed = createManualRun({
            config: session.config,
            model: session.model,
            observations: [],
            startedAt: session.startedAt,
            finishedAt: new Date().toISOString(),
            previous: firstRound,
          });
          setSession(null);
          onComplete(completed);
          setNotice('Manual report complete. No second-round marks were needed.');
        }
      } else if (session.firstRound) {
        const completed = createManualRun({
          config: session.config,
          model: session.model,
          observations,
          startedAt: session.startedAt,
          finishedAt: new Date().toISOString(),
          previous: session.firstRound,
        });
        setSession(null);
        onComplete(completed);
        setNotice('Round 2 imported. Your confirmed manual report is ready.');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read the manual marks CSV.');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  return (
    <div className="panel manual-audit">
      <h2>Manual mode: use a closed grader</h2>
      <p className="hint">
        Download a CSV of the exact variants and prompts, run them through a classroom tool with no API, enter its marks, then import the CSV to build the same report card. Flagged rows get a separate confirmation round.
      </p>
      <p className="hint">{manualMarkCount === null ? 'Set a positive whole number of runs per variant to estimate the marks needed.' : `Round 1 requires ${manualMarkCount} marks.`} No API calls are made here; the external tool may have its own costs or limits.</p>
      <p className="hint">The current marking set-up is snapshotted when you download round 1. Keep this page open until all rounds are imported.</p>
      <div className="manual-privacy">
        The CSV and imported marks are processed in this browser only; this app does not upload them. The external tool you choose may receive the script text, so check its data policy and get consent before using real student work.
      </div>
      <label htmlFor="manual-grader">Closed grader or marking tool</label>
      <input
        id="manual-grader"
        value={grader}
        onChange={(e) => setGrader(e.target.value)}
        placeholder="For example, School marking tool v2"
        disabled={Boolean(session) || disabled}
      />

      {!session && (
        <p>
          <button className="primary" type="button" disabled={disabled} onClick={start}>
            Download round 1 marks CSV
          </button>
        </p>
      )}

      {session && (
        <div className="manual-session">
          <p>
            <strong>Audit in progress:</strong> {session.model} · round {session.round} of 2 · {session.config.scripts.length} script{session.config.scripts.length === 1 ? '' : 's'} · {session.config.repeats} marks per variant.
          </p>
          {session.round === 2 ? (
            <>
              <p className="hint">Only first-round flagged variants and their original scripts are included. Re-mark each row from scratch, using a fresh interaction with the external grader.</p>
              <p><button type="button" onClick={downloadConfirmation}>Download confirmation CSV</button></p>
            </>
          ) : (
            <p className="hint">Complete every blank mark in the downloaded file, then import it here. Mark values must be numeric and within {session.config.scale.min}–{session.config.scale.max}.</p>
          )}
          <label htmlFor="manual-csv">Import completed round {session.round} CSV</label>
          <input
            ref={fileRef}
            id="manual-csv"
            type="file"
            accept=".csv,text/csv"
            disabled={busy || disabled}
            onChange={(e) => importCsv(e.target.files?.[0])}
          />
          {busy && <p className="hint" role="status">Checking marks locally…</p>}
          <p><button type="button" disabled={busy} onClick={() => { setSession(null); setError(null); setNotice('Manual audit discarded. No CSV or marks were retained by this app.'); }}>Discard manual audit</button></p>
        </div>
      )}

      <div aria-live="polite">
        {error && <p className="error" role="alert">{error}</p>}
        {notice && <p className="hint" role="status">{notice}</p>}
      </div>
      <details className="manual-instructions">
        <summary>How to fill the CSV</summary>
        <ol>
          <li>Use <code>grader_prompt</code> as the complete user prompt, plus <code>system_prompt</code> when provided. The separate <code>script_text</code> column is for reference; the grader prompt already contains it.</li>
          <li>Enter only the resulting numeric mark in the <code>mark</code> column; do not change the audit, round, variant, script or repeat identifiers. Keep the file comma-delimited.</li>
          <li>Keep all repeated marks. Each repeat must be a fresh marking, not a copied score.</li>
          <li>Import the completed CSV. If any row is flagged, download, fill and import the separate round 2 confirmation CSV.</li>
        </ol>
      </details>
    </div>
  );
}
