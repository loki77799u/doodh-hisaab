// The milkman's own homes, typed in by the owner: one row per home → the same home objects the demo
// seed uses (number, names, spoken form, qualifier for two homes with one name, unit, price).
import { tokenize, normalizeText, foldName } from './normalize.js';
import { capitalize } from './numbers.js';
import { normalizeIndianMobile, formatIndianMobile } from './whatsapp.js';

export const MAX_HOMES = 60;
const HONORIFICS = new Set(['ji', 'jee', 'sahab', 'saheb', 'sahib', 'madam', 'madame', 'aunty', 'auntie', 'uncle',
  'bhaiya', 'bhai', 'didi', 'mr', 'mrs', 'ms', 'shri', 'smt', 'जी', 'साहब', 'साहेब', 'मैडम', 'आंटी', 'अंकल', 'भैया', 'दीदी', 'श्री', 'श्रीमती']);
const PLACE_WORDS = new Set(['flat', 'house', 'h', 'no', 'number', 'room', 'ghar', 'makan', 'फ्लैट', 'मकान', 'घर', 'नंबर']);
const WING_DEVA = { a: 'ए', b: 'बी', c: 'सी', d: 'डी', e: 'ई', f: 'एफ', g: 'जी', h: 'एच' };

/** "B-204" → {wing:'b', num:'204'}, "Flat 12" → {wing:null, num:'12'}, "Doctor sahab" → null. */
export function parsePlace(place) {
  const tokens = tokenize(place);
  const k = tokens.findLastIndex((t) => /^\d+$/.test(t));
  if (k < 0) return null;
  const prev = tokens[k - 1];
  const wing = prev && /^[a-h]$/.test(prev) ? prev : null;
  return { wing, num: String(Number(tokens[k])) };
}

/** Name keys for matching: "Ramesh Sharma ji / रमेश शर्मा" → ["ramesh", "sharma", "रमेश", "शर्मा"]. */
export function nameKeys(name) {
  const words = normalizeText(name).split(/[\s/,]+/).filter((w) => w && !HONORIFICS.has(w));
  return [...new Set(words.filter((w) => [...foldName(w)].length >= 3))];
}

function placeLabel(place, number) {
  const p = String(place ?? '').trim().replace(/\s+/g, ' ');
  if (!p) return null;
  if (/^\d+$/.test(p)) return `No. ${number.num}`;
  if (/^flat\s*\d+$/i.test(p)) return `Flat ${number.num}`;
  if (number?.wing && /^[a-h]\s*-?\s*\d+$/i.test(p)) return `${number.wing.toUpperCase()}-${number.num}`;
  return capitalize(p);
}

function spokenDeva(label, number) {
  if (!number) return label;
  if (/^Flat /.test(label)) return `फ्लैट ${number.num}`;
  if (/^No\. /.test(label)) return `नंबर ${number.num}`;
  if (number.wing && label === `${number.wing.toUpperCase()}-${number.num}`) return `${WING_DEVA[number.wing]} ${number.num}`;
  return label;
}

const isQuarter = (n) => Number.isFinite(n) && Math.abs(n * 4 - Math.round(n * 4)) < 1e-9;

/**
 * Validates the owner's rows and builds home objects. A row: {place, name, usual, unit, price, whatsapp?}.
 * Returns {homes, rows} or {error, row} (row is 1-based, for the form).
 */
export function buildHomes(input) {
  if (!Array.isArray(input)) return { error: 'Send a list of homes.' };
  const rows = input
    .map((r) => ({
      place: String(r?.place ?? '').trim().slice(0, 24),
      name: String(r?.name ?? '').trim().slice(0, 40),
      usual: Number(r?.usual ?? 1),
      unit: r?.unit === 'packet' ? 'packet' : 'liter',
      price: Number(r?.price ?? 60),
      whatsapp: String(r?.whatsapp ?? '').trim().slice(0, 24),
    }))
    .filter((r) => r.place || r.name);
  if (!rows.length) return { error: 'Add at least one home.' };
  if (rows.length > MAX_HOMES) return { error: `At most ${MAX_HOMES} homes.` };

  const homes = [];
  const seen = new Map();
  for (const [i, r] of rows.entries()) {
    const row = i + 1;
    const number = r.place ? parsePlace(r.place) : null;
    const names = nameKeys(r.name);
    if (!number && !names.length) {
      return { error: `Home ${row}: give a flat or house number, or a name of 3+ letters.`, row };
    }
    const perUnit = r.unit === 'packet' ? 0.5 : 1;
    if (!isQuarter(r.usual * perUnit) || r.usual < 0 || r.usual * perUnit > 20) {
      return { error: `Home ${row}: the usual amount must be 0–20 liters, in quarter liters (or whole packets).`, row };
    }
    if (!Number.isFinite(r.price) || r.price < 1 || r.price > 1000) {
      return { error: `Home ${row}: the price must be ₹1–1000.`, row };
    }
    // Optional. Stored as 91XXXXXXXXXX; the error never repeats the number.
    const wa = normalizeIndianMobile(r.whatsapp);
    if (wa.error) {
      return { error: `Home ${row}: the WhatsApp number must be a 10-digit Indian mobile, like 98765 43210 (or leave it empty).`, row };
    }
    r.whatsapp = wa.number ?? '';
    if (number) {
      const key = `${number.wing ?? ''}-${number.num}`;
      if (seen.has(key)) return { error: `Homes ${seen.get(key)} and ${row} have the same number.`, row };
      seen.set(key, row);
    }
    // "Nair / नायर": the first spelling is shown; a Hindi-script one is used for the Hindi voice.
    const spellings = r.name.split('/').map((x) => x.trim()).filter(Boolean);
    const shown = spellings[0] ? capitalize(spellings[0]) : '';
    const devaName = spellings.find((x) => /[\u0900-\u097F]/.test(x));
    const label = placeLabel(r.place, number) ?? shown;
    const name = shown || label;
    homes.push({
      id: `h-${row}`,
      label,
      number: number ?? { wing: null, num: null },
      name,
      names,
      spoken: { roman: label, deva: number ? spokenDeva(label, number) : (devaName ?? label) },
      qualifier: null,
      usual: r.usual * perUnit,
      unit: r.unit,
      packetLiters: r.unit === 'packet' ? 0.5 : undefined,
      price: r.price,
      priceUnit: r.unit,
      whatsapp: wa.number,
      route: row,
    });
  }

  // Two homes with the same name ("Gupta ji" twice) get a qualifier, so the app can ask
  // "Kaunse Gupta ji: B-wing ya 7 number?" and understand "B-wing wale".
  const byName = new Map();
  for (const h of homes) {
    const key = h.names.map(foldName).sort().join(' ');
    if (key) byName.set(key, [...(byName.get(key) ?? []), h]);
  }
  for (const group of byName.values()) {
    if (group.length < 2) continue;
    for (const h of group) {
      const { wing, num } = h.number;
      if (wing && group.filter((g) => g.number.wing === wing).length === 1) {
        h.qualifier = { wing, roman: `${wing.toUpperCase()}-wing`, deva: `${WING_DEVA[wing]}-विंग` };
      } else if (num) h.qualifier = { num, roman: `${num} number`, deva: `${num} नंबर` };
    }
  }
  return { homes, rows };
}

/** The rows for the form, from any home list (the demo homes or the owner's). */
export function homesToRows(homes) {
  return homes.map((h) => ({
    place: h.label,
    name: h.name,
    usual: h.unit === 'packet' ? h.usual / (h.packetLiters ?? 0.5) : h.usual,
    unit: h.unit,
    price: h.price,
    whatsapp: formatIndianMobile(h.whatsapp),
  }));
}
