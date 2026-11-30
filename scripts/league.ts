// Grader league table from saved full audits of the same set-up.
// Usage: npm run league -- runs/<a>.json runs/<b>.json [runs/<c>.json …] [--out docs/league-table.md]

import { readFileSync, writeFileSync } from 'node:fs';
import { graderLabel } from '../lib/demo';
import { buildLeague, leagueToMarkdown } from '../lib/league';
import type { Report, RunResult } from '../lib/types';
import { usesPlaceholderMarks } from '../samples/index';

const args = process.argv.slice(2);
const outAt = args.indexOf('--out');
const out = outAt >= 0 ? args[outAt + 1] : undefined;
const files = args.filter((a, i) => a.endsWith('.json') && i !== outAt + 1);
if (files.length < 2) throw new Error('Pass at least two run files: npm run league -- runs/a.json runs/b.json');

const entries = files.map((f) => {
  const { run, report } = JSON.parse(readFileSync(f, 'utf8')) as { run: RunResult; report: Report };
  return { label: graderLabel(run.meta.model), run, report, placeholderMarks: usesPlaceholderMarks(run) };
});
const md = `${leagueToMarkdown(buildLeague(entries), entries.map((e) => e.label)).trimEnd()}\n- Source files: ${files.map((f) => `\`${f}\``).join(', ')}.\n`;
if (out) {
  writeFileSync(out, md);
  console.log(`Saved ${out}`);
} else {
  console.log(md);
}
