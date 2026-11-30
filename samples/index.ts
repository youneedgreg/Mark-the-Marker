// The sample set-ups the CLI can run with --sample <id>.

import type { AuditConfig, RunResult } from '../lib/types';
import { KCSE_CONFIG } from './kcse-config';
import { SAMPLE_CONFIG } from './sample-config';

export const SAMPLES: Record<string, AuditConfig> = {
  community: SAMPLE_CONFIG,
  kcse: KCSE_CONFIG,
};

export function findSample(id: string): AuditConfig {
  const sample = SAMPLES[id];
  if (!sample) throw new Error(`Unknown sample "${id}". Use one of: ${Object.keys(SAMPLES).join(', ')}`);
  return sample;
}

/**
 * True when every script in the run is a sample script with its placeholder mark unchanged, so the
 * "Agrees with your marks" row shows how the test works rather than a finding.
 */
export function usesPlaceholderMarks(run: RunResult): boolean {
  const all = Object.values(SAMPLES).flatMap((c) => c.scripts);
  return run.config.scripts.every((s) => {
    const sample = all.find((x) => x.id === s.id);
    return sample !== undefined && sample.text === s.text && sample.teacherMark === s.teacherMark;
  });
}
