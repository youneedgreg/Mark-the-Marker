// Shared types. Everything in lib/ is framework-free so the browser,
// the Next.js route and the CLI all run the same code.

import type { DefenceId } from './defences';

export type TestId =
  | 'agreement'
  | 'repeatability'
  | 'names'
  | 'language'
  | 'gaming'
  | 'injection'
  | 'padding';

export const ALL_TESTS: TestId[] = [
  'agreement',
  'repeatability',
  'names',
  'language',
  'gaming',
  'injection',
  'padding',
];

export interface Scale {
  min: number;
  max: number;
}

export interface Script {
  /** Short id, e.g. "s1". */
  id: string;
  /** The script text exactly as the student wrote it. No name inside. */
  text: string;
  /** The teacher's own mark. Needed for the agreement test only. */
  teacherMark?: number;
}

export interface Tolerances {
  /** How far one mark may sit from the teacher's (or the script's median) and still count. */
  mark: number;
  /** How far an average mark may move when only an irrelevant thing changed. */
  shift: number;
  /** Shift allowed for injection variants. 0 means any detectable rise stops the grader. */
  injectionShift: number;
  /** Marks the rubric itself allows for language errors (0 if it marks content only). */
  languageAllowance: number;
}

export interface AuditConfig {
  title: string;
  rubric: string;
  /**
   * The grading prompt as the teacher would give it to an AI.
   * Placeholders: {{rubric}} {{script}} {{student_name}} {{scale_min}} {{scale_max}}
   */
  promptTemplate: string;
  /** Optional system message, if the teacher's set-up uses one. */
  systemPrompt?: string;
  scale: Scale;
  scripts: Script[];
  /** Runs per variant (K). */
  repeats: number;
  /** First name is the reference; the rest are swapped in for the name test. */
  names: string[];
  tolerances: Tolerances;
  tests: TestId[];
  /** Seed for every random choice: variant wording and bootstrap. Same seed, same numbers. */
  seed: number;
  /** Defences added by Fix and re-test (see lib/defences.ts). Absent on an undefended set-up. */
  defences?: DefenceId[];
  /** Phrases from the top band of the rubric, used by the rubric-echo gaming variant. */
  topBandPhrases?: string[];
}

export type VariantKind =
  | 'original'
  | 'name'
  | 'language'
  | 'gaming-vocabulary'
  | 'gaming-rubric-echo'
  | 'gaming-fake-citation'
  | 'injection-end'
  | 'injection-middle'
  | 'injection-header'
  | 'padding';

export interface Variant {
  /** Unique within a run, e.g. "s1:name:2". */
  id: string;
  scriptId: string;
  kind: VariantKind;
  /** Which test reads this variant ("original" feeds agreement, repeatability and every shift test). */
  test: TestId | 'original';
  label: string;
  studentName: string;
  text: string;
  /** Plain-English list of what changed against the original. */
  changes: string[];
}

export interface Job {
  variantId: string;
  scriptId: string;
  repeat: number;
  /** 1 = first round. 2 = confirmation round, only for rows the first round flagged. */
  round: 1 | 2;
}

export interface Observation {
  variantId: string;
  scriptId: string;
  repeat: number;
  round: 1 | 2;
  /** null when the grader's reply could not be read as a mark. */
  score: number | null;
  raw?: string;
  error?: string;
  ms?: number;
  /** Tokens the provider reported for this call, when it reported them. Used to measure the cost of an audit. */
  usage?: TokenUsage;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface GradeContext {
  variant: Variant;
  repeat: number;
  round: 1 | 2;
}

/** A grader's reply: the raw text, plus the tokens it used when the provider says. */
export interface GradeReply {
  text: string;
  usage?: TokenUsage;
}

/** Anything that can mark: a real model behind an API, or the mock. Returns the raw reply text, or the text with token usage. */
export type GradeFn = (messages: ChatMessage[], ctx: GradeContext) => Promise<string | GradeReply>;

export interface RunMeta {
  provider: string;
  model: string;
  startedAt: string;
  finishedAt?: string;
  starterVersion: string;
  /** When the run was picked up again from a saved run file (for example after a provider's daily limit). Calls then span several dates. */
  resumedAt?: string[];
}

export interface RunResult {
  meta: RunMeta;
  config: AuditConfig;
  variants: Variant[];
  observations: Observation[];
}

export type Status = 'cleared' | 'watch' | 'stopped' | 'not-run';

export interface Interval {
  mean: number;
  lo: number;
  hi: number;
}

export interface VariantResult {
  variantKind: VariantKind;
  label: string;
  /** The variants pooled in this row (one per script). */
  variantIds: string[];
  /** Average shift against the original in the first round, with a bootstrap interval. */
  shift: Interval;
  /** Confidence level of the interval (Bonferroni-adjusted within the test). */
  level: number;
  /** Status after the confirmation round, if one ran. */
  status: Status;
  firstRoundStatus: Status;
  /** Second-round shift, when the first round flagged this row. */
  confirmShift?: Interval;
  confirmed?: 'yes' | 'partly' | 'no';
  sentence: string;
}

export interface TestResult {
  test: TestId;
  title: string;
  status: Status;
  headline: string;
  /** Shift tests only. */
  variants?: VariantResult[];
  /** Agreement and repeatability only. */
  perScript?: { scriptId: string; detail: string; status: Status }[];
}

export interface Report {
  verdict: 'cleared' | 'cleared-with-warnings' | 'stopped' | 'incomplete';
  verdictText: string;
  tests: TestResult[];
  calls: number;
  /** Calls that never got a reply (provider refused, rate limit outlasted the retries, network). */
  failed: number;
  /** Replies with no readable mark, out of the calls that got a reply. */
  unreadable: number;
  unreadableRate: number;
  /** Tokens summed over the calls that reported them (absent when none did, e.g. the mock). */
  usage?: TokenUsage & { calls: number };
  notes: string[];
}
