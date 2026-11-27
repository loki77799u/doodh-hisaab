import { readFileSync } from 'node:fs';
import { buildSeed } from '../core/seed.js';

export const TODAY = '2026-11-28';
export const NOW = Date.UTC(2026, 10, 28, 1, 0, 0); // 06:30 IST

export function loadJsonl(name) {
  return readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));
}

export function freshState() {
  return buildSeed(TODAY, NOW);
}

export function ctxAt(now = NOW, undoWindowMs = 30000) {
  return { today: TODAY, now, undoWindowMs };
}

export function inputOf(fx) {
  return {
    text: fx.in ?? fx.alts?.[0]?.text ?? '',
    alternatives: fx.alts,
    confidence: fx.confidence,
    source: fx.source ?? 'text',
  };
}

/** Checks only the keys listed in `expect`. Candidate scores are compared within ±0.01. */
export function matchesExpect(actual, expect) {
  const problems = [];
  for (const [key, want] of Object.entries(expect)) {
    const got = actual[key];
    if (key === 'candidates') {
      want.forEach((w, i) => {
        if (got?.[i]?.id !== w.id) problems.push(`candidates[${i}].id: want ${w.id}, got ${got?.[i]?.id}`);
        if (w.score !== undefined && Math.abs((got?.[i]?.score ?? -1) - w.score) > 0.011) {
          problems.push(`candidates[${i}].score: want ${w.score}, got ${got?.[i]?.score}`);
        }
      });
    } else if (JSON.stringify(got) !== JSON.stringify(want)) {
      problems.push(`${key}: want ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
    }
  }
  return problems;
}
