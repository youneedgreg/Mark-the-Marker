// The sample set-ups the CLI can run with --sample <id>.

import type { AuditConfig } from '../lib/types';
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
