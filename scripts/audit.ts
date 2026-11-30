// Command-line audit. Examples:
//   npm run audit:mock
//   npm run audit -- --provider groq --model <model-id>
//   npm run audit -- --provider bedrock --model <model-or-inference-profile-id> --repeats 3
//   npm run audit -- --provider bedrock --model <id> --sample kcse   (the KCSE-style pack; default: community)
//   npm run audit -- --resume runs/<file>.json    (finish a run a daily limit cut short: same grader, same settings)
// Keys come from .env.local (see .env.example). Output: runs/<time>-<provider>.json and .md

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { reportToMarkdown } from '../lib/markdown';
import { createMockGrader } from '../lib/mock';
import { estimateCalls } from '../lib/plan';
import { createApiGrader, findProvider, PROVIDERS } from '../lib/providers';
import { runAudit } from '../lib/runner';
import type { AuditConfig, GradeFn, RunResult } from '../lib/types';
import { computeReport } from '../lib/verdict';
import { findSample } from '../samples/index';

try {
  process.loadEnvFile('.env.local');
} catch {
  // no .env.local: fine for the mock
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const resumeFile = arg('resume');
const resumeFrom: RunResult | undefined = resumeFile ? (JSON.parse(readFileSync(resumeFile, 'utf8')) as { run: RunResult }).run : undefined;
if (resumeFrom && (arg('config') || arg('repeats') || arg('sample'))) throw new Error('--resume keeps the saved run\'s settings: drop --config, --sample and --repeats.');
if (arg('config') && arg('sample')) throw new Error('Pass --config or --sample, not both.');

const providerId = arg('provider') ?? resumeFrom?.meta.provider ?? 'mock';
const model = arg('model') ?? resumeFrom?.meta.model ?? (providerId === 'mock' ? 'mock' : '');
let config: AuditConfig = resumeFrom?.config ?? (arg('config') ? JSON.parse(readFileSync(arg('config')!, 'utf8')) : findSample(arg('sample') ?? 'community'));
if (arg('repeats')) config = { ...config, repeats: Number(arg('repeats')) };
const concurrency = Number(arg('concurrency') ?? 4);

let grade: GradeFn;
if (providerId === 'mock') {
  grade = createMockGrader(config);
} else {
  const preset = findProvider(providerId);
  if (!preset) throw new Error(`Unknown provider "${providerId}". Use mock or one of: ${PROVIDERS.map((p) => p.id).join(', ')}`);
  if (!model) throw new Error('Pass --model <id>. Check the provider\'s model list on Day 1.');
  const apiKey = preset.keyEnv ? process.env[preset.keyEnv] : undefined;
  if (preset.keyEnv && !apiKey) throw new Error(`Set ${preset.keyEnv} in .env.local`);
  grade = createApiGrader({ preset, apiKey, model });
}

const est = estimateCalls(config);
console.log(`${config.title}: ${est.variants} variants × ${config.repeats} runs = ${est.calls} calls to ${providerId}/${model}`);
if (resumeFrom) {
  const have = resumeFrom.observations.filter((o) => !o.error && o.round === 1).length;
  console.log(`Resuming ${resumeFile}: ${have} first-round replies kept; only missing calls are made.`);
}

const t0 = Date.now();
const run = await runAudit({
  config,
  grade,
  provider: providerId,
  model,
  concurrency,
  resumeFrom,
  onProgress: (done, total) => {
    process.stdout.write(`\r${done}/${total} calls, ${Math.round((Date.now() - t0) / 60_000)} min`);
  },
});
process.stdout.write('\n');

const report = computeReport(run);
// A resumed run gets a new file, so the saved one is never overwritten.
const stamp = (resumeFrom ? new Date().toISOString() : run.meta.startedAt).replace(/[:.]/g, '-');
const out = arg('out') ?? `runs/${stamp}-${providerId}.json`;
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ run, report }, null, 2));
writeFileSync(out.replace(/\.json$/, '.md'), reportToMarkdown(run, report));

console.log(`\n${report.verdictText}`);
console.table(report.tests.map((t) => ({ test: t.title, result: t.status, headline: t.headline.slice(0, 110) })));
if (report.usage) console.log(`Tokens: ${report.usage.inputTokens.toLocaleString('en-US')} in, ${report.usage.outputTokens.toLocaleString('en-US')} out (${report.usage.calls} of ${report.calls} calls reported usage)`);
console.log(`Saved ${out} and ${out.replace(/\.json$/, '.md')}`);
if (report.failed > 0) console.log(`${report.failed} calls got no reply. When the provider's limit has reset: npm run audit -- --resume ${out}`);
