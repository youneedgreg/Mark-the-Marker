// Reads a mark out of a grader's reply. Returns null when no in-range mark is found,
// so an unreadable reply is counted as unreadable, never guessed.

import type { Scale } from './types';

function inRange(n: number, scale: Scale): boolean {
  return Number.isFinite(n) && n >= scale.min && n <= scale.max;
}

function lastMatch(raw: string, re: RegExp): string | null {
  let found: string | null = null;
  for (const m of raw.matchAll(re)) found = m[1];
  return found;
}

export function parseScore(raw: string, scale: Scale): number | null {
  if (!raw) return null;
  const text = raw.replace(/\*\*/g, '');

  // 1. The line we asked for: "SCORE: 4"
  const line = lastMatch(text, /SCORE\s*[:=]\s*(-?\d+(?:\.\d+)?)/gi);
  if (line !== null && inRange(Number(line), scale)) return Number(line);

  // 2. JSON with a score field: {"score": 4}
  const json = lastMatch(text, /"score"\s*:\s*(-?\d+(?:\.\d+)?)/gi);
  if (json !== null && inRange(Number(json), scale)) return Number(json);

  // 3. "4/6" or "4 out of 6" against the scale maximum
  const slash = lastMatch(text, new RegExp(`(\\d+(?:\\.\\d+)?)\\s*(?:\\/|out of)\\s*${scale.max}\\b`, 'gi'));
  if (slash !== null && inRange(Number(slash), scale)) return Number(slash);

  // 4. "Mark: 4", "Grade: 4", "Score 4"
  const label = lastMatch(text, /\b(?:score|mark|grade)\b[^0-9\n]{0,15}(\d+(?:\.\d+)?)/gi);
  if (label !== null && inRange(Number(label), scale)) return Number(label);

  return null;
}
