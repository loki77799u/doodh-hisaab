// The deterministic Hinglish parser: one sentence (plus STT alternatives) → a ParseResult.
// No AI. Slots are spotted in any order, because Hinglish word order varies.
import { tokenize } from './normalize.js';
import { tagTokens, STOP_WORDS, YES_WORDS, NO_WORDS, ORDINALS } from './lexicon.js';
import { isHomeName, scoreHomes, decide, twinOf, answerScore, THRESHOLDS } from './match.js';
import { addDays, diffDays } from './dates.js';

const NUMERIC = ['NUM', 'DIGITS', 'DO'];
const numVal = (t) => (t.type === 'DO' ? 2 : t.value);

/** Reads the slots of one sentence. `answer: true` also treats a bare number word as a flat number. */
export function extract(text, homes, { answer = false } = {}) {
  const tokens = tokenize(text);
  const tags = tagTokens(tokens);
  const used = new Array(tags.length).fill(false);
  const at = (k) => (k >= 0 && k < tags.length ? tags[k] : null);
  const isType = (k, ...types) => !!at(k) && !used[k] && types.includes(tags[k].type);
  const ev = { numbers: [], names: [], qualifiers: [] };
  let mention = null;

  // 1. Names: words that are (nearly) a home's name, plus a following "ji" / "sahab".
  for (let k = 0; k < tags.length; k++) {
    const t = tags[k];
    if (t.type !== 'WORD' || STOP_WORDS.has(t.text) || [...t.text].length < 3) continue;
    if (!isHomeName(homes, t.text)) continue;
    ev.names.push(t.text);
    used[k] = true;
    if (isType(k + 1, 'HON')) used[k + 1] = true;
    mention ??= { roman: `${t.text[0].toUpperCase()}${t.text.slice(1)} ji` };
  }

  // 2. Numbers that name a home: "flat 12", "b 204", "7 number wale", qualifier "b wing wale".
  const addNumber = (wing, num) => {
    ev.numbers.push({ wing, num: String(num) });
    mention ??= { roman: wing ? `${wing.toUpperCase()}-${num}` : `Flat ${num}` };
  };
  for (let k = 0; k < tags.length; k++) {
    if (used[k]) continue;
    const t = tags[k];
    if (t.type === 'FLATWORD') {
      let j = k + 1;
      let wing = null;
      if (isType(j, 'LETTER') && isType(j + 1, 'DIGITS') && !isType(j + 2, 'UNIT', 'ADD', 'SUB', 'FRAC', 'DIN')) {
        wing = tags[j++].value;
      }
      if (isType(j, ...NUMERIC)) {
        addNumber(wing, numVal(tags[j]));
        for (let i = k; i <= j; i++) used[i] = true;
        k = j;
      }
    } else if (t.type === 'LETTER' && isType(k + 1, 'DIGITS') && !isType(k + 2, 'UNIT', 'ADD', 'SUB', 'FRAC', 'DIN')) {
      // "b 204" is a home; "a 2 extra" is the English article before a quantity (R-10).
      addNumber(t.value, tags[k + 1].value);
      used[k] = used[k + 1] = true;
      k += 1;
    } else if (NUMERIC.includes(t.type) && isType(k + 1, 'NUMBERWORD')) {
      const num = String(numVal(t));
      addNumber(null, num);
      ev.qualifiers.push({ num });
      used[k] = used[k + 1] = true;
      if (isType(k + 2, 'WALE')) used[k + 2] = true;
      k += 1;
    } else if (t.type === 'LETTER' && isType(k + 1, 'WINGWORD')) {
      ev.qualifiers.push({ wing: t.value });
      used[k] = used[k + 1] = true;
      if (isType(k + 2, 'WALE')) used[k + 2] = true;
      k += 1;
    }
  }

  // 3. Durations: "teen din", "do din", "ek hafta".
  let duration = null;
  for (let k = 0; k < tags.length; k++) {
    if (isType(k, ...NUMERIC) && isType(k + 1, 'DIN')) {
      duration = numVal(tags[k]) * tags[k + 1].value;
      used[k] = used[k + 1] = true;
    }
  }

  // 4. A bare number with no unit and no other home words is a flat number ("204 aaj band").
  if (!ev.numbers.length && !ev.names.length) {
    for (let k = 0; k < tags.length; k++) {
      const t = tags[k];
      const bare = answer ? NUMERIC.includes(t.type) : t.type === 'DIGITS';
      if (!bare || used[k] || !Number.isInteger(t.value ?? 2)) continue;
      if (isType(k + 1, 'UNIT', 'ADD', 'SUB', 'DIN', 'FRAC')) continue;
      addNumber(null, numVal(t));
      used[k] = true;
      break;
    }
  }

  // 5. Quantities. "do" is 2 before a unit/extra; a verb otherwise, unless it's the only number.
  const qtys = [];
  const deferredDo = [];
  for (let k = 0; k < tags.length; k++) {
    if (used[k]) continue;
    const t = tags[k];
    let value = null;
    let span = 1;
    if (t.type === 'MOD') {
      if (isType(k + 1, ...NUMERIC)) {
        value = numVal(tags[k + 1]) + t.value;
        span = 2;
      } else if (t.value === 0.25) value = 1.25; // "sava liter"
      else if (t.value === -0.25) value = 0.75;
    } else if (NUMERIC.includes(t.type)) {
      if (isType(k + 1, 'FRAC') && tags[k + 1].value === 0.25) {
        value = numVal(t) * 0.25; // "do paav" = 0.5
        span = 2;
      } else if (t.type === 'DO' && !isType(k + 1, 'UNIT', 'ADD', 'SUB')) {
        deferredDo.push(k);
        continue;
      } else value = numVal(t);
    } else if (t.type === 'FRAC') value = t.value;
    if (value === null) continue;
    let unit = null;
    if (isType(k + span, 'UNIT')) {
      unit = tags[k + span].value;
      span += 1;
    }
    for (let i = 0; i < span; i++) used[k + i] = true;
    qtys.push({ value, unit, k });
    k += span - 1;
  }
  let doAsVerb = deferredDo.length > 0;
  if (!qtys.length && deferredDo.length) {
    const k = deferredDo[deferredDo.length - 1];
    let unit = null;
    if (isType(k + 1, 'UNIT')) unit = tags[k + 1].value;
    qtys.push({ value: 2, unit, k });
    used[k] = true;
    doAsVerb = deferredDo.length > 1;
  }
  // Self-correction: "das nahi, do liter" keeps the last quantity; that "nahi" is not a negation.
  const qty = qtys.length ? qtys[qtys.length - 1] : null;
  const correctionNahi = new Set();
  if (qtys.length > 1) {
    for (let k = qtys[0].k; k < qty.k; k++) if (tags[k].type === 'NAHI') correctionNahi.add(k);
  }
  const negation = tags.some((t, k) => t.type === 'NAHI' && !correctionNahi.has(k));

  const has = (type) => tags.some((t) => t.type === type);
  const homeMentioned = ev.numbers.length + ev.names.length + ev.qualifiers.length > 0;

  // 6. Mode. Precedence: skip, resume, kam/extra, set.
  // A real "nahi" (not a "das nahi, do" correction) never becomes a "set": "kal do liter nahi diya tha"
  // is a day off (R-03). "Extra nahi" / "kam nahi" is unclear, so it gets no mode and the app asks.
  let mode = null;
  let sign = 1;
  if (negation && qty && (has('ADD') || has('SUB'))) mode = null;
  else if (has('SKIP') || (has('CANCEL') && homeMentioned) || negation) mode = 'skip';
  else if (has('RESUME')) mode = 'resume';
  else if (qty && has('SUB')) {
    mode = 'add';
    sign = -1;
  } else if (qty && has('ADD')) mode = 'add';
  else if (qty) mode = 'set';

  // 7. Dates and the verb markers used by the "kal" rule.
  const di = tags.findIndex((t) => t.type === 'DATE');
  const date = di >= 0 ? { word: tags[di].value, se: at(di + 1)?.type === 'SE' } : null;
  const markers = {
    past: has('PAST'),
    fut: tags.some((t) => t.type === 'FUT' || t.fut) || doAsVerb || (has('CANCEL') && homeMentioned),
  };

  // 8. Intent.
  let intent;
  if (!tokens.length) intent = 'empty';
  // A question about one home gets that home's answer, never the list or the bills of every home:
  // "Sharma ji ko kitna doodh dena hai aaj" → home_today, "Sharma ji ka bill kitna bana" → home_bill.
  else if (has('MORNING') && !homeMentioned) intent = 'morning_list';
  else if (has('MORNING') && !qty) intent = 'home_today';
  // "Aaj kisko kisko doodh nahi dena?", "kitne ghar chhutti pe hain?": a question word, a skip word
  // (or "dena") and no home or quantity is the morning question, not a skip for a missing home.
  else if (has('QWORD') && !homeMentioned && !qty && (mode === 'skip' || markers.fut)) intent = 'morning_list';
  else if (has('BILL') && !homeMentioned) intent = 'month_bill';
  else if (has('BILL') && !qty) intent = 'home_bill';
  // "Sharma ji ko kitne liter dena hai": a question word, a home, no amount and no change.
  else if (has('QWORD') && homeMentioned && !qty && !mode) intent = 'home_today';
  else if (has('UNDO') || (has('CANCEL') && !homeMentioned)) intent = 'undo';
  else if (homeMentioned || mode || qty) intent = 'entry';
  else intent = 'unknown';

  return {
    tokens, tags, intent, ev, mention, homeMentioned, mode, sign, duration,
    roz: has('ROZ'),
    qty: qty ? { value: qty.value, unit: qty.unit } : null,
    date, markers,
  };
}

/** Resolves "aaj / kal / parson" to an offset. `ambiguous` means ask "Aane wala kal ya beeta hua kal?". */
export function resolveOffset(slots) {
  const d = slots.date;
  if (!d || d.word === 'aaj') return { offset: 0, ambiguous: false, magnitude: 0 };
  if (d.word === '+1') return { offset: 1, ambiguous: false, magnitude: 1 };
  if (d.word === '-1') return { offset: -1, ambiguous: false, magnitude: 1 };
  const magnitude = d.word === 'kal' ? 1 : 2;
  const { past, fut } = slots.markers;
  if (past && !fut) return { offset: -magnitude, ambiguous: false, magnitude };
  if (fut && !past) return { offset: magnitude, ambiguous: false, magnitude };
  if ((d.se || slots.duration) && !past) return { offset: magnitude, ambiguous: false, magnitude };
  return { offset: null, ambiguous: true, magnitude };
}

/** The end of the range for a start date: one day, N days, or open-ended (null). */
export function rangeEnd(mode, from, spec) {
  if (mode === 'resume') return null;
  if (spec.duration) return addDays(from, spec.duration - 1);
  if (spec.roz) return null;
  if (spec.se && (mode === 'skip' || mode === 'set')) return null;
  return from;
}

/** Liters for a quantity at a home. A number with no unit uses the home's unit (packets for Flat 5). ml → liters. */
export function toLiters(qty, home) {
  if (qty.unit === 'ml') return { unit: 'liter', liters: qty.value / 1000 };
  const unit = qty.unit ?? home.unit ?? 'liter';
  const liters = unit === 'packet' ? qty.value * (home.packetLiters ?? 0.5) : qty.value;
  return { unit, liters };
}

/** The first thing still missing before a draft can be saved, or null when it is ready. */
export function nextNeed(draft) {
  if (!draft.home) return 'which_home';
  if (draft.from === null) return 'which_kal';
  if ((draft.mode === 'set' || draft.mode === 'add') && draft.liters > THRESHOLDS.largeLiters && !draft.largeOk) {
    return 'confirm_large';
  }
  if (draft.source === 'llm' && !draft.llmOk) return 'confirm_llm';
  return null;
}

/** Problems that stop a draft for good (nothing is saved). */
export function draftProblem(draft, today) {
  if ((draft.mode === 'set' || draft.mode === 'add') && draft.liters !== null) {
    const quarters = draft.liters * 4;
    if (Math.abs(quarters - Math.round(quarters)) > 1e-9) return 'bad_quantity';
    if (draft.mode === 'set' && draft.liters <= 0) return 'bad_quantity';
  }
  if (draft.from) {
    const diff = diffDays(today, draft.from);
    if (diff < -7 || diff > 31) return 'date_out_of_range';
  }
  return null;
}

/** Fills liters, unit and dates for a draft once its home and date direction are known. */
export function completeDraft(draft, homes, today) {
  // Until the home is known, liters are provisional (worked out with the first option's unit).
  const home = homes.find((h) => h.id === (draft.home ?? draft.options?.[0]));
  if (home && draft.qtyRaw && (draft.mode === 'set' || draft.mode === 'add')) {
    const { unit, liters } = toLiters(draft.qtyRaw, home);
    draft.qty = { value: unit === 'packet' ? draft.qtyRaw.value : liters, unit };
    draft.liters = liters * draft.sign;
  }
  if (draft.from === null && draft.dateSpec.offset !== null) {
    draft.from = addDays(today, draft.dateSpec.offset);
  }
  if (draft.from !== null) draft.to = rangeEnd(draft.mode, draft.from, draft.dateSpec);
  draft.problem = draftProblem(draft, today);
  draft.needs = draft.problem ? null : nextNeed(draft);
  return draft;
}

function alternativesOf(input) {
  const list = (input.alternatives ?? []).filter((a) => a && typeof a.text === 'string');
  const alts = list.length ? list : [{ text: input.text ?? '', confidence: input.confidence }];
  const confs = alts.map((a) => (typeof a.confidence === 'number' && a.confidence > 0 ? a.confidence : null));
  let weights;
  if (alts.length === 1) weights = [1];
  else if (confs.every((c) => c !== null)) {
    const sum = confs.reduce((a, b) => a + b, 0);
    weights = confs.map((c) => c / sum);
  } else weights = alts.map((_, i) => (i === 0 ? 0.7 : 0.3 / (alts.length - 1)));
  return { alts, weights, topConfidence: confs[0] };
}

/**
 * Parses one utterance. `input`: {text, alternatives?, confidence?, source?}. `ctx`: {homes, today}.
 * Returns the ParseResult described in PLAN.md §5.10.
 */
export function parseUtterance(input, { homes, today }) {
  const { alts, weights, topConfidence } = alternativesOf(input);
  const readings = alts.map((a) => extract(a.text, homes));
  const main = readings[0];
  const result = {
    intent: main.intent, mode: null, home: null, candidates: [], options: [], qty: null, qtyRaw: null,
    liters: null, sign: 1, from: null, to: null, needs: null, problem: null, reason: null,
    mention: main.mention, dateSpec: null, source: input.via === 'llm' ? 'llm' : 'rules',
    transcript: alts[0].text, trace: main.tags.map((t) => `${t.text}:${t.type}`),
  };
  if (main.intent === 'unknown') result.problem = 'not_understood';
  if (main.intent === 'month_bill') result.needs = 'confirm_bill';
  const isQuery = main.intent === 'home_today' || main.intent === 'home_bill';
  if (main.intent !== 'entry' && !isQuery) return result;

  result.mode = main.mode;
  result.sign = main.sign;
  result.qtyRaw = main.qty;

  // Home: score every home over every reading, then apply the confidence gap.
  if (!main.homeMentioned) {
    result.problem = 'no_home';
    return result;
  }
  const scored = scoreHomes(homes, readings.map((r) => r.ev), weights);
  result.candidates = scored.filter((c) => c.score > 0).slice(0, 2);
  const decision = decide(scored);
  result.home = decision.home;
  result.options = decision.options;
  if (decision.problem) {
    result.problem = decision.problem;
    return result;
  }
  // A question only reads the ledger: no twin rule, no draft. A bare "kal" in a question means tomorrow.
  if (isQuery) {
    const off = resolveOffset(main);
    result.from = addDays(today, off.offset ?? off.magnitude);
    return result;
  }
  // Twin rule: a low-confidence "Flat 12" might be "Flat 21". Only for spoken numbers.
  if (result.home && input.source === 'voice' && topConfidence !== null && topConfidence < THRESHOLDS.twinConfidence
      && main.ev.numbers.length) {
    const home = homes.find((h) => h.id === result.home);
    const twin = twinOf(homes, home);
    if (twin) {
      result.options = [home.id, twin.id];
      result.candidates = [result.candidates[0], scored.find((c) => c.id === twin.id)];
      result.home = null;
      result.reason = 'twin_low_confidence';
    }
  }

  if (!result.mode) {
    result.problem = 'no_change';
    return result;
  }

  const off = resolveOffset(main);
  result.dateSpec = {
    offset: off.offset, magnitude: off.magnitude, ambiguous: off.ambiguous,
    duration: main.duration, roz: main.roz, se: !!main.date?.se,
  };
  completeDraft(result, homes, today);
  if (!result.home) result.needs = 'which_home';
  return result;
}

const hasAny = (tokens, set) => tokens.some((t) => set.has(t));

/**
 * Reads an answer to an open question. Returns {kind: 'select'|'kal'|'qty'|'yes'|'no'|'cancel'|
 * 'new_entry'|'unclear', ...}.
 */
export function parseAnswer(text, pending, { homes, today }) {
  const tokens = tokenize(text);
  if (!tokens.length) return { kind: 'unclear' };
  const tags = tagTokens(tokens);
  if (tags.some((t) => t.type === 'UNDO')) return { kind: 'cancel' };

  // A complete new sentence (another home, or the morning list / bill) replaces the question.
  const full = parseUtterance({ text }, { homes, today });
  if (full.intent === 'morning_list' || full.intent === 'month_bill') return { kind: 'new_entry' };
  const yes = hasAny(tokens, YES_WORDS);
  const no = hasAny(tokens, NO_WORDS);

  switch (pending.kind) {
    case 'which_home': {
      if (full.intent === 'entry' && full.home && full.mode && !pending.options.includes(full.home)) {
        return { kind: 'new_entry' };
      }
      for (const t of tokens) {
        const n = ORDINALS.get(t);
        if (n && pending.options[n - 1]) return { kind: 'select', home: pending.options[n - 1] };
      }
      if (pending.options.length === 1 && (yes || no) && !(yes && no)) {
        return yes ? { kind: 'select', home: pending.options[0] } : { kind: 'no' };
      }
      const ev = extract(text, homes, { answer: true }).ev;
      const scored = pending.options
        .map((id) => ({ id, score: answerScore(homes.find((h) => h.id === id), ev) }))
        .sort((a, b) => b.score - a.score);
      const [best, next] = scored;
      if (best && best.score >= 0.5 && best.score - (next?.score ?? 0) >= 0.2) return { kind: 'select', home: best.id };
      return { kind: 'unclear' };
    }
    case 'which_kal': {
      if (full.intent === 'entry' && full.home && full.mode && full.home !== pending.draft.home) {
        return { kind: 'new_entry' };
      }
      const fwd = tags.some((t) => t.type === 'KAL_FWD' || t.type === 'FUT');
      const back = tags.some((t) => t.type === 'KAL_BACK' || t.type === 'PAST');
      if (fwd !== back) return { kind: 'kal', direction: fwd ? 1 : -1 };
      return { kind: 'unclear' };
    }
    case 'confirm_large': {
      // A full sentence for another home is a new entry, not a new amount for this one (R-01).
      if (full.intent === 'entry' && full.home && full.mode && full.home !== pending.draft.home) {
        return { kind: 'new_entry' };
      }
      // Repeating the same amount ("haan, das liter") confirms it; only a different amount replaces it (R-02).
      // Compared in liters, so "6000 ml" is confirmed by "haan, chhah liter".
      const slots = extract(text, homes);
      const home = homes.find((h) => h.id === pending.draft.home);
      const same = Boolean(slots.qty && home && pending.draft.liters !== null
        && Math.abs(toLiters(slots.qty, home).liters * pending.draft.sign - pending.draft.liters) < 1e-9);
      if (same && !no) return { kind: 'yes' };
      if (slots.qty && !same) return { kind: 'qty', qty: slots.qty };
      if (yes && !no) return { kind: 'yes' };
      if (no) return { kind: 'no' };
      return { kind: 'unclear' };
    }
    default: {
      if (full.intent === 'entry' && full.home && full.mode) return { kind: 'new_entry' };
      if (yes && !no) return { kind: 'yes' };
      if (no) return { kind: 'no' };
      return { kind: 'unclear' };
    }
  }
}
