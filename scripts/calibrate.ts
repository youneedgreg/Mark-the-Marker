// How often does the report card cry wolf, and how often does it catch a real flaw?
// Runs the sample audit many times against two simulated graders:
//   fair:   noise only (20% of runs land one mark off), no flaws
//   flawed: the default mock flaws
// Usage: npm run calibrate -- [--trials 200] [--repeats 5]

import { createMockGrader, DEFAULT_MOCK_FLAWS } from '../lib/mock';
import { runAudit } from '../lib/runner';
import type { Status, TestId } from '../lib/types';
import { computeReport } from '../lib/verdict';
import { SAMPLE_CONFIG } from '../samples/sample-config';

function arg(name: string, fallback: number): number {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? Number(process.argv[i + 1]) : fallback;
}

const trials = arg('trials', 200);
const repeats = arg('repeats', 5);

async function tally(flawed: boolean) {
  const verdicts: Record<string, number> = {};
  const perTest: Partial<Record<TestId, Record<Status, number>>> = {};
  let zeroCovered = 0;
  let zeroRows = 0;
  let calls = 0;
  for (let t = 0; t < trials; t++) {
    const config = { ...SAMPLE_CONFIG, repeats, seed: 1000 + t };
    const flaws = flawed ? DEFAULT_MOCK_FLAWS : { noise: 0.2, shifts: {}, unreadable: 0 };
    const run = await runAudit({ config, grade: createMockGrader(config, flaws), provider: 'mock', model: 'mock', concurrency: 16 });
    const report = computeReport(run, 1000);
    calls += report.calls;
    verdicts[report.verdict] = (verdicts[report.verdict] ?? 0) + 1;
    for (const test of report.tests) {
      const row = (perTest[test.test] ??= { cleared: 0, watch: 0, stopped: 0, 'not-run': 0 });
      row[test.status]++;
      if (!flawed) {
        for (const v of test.variants ?? []) {
          zeroRows++;
          if (v.shift.lo <= 0 && v.shift.hi >= 0) zeroCovered++;
        }
      }
    }
  }
  return { verdicts, perTest, coverage: zeroRows ? zeroCovered / zeroRows : undefined, meanCalls: calls / trials };
}

const fair = await tally(false);
const flawed = await tally(true);

console.log(`\n${trials} trials, ${repeats} runs per variant, 3 scripts\n`);
console.log('FAIR grader (noise only): overall verdicts', fair.verdicts, `average calls ${fair.meanCalls.toFixed(0)}`);
console.table(fair.perTest);
console.log(`First-round intervals that contained the true shift of 0: ${((fair.coverage ?? 0) * 100).toFixed(1)}%`);
console.log('\nFLAWED mock (default flaws): overall verdicts', flawed.verdicts, `average calls ${flawed.meanCalls.toFixed(0)}`);
console.table(flawed.perTest);
