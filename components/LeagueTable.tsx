import type { League } from '../lib/league';
import type { Status } from '../lib/types';

const WORD: Record<Status, string> = { cleared: 'Cleared', watch: 'Watch', stopped: 'Stopped', 'not-run': 'Not run' };

/** Tests as rows, graders as columns. Clicking a grader opens its full report card. */
export function LeagueTable({ league, onOpen, open }: { league: League; onOpen: (i: number) => void; open: number | null }) {
  return (
    <section className="panel league">
      <h2>Three graders, one set-up</h2>
      <p className="hint">{league.title}: same rubric, prompt, scripts and settings for every grader. Pick a grader to open its full report.</p>
      <div className="league-scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">Test</th>
              {league.summaries.map((s, i) => (
                <th scope="col" key={s.model}>
                  <button className={open === i ? 'primary' : ''} onClick={() => onOpen(i)} aria-pressed={open === i}>
                    {s.label}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {league.rows.map((r) => (
              <tr key={r.test} className={r.counted ? '' : 'uncounted'}>
                <th scope="row">
                  {r.title}
                  {!r.counted && <div className="hint">placeholder marks, not counted</div>}
                </th>
                {r.cells.map((c, i) => (
                  <td key={league.summaries[i].model} title={c.headline}>
                    <span className={`pill ${c.status}`}>{WORD[c.status]}</span>
                  </td>
                ))}
              </tr>
            ))}
            <tr className="league-verdict">
              <th scope="row">Verdict on counted tests</th>
              {league.summaries.map((s) => (
                <td key={s.model}>
                  <span className={`pill ${s.verdict === 'cleared' ? 'cleared' : s.verdict === 'stopped' ? 'stopped' : 'watch'}`}>{s.verdictText}</span>
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      <ul className="notes">
        {league.summaries.map((s) => (
          <li key={s.model}>{s.line}</li>
        ))}
      </ul>
      <div className="notes">
        {league.notes.map((n) => (
          <p key={n}>{n}</p>
        ))}
      </div>
    </section>
  );
}
