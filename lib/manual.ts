// CSV round-trip for marks gathered from a closed grading tool. No file or
// score is sent to the Mark the Marker server.

import { buildJobs, buildVariants } from './plan';
import { buildMessages } from './prompt';
import { STARTER_VERSION } from './runner';
import type { AuditConfig, Job, Observation, RunResult, Variant } from './types';

const CSV_HEADERS = [
  'audit_id',
  'round',
  'variant_id',
  'script_id',
  'repeat',
  'label',
  'student_name',
  'changes',
  'script_text',
  'system_prompt',
  'grader_prompt',
  'scale_min',
  'scale_max',
  'mark',
];

const MAX_CSV_BYTES = 25 * 1024 * 1024;
const jobKey = (job: Pick<Job, 'variantId' | 'scriptId' | 'repeat'>) => `${job.variantId}|${job.scriptId}|${job.repeat}`;

export function newManualAuditId(): string {
  return crypto.randomUUID().replaceAll('-', '');
}

function spreadsheetSafe(value: string): string {
  return /^[\t\r ]*[=+\-@]/.test(value) ? `'${value}` : value;
}

function normalizedText(value: string): string {
  return value.replace(/\r\n?/g, '\n');
}

function csvCell(value: string): string {
  const safe = spreadsheetSafe(value);
  return `"${safe.replaceAll('"', '""')}"`;
}

function toCsv(rows: string[][]): string {
  return `${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

export function buildManualMarksCsv(config: AuditConfig, auditId: string, variants: Variant[], round: 1 | 2): string {
  const variantById = new Map(variants.map((variant) => [variant.id, variant]));
  const jobs = buildJobs(variants, config.repeats, round);
  const rows = jobs.map((job) => {
    const variant = variantById.get(job.variantId)!;
    const messages = buildMessages(config, variant);
    return [
      auditId,
      String(round),
      variant.id,
      job.scriptId,
      String(job.repeat + 1),
      variant.label,
      variant.studentName,
      variant.changes.join('; '),
      variant.text,
      messages.find((message) => message.role === 'system')?.content ?? '',
      messages.find((message) => message.role === 'user')?.content ?? '',
      String(config.scale.min),
      String(config.scale.max),
      '',
    ];
  });
  const csv = toCsv([CSV_HEADERS, ...rows]);
  if (new TextEncoder().encode(csv).byteLength > MAX_CSV_BYTES) {
    throw new Error('The manual marks CSV would exceed 25 MB. Reduce the number or size of scripts and try again.');
  }
  return csv;
}

export function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let closedQuote = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
        closedQuote = true;
      } else {
        cell += char;
      }
      continue;
    }

    if (closedQuote && char !== ',' && char !== '\r' && char !== '\n' && !/[ \t]/.test(char)) {
      throw new Error(`Invalid CSV near character ${i + 1}: unexpected text after a quoted field.`);
    }
    if (char === ',' || char === '\r' || char === '\n') {
      row.push(cell);
      cell = '';
      closedQuote = false;
      if (char === ',') continue;
      if (char === '\r' && text[i + 1] === '\n') i++;
      if (row.some((value) => value !== '')) rows.push(row);
      row = [];
      continue;
    }
    if (char === '"') {
      if (cell.length !== 0 || closedQuote) throw new Error(`Invalid CSV near character ${i + 1}: unexpected quote.`);
      quoted = true;
      continue;
    }
    if (!closedQuote) cell += char;
  }

  if (quoted) throw new Error('Invalid CSV: a quoted field was not closed.');
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    if (row.some((value) => value !== '')) rows.push(row);
  }
  return rows;
}

export function parseManualMarksCsv(
  input: string,
  options: { auditId: string; round: 1 | 2; config: AuditConfig; variants: Variant[] },
): Observation[] {
  if (new TextEncoder().encode(input).byteLength > MAX_CSV_BYTES) {
    throw new Error('This CSV is over 25 MB. Use the matching file downloaded for this manual audit.');
  }
  const rows = parseCsvRows(input.replace(/^\uFEFF/, ''));
  if (rows.length === 0) throw new Error('The CSV is empty.');

  const headers = rows[0].map((header) => header.trim());
  const positions = new Map<string, number>();
  headers.forEach((header, i) => {
    if (!header) throw new Error('The CSV contains an empty column name.');
    if (positions.has(header)) throw new Error(`The CSV contains a duplicate "${header}" column.`);
    positions.set(header, i);
  });
  for (const header of ['audit_id', 'round', 'variant_id', 'script_id', 'repeat', 'script_text', 'system_prompt', 'grader_prompt', 'scale_min', 'scale_max', 'mark']) {
    if (!positions.has(header)) throw new Error(`This is not a manual marks CSV: the "${header}" column is missing.`);
  }
  if (rows.length < 2) throw new Error('The CSV has no mark rows.');

  const variants = new Map(options.variants.map((variant) => [variant.id, variant]));
  const expected = buildJobs(options.variants, options.config.repeats, options.round);
  const expectedByKey = new Map(expected.map((job) => [jobKey(job), job]));
  const expectedContent = new Map<string, Record<string, string>>();
  expected.forEach((job) => {
    const variant = variants.get(job.variantId)!;
    const messages = buildMessages(options.config, variant);
    expectedContent.set(jobKey(job), {
      script_text: variant.text,
      system_prompt: messages.find((message) => message.role === 'system')?.content ?? '',
      grader_prompt: messages.find((message) => message.role === 'user')?.content ?? '',
      scale_min: String(options.config.scale.min),
      scale_max: String(options.config.scale.max),
    });
  });
  const marks = new Map<string, number>();
  const at = (row: string[], name: string) => row[positions.get(name)!]?.trim() ?? '';
  const exact = (row: string[], name: string) => row[positions.get(name)!] ?? '';

  rows.slice(1).forEach((row, index) => {
    const line = index + 2;
    if (row.length !== headers.length) throw new Error(`CSV row ${line} has ${row.length} fields; expected ${headers.length}.`);
    const auditId = at(row, 'audit_id');
    const round = at(row, 'round');
    const variantId = at(row, 'variant_id');
    const scriptId = at(row, 'script_id');
    const repeatText = at(row, 'repeat');
    if (auditId !== options.auditId) throw new Error(`CSV row ${line} belongs to a different manual audit.`);
    if (round !== String(options.round)) throw new Error(`CSV row ${line} is for round ${round || '(blank)'}, not round ${options.round}.`);
    if (!/^[1-9]\d*$/.test(repeatText)) throw new Error(`CSV row ${line} has an invalid repeat number.`);
    const job = { variantId, scriptId, repeat: Number(repeatText) - 1 };
    const key = jobKey(job);
    const expectedJob = expectedByKey.get(key);
    if (!expectedJob || !variants.has(variantId)) throw new Error(`CSV row ${line} is not part of this manual audit.`);
    if (marks.has(key)) throw new Error(`CSV has a duplicate mark for ${variantId}, repeat ${repeatText}.`);
    const content = expectedContent.get(key)!;
    for (const name of ['script_text', 'system_prompt', 'grader_prompt', 'scale_min', 'scale_max']) {
      const actual = exact(row, name);
      if (normalizedText(actual) !== normalizedText(content[name]) && normalizedText(actual) !== normalizedText(spreadsheetSafe(content[name]))) {
        throw new Error(`CSV row ${line} has changed ${name.replaceAll('_', ' ')}. Use the exact downloaded variant and prompt for this manual audit.`);
      }
    }

    const markText = at(row, 'mark');
    if (!/^-?\d+(?:\.\d+)?$/.test(markText)) throw new Error(`CSV row ${line} needs one numeric mark in the "mark" column.`);
    const mark = Number(markText);
    if (!Number.isFinite(mark) || mark < options.config.scale.min || mark > options.config.scale.max) {
      throw new Error(`CSV row ${line} mark must be between ${options.config.scale.min} and ${options.config.scale.max}.`);
    }
    marks.set(key, mark);
  });

  const missing = expected.filter((job) => !marks.has(jobKey(job)));
  if (missing.length) {
    throw new Error(`CSV is missing ${missing.length} mark${missing.length === 1 ? '' : 's'}; complete every row before importing.`);
  }

  return expected.map((job) => {
    const mark = marks.get(jobKey(job))!;
    return { ...job, score: mark, raw: `Manual mark: ${mark}` };
  });
}

export function createManualRun(options: {
  config: AuditConfig;
  model: string;
  variants?: Variant[];
  observations: Observation[];
  startedAt: string;
  finishedAt?: string;
  previous?: RunResult;
}): RunResult {
  const variants = options.previous?.variants ?? options.variants ?? buildVariants(options.config);
  return {
    meta: {
      provider: 'manual',
      model: options.model,
      startedAt: options.previous?.meta.startedAt ?? options.startedAt,
      ...(options.finishedAt ? { finishedAt: options.finishedAt } : {}),
      starterVersion: STARTER_VERSION,
    },
    config: options.config,
    variants,
    observations: [...(options.previous?.observations ?? []), ...options.observations],
  };
}
