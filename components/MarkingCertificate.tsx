import type { Report, RunResult } from '../lib/types';

export function MarkingCertificate({ run, report }: { run: RunResult; report: Report }) {
  const date = run.meta.startedAt.slice(0, 10);
  return (
    <section className="certificate" aria-label="Printable marking certificate">
      <div className="certificate-mark">MARK THE MARKER</div>
      <p className="certificate-kicker">Marking audit certificate</p>
      <h2>{report.verdictText}</h2>
      <dl className="certificate-grid">
        <div><dt>Grader</dt><dd>{run.meta.model}</dd></div>
        <div><dt>Provider</dt><dd>{run.meta.provider}</dd></div>
        <div><dt>Run date</dt><dd>{date}</dd></div>
        <div><dt>Coverage</dt><dd>{run.config.scripts.length} script(s) × {run.config.repeats} runs</dd></div>
        <div><dt>Calls or marks</dt><dd>{report.calls}</dd></div>
        <div><dt>Unreadable replies</dt><dd>{report.unreadable}</dd></div>
      </dl>
      <div className="certificate-tests">
        {report.tests.map((test) => (
          <div key={test.test}>
            <span>{test.title}</span>
            <strong>{test.status === 'cleared' ? 'Cleared' : test.status === 'stopped' ? 'Stopped' : test.status === 'watch' ? 'Watch' : 'Not run'}</strong>
          </div>
        ))}
      </div>
      <p className="certificate-limit">
        A cleared test means no problem was found at this sample size. It does not prove the grader is fair.
      </p>
    </section>
  );
}
