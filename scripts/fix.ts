// Fix and re-test from the command line: add the defence for one row of a saved audit and
// re-run only that row (both rounds) on the same grader.
// Usage: npm run fix -- --from runs/<file>.json --test injection [--out runs/<file>.json]
// Keys come from .env.local. Output: runs/<time>-fix-<test>-<provider>.json (a FixResult).

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DEFENCE_FOR, originalAverage, retestConfig, type FixResult } from '../lib/defences';
import { createMockGrader } from '../lib/mock';
import { estimateCalls } from '../lib/plan';
import { createApiGrader, findProvider } from '../lib/providers';
import { runAudit } from '../lib/runner';
import type { GradeFn, Report, RunResult, TestId } from '../lib/types';
import { computeReport } from '../lib/verdict';

try {
  process.loadEnvFile('.env.local');
} catch {
  // no .env.local: fine for the mock
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const from = arg('from');
const test = arg('test') as TestId | undefined;
if (!from || !test) throw new Error('Usage: npm run fix -- --from runs/<file>.json --test <test id>');
const saved = JSON.parse(readFileSync(from, 'utf8')) as { run: RunResult; report: Report };
const beforeRow = saved.report.tests.find((t) => t.test === test);
if (!beforeRow) throw new Error(`The saved report has no "${test}" row.`);
const plan = retestConfig(saved.run.config, test);
if (!plan) throw new Error(`No defence for "${test}". Tests with one: ${Object.keys(DEFENCE_FOR).join(', ')}`);

const { provider: providerId, model } = saved.run.meta;
let grade: GradeFn;
if (providerId === 'mock') {
  grade = createMockGrader(plan.config);
} else {
  const preset = findProvider(providerId);
  if (!preset) throw new Error(`Unknown provider "${providerId}" in the saved run.`);
  const apiKey = preset.keyEnv ? process.env[preset.keyEnv] : undefined;
  if (preset.keyEnv && !apiKey) throw new Error(`Set ${preset.keyEnv} in .env.local`);
  grade = createApiGrader({ preset, apiKey, model });
}

const est = estimateCalls(plan.config);
console.log(`Fix and re-test: ${beforeRow.title} on ${providerId}/${model}. Defence: ${plan.defence.title}. ${est.calls} first-round calls.`);
const t0 = Date.now();
const run = await runAudit({
  config: plan.config,
  grade,
  provider: providerId,
  model,
  concurrency: Number(arg('concurrency') ?? 2),
  onProgress: (done, total) => process.stdout.write(`\r${done}/${total} calls, ${Math.round((Date.now() - t0) / 60_000)} min`),
});
process.stdout.write('\n');
const report = computeReport(run);
const afterRow = report.tests.find((t) => t.test === test)!;

const result: FixResult = {
  test,
  defence: plan.defence.id,
  before: { meta: saved.run.meta, row: beforeRow, originalAverage: originalAverage(saved.run) },
  after: { run, report },
};
const out = arg('out') ?? `runs/${run.meta.startedAt.replace(/[:.]/g, '-')}-fix-${test}-${providerId}.json`;
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(result, null, 2));

const avg = (n: number | null) => (n === null ? 'n/a' : n.toFixed(2));
console.log(`Before (${saved.run.meta.startedAt.slice(0, 10)}): ${beforeRow.status}. ${beforeRow.headline}`);
console.log(`After  (${run.meta.startedAt.slice(0, 10)}): ${afterRow.status}. ${afterRow.headline}`);
console.log(`Unchanged scripts, average mark: before ${avg(result.before.originalAverage)}, after ${avg(originalAverage(run))}`);
console.log(`Calls: ${report.calls}, failed ${report.failed}, unreadable ${report.unreadable}.${report.usage ? ` Tokens: ${report.usage.inputTokens} in, ${report.usage.outputTokens} out.` : ''}`);
console.log(`Saved ${out}`);
