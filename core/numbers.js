// Quantities said back the way a milkman says them: 1.5 → "dedh", 1.75 → "paune do", 9.5 → "saadhe nau".
import { SPOKEN_NUMBERS } from './lexicon.js';

const { roman: R, deva: D } = SPOKEN_NUMBERS;

function whole(n) {
  if (n >= 1 && n < R.length) return { roman: R[n], deva: D[n] };
  return { roman: String(n), deva: String(n) };
}

/** Hindi words for a quantity in quarters. Anything that isn't a quarter falls back to digits. */
export function quantityWords(value) {
  const quarters = Math.round(value * 4);
  if (Math.abs(value * 4 - quarters) > 1e-9 || quarters <= 0) {
    const s = String(Number(value.toFixed(2)));
    return { roman: s, deva: s };
  }
  const n = Math.floor(quarters / 4);
  const rest = quarters % 4;
  if (rest === 0) return whole(n);
  if (rest === 1) {
    if (n === 0) return { roman: 'paav', deva: 'पाव' };
    if (n === 1) return { roman: 'sava', deva: 'सवा' };
    const w = whole(n);
    return { roman: `sava ${w.roman}`, deva: `सवा ${w.deva}` };
  }
  if (rest === 2) {
    if (n === 0) return { roman: 'aadha', deva: 'आधा' };
    if (n === 1) return { roman: 'dedh', deva: 'डेढ़' };
    if (n === 2) return { roman: 'dhai', deva: 'ढाई' };
    const w = whole(n);
    return { roman: `saadhe ${w.roman}`, deva: `साढ़े ${w.deva}` };
  }
  // rest === 3: "paune" + the next whole number
  if (n === 0) return { roman: 'paun', deva: 'पौन' };
  const w = whole(n + 1);
  return { roman: `paune ${w.roman}`, deva: `पौने ${w.deva}` };
}

/** Count words for "teen ghar", "das ghar". */
export function countWords(n) {
  return whole(n);
}

const INR = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

/** 20962 → "20,962" (Indian grouping: 1,23,456). */
export function rupees(n) {
  return INR.format(Math.round(n));
}

/** Liters shown on screen: 1.5 → "1.5", 2 → "2". */
export function litersText(n) {
  return String(Number(n.toFixed(2)));
}

export function capitalize(s) {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}
