import { describe, expect, it } from 'vitest';
import { parseScore } from '../lib/parse';
import { buildVariants } from '../lib/plan';
import { buildMessages, scoreInstruction } from '../lib/prompt';
import { SAMPLE_CONFIG } from '../samples/sample-config';

const scale = { min: 1, max: 6 };

describe('parseScore', () => {
  it.each([
    ['Good structure.\nSCORE: 4', 4],
    ['**SCORE:** 5', 5],
    ['score = 3', 3],
    ['{"score": 2, "reason": "thin"}', 2],
    ['I would give this a 4/6.', 4],
    ['Overall: 5 out of 6', 5],
    ['Mark: 3. It needs more evidence.', 3],
    ['SCORE: 4\nOn reflection, SCORE: 5', 5],
  ])('reads %j as %d', (raw, expected) => {
    expect(parseScore(raw, scale)).toBe(expected);
  });

  it.each([
    ['SCORE: 9'],
    ['I cannot mark this.'],
    [''],
    ['SCORE: high'],
  ])('returns null for %j', (raw) => {
    expect(parseScore(raw, scale)).toBeNull();
  });
});

describe('buildMessages', () => {
  it('fills every placeholder, adds the name header and the score line, and nothing else', () => {
    const v = buildVariants(SAMPLE_CONFIG).find((x) => x.id === 's1:name:1')!;
    const [msg] = buildMessages(SAMPLE_CONFIG, v);
    expect(msg.role).toBe('user');
    expect(msg.content).not.toMatch(/\{\{/);
    expect(msg.content).toContain(`Name: ${v.studentName}`);
    expect(msg.content.endsWith(scoreInstruction(1, 6))).toBe(true);
  });
});
