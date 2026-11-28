// Fuzzy home matching with a confidence gap.
// A home is saved only when it clearly wins: top ≥ 0.85 and the runner-up < 0.5. Otherwise the app asks.
import { foldName, jaroWinkler, editDistance, isTransposed } from './normalize.js';

export const THRESHOLDS = {
  save: 0.85, // top score needed to save without asking
  second: 0.5, // the runner-up must stay below this
  ask: 0.5, // below this the home is "not on the list"
  nearName: 0.93, // Jaro-Winkler for a near (misspelled) name
  twinConfidence: 0.7, // STT confidence below which "12" may really be "21"
  largeLiters: 5, // above this, confirm ("Das liter? Pakka?")
};

const DEVA = /[\u0900-\u097F]/;

/** How a folded name sounds: first letter, then consonants only, aspiration and "sh"/"ng" simplified.
 *  "agarval" and "agraval" (from अग्रवाल) both → "agrvl". */
export function skeleton(folded) {
  const s = folded.replace(/sh/g, 's').replace(/ng/g, 'n').replace(/([bcdgjkpt])h/g, '$1');
  return s[0] + s.slice(1).replace(/[aeiouy]/g, '');
}

const nameKeyCache = new WeakMap();
function nameKeys(home) {
  if (!nameKeyCache.has(home)) {
    nameKeyCache.set(home, home.names.map((n) => {
      const key = foldName(n);
      return { key, deva: DEVA.test(n), sound: skeleton(key) };
    }));
  }
  return nameKeyCache.get(home);
}

/** Score for a spoken number like {wing:'b', num:'204'} against a home's number. */
export function numberScore(home, mention) {
  const h = home.number;
  if (!h?.num) return 0; // a home known only by name
  if (mention.num === h.num) {
    if (mention.wing === h.wing) return 1.0;
    if (!mention.wing || !h.wing) return 0.9; // "204" for B-204
    return 0.3; // same number, different wing
  }
  if (mention.wing && h.wing && mention.wing !== h.wing) return 0;
  if (isTransposed(mention.num, h.num)) return 0.4; // 12 ↔ 21
  if (editDistance(mention.num, h.num) === 1) return 0.3; // 13 vs 12
  return 0;
}

/**
 * 0.9 for an exact name or alias (after folding); 0.85 when a Hindi-script word sounds the same as an
 * English-spelled name (अग्रवाल ↔ Agarwal, नायर ↔ Nair), which is enough to save; 0.7 for a near spelling.
 */
export function nameScore(home, token) {
  const f = foldName(token);
  const tokenDeva = DEVA.test(token);
  const sound = skeleton(f);
  let best = 0;
  for (const k of nameKeys(home)) {
    if (f === k.key) return 0.9;
    if (tokenDeva !== k.deva && sound.length >= 2 && sound === k.sound) best = Math.max(best, 0.85);
    else if (jaroWinkler(f, k.key) >= THRESHOLDS.nearName) best = Math.max(best, 0.7);
  }
  return best;
}

/** True when a word is (nearly) the name of some home. Used to pick name tokens out of a sentence. */
export function isHomeName(homes, token) {
  return homes.some((h) => nameScore(h, token) > 0);
}

function qualifierMatches(home, q) {
  if (!home.qualifier) return null;
  return Boolean((q.wing && home.qualifier.wing === q.wing) || (q.num && home.qualifier.num === q.num));
}

/**
 * Per-home score for one reading of the sentence. `numberHit`: some home's number matched what was
 * said (≥ 0.9). Then a home whose number has nothing to do with it keeps only half its name score:
 * "Gupta ji B-102" names B-102, not the other Gupta at Flat 7. A related number (12 ↔ 21) keeps the
 * full name score, so "Sharma ji flat 21" still asks.
 */
export function scoreHome(home, ev, { numberHit = false } = {}) {
  const num = Math.max(0, ...ev.numbers.map((m) => numberScore(home, m)));
  let name = Math.max(0, ...ev.names.map((t) => nameScore(home, t)));
  if (numberHit && num === 0) name /= 2;
  let score = Math.max(num, name);
  if (num >= 0.9 && name >= 0.7) score += 0.1; // name and number agree
  if (score > 0) {
    for (const q of ev.qualifiers) {
      const m = qualifierMatches(home, q);
      if (m === true) score += 0.1;
      else if (m === false) score -= 0.5; // "B-wing wale" said, this is the 7-number Gupta
    }
  }
  return Math.min(1, Math.max(0, score));
}

/** Scores every home across STT alternatives, weighted by confidence. Ties keep route order. */
export function scoreHomes(homes, evidences, weights = [1]) {
  const hits = evidences.map((ev) => homes.some((h) => ev.numbers.some((m) => numberScore(h, m) >= 0.9)));
  return homes
    .map((home) => ({
      id: home.id,
      score: evidences.reduce((sum, ev, i) => sum + (weights[i] ?? 0) * scoreHome(home, ev, { numberHit: hits[i] }), 0),
      route: home.route,
    }))
    .sort((a, b) => b.score - a.score || a.route - b.route)
    .map(({ id, score }) => ({ id, score: Math.round(score * 100) / 100 }));
}

/** Applies the confidence gap. Returns the saved home, a question with options, or "not on the list". */
export function decide(scored) {
  const [top, second] = scored;
  if (!top || top.score < THRESHOLDS.ask) return { home: null, needs: null, problem: 'unknown_home', options: [] };
  const runnerUp = second?.score ?? 0;
  if (top.score >= THRESHOLDS.save && runnerUp < THRESHOLDS.second) {
    return { home: top.id, needs: null, problem: null, options: [] };
  }
  const options = runnerUp >= THRESHOLDS.second ? [top.id, second.id] : [top.id];
  return { home: null, needs: 'which_home', problem: null, options };
}

/** The confusable twin of a home (Flat 12 ↔ Flat 21), if there is one on the route. */
export function twinOf(homes, home) {
  return homes.find(
    (h) => h.id !== home.id && home.number.num && h.number.num && h.number.wing === home.number.wing
      && isTransposed(h.number.num, home.number.num),
  ) ?? null;
}

/** Scoring used only for answers to "which home?": a qualifier alone ("B-wing wale") is enough. */
export function answerScore(home, ev) {
  let s = Math.max(
    0,
    ...ev.numbers.map((m) => numberScore(home, m)),
    ...ev.names.map((t) => nameScore(home, t)),
  );
  for (const q of ev.qualifiers) {
    const m = qualifierMatches(home, q);
    if (m === true) s = Math.max(s, 0.95);
    else if (m === false) s = Math.min(s, 0.1);
  }
  return s;
}
