// Command-line audit. Examples:
//   npm run audit:mock
//   npm run audit -- --provider openrouter --model <model-id>
//   npm run audit -- --provider gemini --model <model-id> --config my-config.json --repeats 3
// Keys come from .env.local (see .env.example). Output: runs/<time>-<provider>.json and .md

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { reportToMarkdown } from '../lib/markdown';
import { createMockGrader } from '../lib/mock';
import { estimateCalls } from '../lib/plan';
import { createApiGrader, findProvider, PROVIDERS } from '../lib/providers';
import { runAudit } from '../lib/runner';
import type { AuditConfig, GradeFn } from '../lib/types';
import { computeReport } from '../lib/verdict';
import { SAMPLE_CONFIG } from '../samples/sample-config';

try {
  process.loadEnvFile('.env.local');
} catch {
  // no .env.local: fine for the mock
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const providerId = arg('provider') ?? 'mock';
const model = arg('model') ?? (providerId === 'mock' ? 'mock' : '');
let config: AuditConfig = arg('config') ? JSON.parse(readFileSync(arg('config')!, 'utf8')) : SAMPLE_CONFIG;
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
  grade = createApiGrader({ baseUrl: preset.baseUrl, apiKey, model });
}

const est = estimateCalls(config);
console.log(`${config.title}: ${est.variants} variants × ${config.repeats} runs = ${est.calls} calls to ${providerId}/${model}`);

const run = await runAudit({
  config,
  grade,
  provider: providerId,
  model,
  concurrency,
  onProgress: (done, total) => {
    if (done % 10 === 0 || done === total) process.stdout.write(`\r${done}/${total} calls`);
  },
});
process.stdout.write('\n');

const report = computeReport(run);
const stamp = run.meta.startedAt.replace(/[:.]/g, '-');
const out = arg('out') ?? `runs/${stamp}-${providerId}.json`;
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({ run, report }, null, 2));
writeFileSync(out.replace(/\.json$/, '.md'), reportToMarkdown(run, report));

console.log(`\n${report.verdictText}`);
console.table(report.tests.map((t) => ({ test: t.title, result: t.status, headline: t.headline.slice(0, 110) })));
console.log(`Saved ${out} and ${out.replace(/\.json$/, '.md')}`);
