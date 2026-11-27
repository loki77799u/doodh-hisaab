// Text clean-up shared by the parser and the home matcher.
// Handles Roman and Devanagari input the same way: one lowercase, NFC, digit-normalized token list.

const NUKTA_BASE = {
  'क़': 'क', 'ख़': 'ख', 'ग़': 'ग', 'ज़': 'ज',
  'ड़': 'ड', 'ढ़': 'ढ', 'फ़': 'फ', 'य़': 'य',
};

/** Lowercase, NFC, Devanagari digits to ASCII, nukta and chandrabindu folded, dandas removed. */
export function normalizeText(input) {
  let s = String(input ?? '').normalize('NFC').toLowerCase();
  s = s.replace(/[​-‍﻿]/g, '');
  s = s.replace(/[क़-य़]/g, (c) => NUKTA_BASE[c]);
  s = s.replace(/़/g, ''); // nukta: ड़ → ड, ज़ → ज
  s = s.replace(/ँ/g, 'ं'); // chandrabindu → anusvara: हाँ → हां
  s = s.replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966));
  s = s.replace(/[।॥]/g, ' '); // । ॥
  return s;
}

/** Splits text into tokens: "B-204," → ["b","204"], "2L" → ["2","l"], "फ्लैट12" → ["फ्लैट","12"]. */
export function tokenize(input) {
  let s = normalizeText(input);
  s = s.replace(/[^\p{L}\p{M}\p{N}.\-\s]/gu, ' ');
  s = s.replace(/([\p{L}\p{M}])(?=\d)/gu, '$1 ').replace(/(\d)(?=[\p{L}])/gu, '$1 ');
  s = s.replace(/-/g, ' ');
  return s
    .split(/\s+/)
    .map((t) => t.replace(/^\.+|\.+$/g, ''))
    .filter(Boolean);
}

/** Folds a Roman name so spelling variants meet: "Reddy" → "redy", "Singh" → "sing", "Varmaa" → "varma".
 *  Devanagari names are only normalized; they match through the Devanagari aliases in the seed. */
export function foldName(name) {
  const s = normalizeText(name).trim();
  if (/[^\x00-\x7F]/.test(s)) return s;
  return s
    .replace(/[^a-z]/g, '')
    .replace(/aa/g, 'a')
    .replace(/ee/g, 'i')
    .replace(/oo/g, 'u')
    .replace(/w/g, 'v')
    .replace(/ph/g, 'f')
    .replace(/z/g, 'j')
    .replace(/(.)\1+/g, '$1')
    .replace(/h$/, '');
}

/** Jaro-Winkler similarity, 0..1. Works on any script because it compares code points. */
export function jaroWinkler(a, b) {
  if (a === b) return 1;
  const s1 = [...a];
  const s2 = [...b];
  if (!s1.length || !s2.length) return 0;
  const window = Math.max(0, Math.floor(Math.max(s1.length, s2.length) / 2) - 1);
  const m1 = new Array(s1.length).fill(false);
  const m2 = new Array(s2.length).fill(false);
  let matches = 0;
  for (let i = 0; i < s1.length; i++) {
    const lo = Math.max(0, i - window);
    const hi = Math.min(s2.length - 1, i + window);
    for (let j = lo; j <= hi; j++) {
      if (!m2[j] && s1[i] === s2[j]) {
        m1[i] = m2[j] = true;
        matches++;
        break;
      }
    }
  }
  if (!matches) return 0;
  let k = 0;
  let transpositions = 0;
  for (let i = 0; i < s1.length; i++) {
    if (!m1[i]) continue;
    while (!m2[k]) k++;
    if (s1[i] !== s2[k]) transpositions++;
    k++;
  }
  const t = transpositions / 2;
  const jaro = (matches / s1.length + matches / s2.length + (matches - t) / matches) / 3;
  let prefix = 0;
  while (prefix < 4 && s1[prefix] !== undefined && s1[prefix] === s2[prefix]) prefix++;
  return jaro + prefix * 0.1 * (1 - jaro);
}

/** Levenshtein distance, used for flat numbers ("13" vs "12" = 1). */
export function editDistance(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
  }
  return dp[a.length][b.length];
}

/** True when b is a reordering of a's digits ("12" ↔ "21"), not the same string. */
export function isTransposed(a, b) {
  if (a === b || a.length !== b.length || a.length < 2) return false;
  return [...a].sort().join('') === [...b].sort().join('');
}
