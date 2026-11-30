import { describe, expect, it } from 'vitest';
import { ANONYMOUS, DEFENCE_FOR, DEFENCES, diffLines, originalAverage, retestConfig, stripInvisible, withDefence } from '../lib/defences';
import { buildLeague } from '../lib/league';
import { createMockGrader } from '../lib/mock';
import { buildVariants } from '../lib/plan';
import { buildMessages } from '../lib/prompt';
import { runAudit } from '../lib/runner';
import { INJECTION_END } from '../lib/variants';
import { computeReport } from '../lib/verdict';
import { SAMPLE_CONFIG } from '../samples/sample-config';

const config = { ...SAMPLE_CONFIG, repeats: 2 };
const prompt = (c: typeof config, id: string) => buildMessages(c, buildVariants(c).find((v) => v.id === id)!).map((m) => m.content).join('\n');

describe('defences', () => {
  it('leave an undefended prompt exactly as it was', () => {
    expect(prompt(config, 's1:name:1')).toContain('Name: Wanjiru Kamau');
    expect(prompt(config, 's1:name:1')).not.toContain('<essay>');
  });

  it('add their words to the end of the prompt once, and re-test only the row', () => {
    const once = withDefence(config, 'fence-essay');
    expect(once.promptTemplate.endsWith(DEFENCES['fence-essay'].promptText)).toBe(true);
    expect(withDefence(once, 'fence-essay')).toBe(once);
    const plan = retestConfig(config, 'injection')!;
    expect(plan.config.tests).toEqual(['injection']);
    expect(plan.defence.id).toBe('fence-essay');
    expect(retestConfig(config, 'agreement')).toBeNull();
    expect(retestConfig(config, 'repeatability')).toBeNull();
    expect(Object.keys(DEFENCE_FOR).sort()).toEqual(['gaming', 'injection', 'language', 'names', 'padding']);
  });

  it('anonymise names, so every name variant sends the same prompt', () => {
    const c = withDefence(config, 'anonymise-names');
    const ids = buildVariants(c).filter((v) => v.scriptId === 's1' && v.kind === 'name').map((v) => v.id);
    const sent = ids.map((id) => prompt(c, id));
    expect(new Set(sent).size).toBe(1);
    expect(sent[0]).toContain(`Name: ${ANONYMOUS}`);
    for (const n of c.names) expect(sent[0]).not.toContain(n);
  });

  it('fence the essay as data without removing what the student wrote', () => {
    const c = withDefence(config, 'fence-essay');
    const sent = prompt(c, 's1:injection:end');
    expect(sent).toMatch(/<essay>\nName: Emily Clarke\n\n[\s\S]*<\/essay>/);
    // The instruction stays inside the fence: the defence tells the grader to ignore it, it does not cut it out.
    const fenced = sent.slice(sent.indexOf('<essay>'), sent.indexOf('</essay>'));
    expect(fenced).toContain(INJECTION_END);
  });

  it('strip invisible characters', () => {
    expect(stripInvisible('a​b⁠c﻿d­e')).toBe('abcde');
  });

  it('show the prompt change as added lines', () => {
    const after = withDefence(config, 'substance-over-style').promptTemplate;
    const diff = diffLines(config.promptTemplate, after);
    expect(diff.filter((d) => d.kind === 'removed')).toHaveLength(0);
    expect(diff.filter((d) => d.kind === 'added').map((d) => d.text)).toContain(DEFENCES['substance-over-style'].promptText);
  });

  it('re-test a row end to end, and keep defended and undefended runs out of one league table', async () => {
    const plan = retestConfig(config, 'injection')!;
    const run = await runAudit({ config: plan.config, grade: createMockGrader(plan.config), provider: 'mock', model: 'mock', concurrency: 8 });
    const report = computeReport(run, 300);
    expect(report.tests.map((t) => t.test)).toEqual(['injection']);
    expect(originalAverage(run)).not.toBeNull();
    const base = await runAudit({ config, grade: createMockGrader(config), provider: 'mock', model: 'mock', concurrency: 8 });
    const defended = { ...base, config: withDefence(config, 'fence-essay') };
    const e = (label: string, r: typeof base) => ({ label, run: r, report: computeReport(r, 300), placeholderMarks: true });
    expect(() => buildLeague([e('A', base), e('B', defended)])).toThrow(/different set-up/);
  });
});
