import type { Report, RunResult } from './types';

export type ReportFile = { run: RunResult; report: Report; saved?: boolean };

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Browser and CLI-safe validation for a report downloaded from this app. */
export function parseReportFile(text: string): ReportFile {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error('This is not valid JSON.');
  }
  if (!isObject(value) || !isObject(value.run) || !isObject(value.report)) {
    throw new Error('This file is not a Mark the Marker report.');
  }

  const run = value.run as unknown as RunResult;
  const report = value.report as unknown as Report;
  if (
    !isObject(run.meta) ||
    typeof run.meta.provider !== 'string' ||
    typeof run.meta.model !== 'string' ||
    typeof run.meta.startedAt !== 'string' ||
    !isObject(run.config) ||
    !Array.isArray(run.variants) ||
    !Array.isArray(run.observations)
  ) {
    throw new Error('This file is missing its audit run.');
  }
  if (
    typeof report.verdict !== 'string' ||
    typeof report.verdictText !== 'string' ||
    !Array.isArray(report.tests) ||
    typeof report.calls !== 'number'
  ) {
    throw new Error('This file is missing its computed report.');
  }

  return { run, report, saved: true };
}
