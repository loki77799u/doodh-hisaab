// Ten demo homes on one route, in delivery order, plus a month of history.
// Built to exercise the hard cases: Flat 12 vs 21, two Gupta families, B-204, a packet home.
// Names are generic. The demo homes have no WhatsApp numbers: "Send on WhatsApp" then opens WhatsApp's
// contact picker.
import { addDays } from './dates.js';

export const STATE_VERSION = 4; // 4: the auto-send outbox became the "To send" list

const home = (h) => ({ unit: 'liter', priceUnit: 'liter', price: 60, qualifier: null, ...h });

export const HOMES = [
  home({ id: 'flat-12', label: 'Flat 12', number: { wing: null, num: '12' }, name: 'Sharma ji',
    names: ['sharma', 'शर्मा'], spoken: { roman: 'Flat 12', deva: 'फ्लैट 12' }, usual: 1 }),
  home({ id: 'flat-21', label: 'Flat 21', number: { wing: null, num: '21' }, name: 'Mehta ji',
    names: ['mehta', 'मेहता'], spoken: { roman: 'Flat 21', deva: 'फ्लैट 21' }, usual: 1.5 }),
  home({ id: 'b-102', label: 'B-102', number: { wing: 'b', num: '102' }, name: 'Gupta ji',
    names: ['gupta', 'गुप्ता'], spoken: { roman: 'Gupta ji B-wing', deva: 'गुप्ता जी बी-विंग' },
    qualifier: { wing: 'b', roman: 'B-wing', deva: 'बी-विंग' }, usual: 1 }),
  home({ id: 'flat-7', label: 'Flat 7', number: { wing: null, num: '7' }, name: 'Gupta ji',
    names: ['gupta', 'गुप्ता'], spoken: { roman: 'Flat 7', deva: 'फ्लैट 7' },
    qualifier: { num: '7', roman: '7 number', deva: '7 नंबर' }, usual: 2 }),
  home({ id: 'b-204', label: 'B-204', number: { wing: 'b', num: '204' }, name: 'Iyer ji',
    names: ['iyer', 'ayyar', 'अय्यर'], spoken: { roman: 'B-204', deva: 'बी 204' }, usual: 1 }),
  home({ id: 'flat-5', label: 'Flat 5', number: { wing: null, num: '5' }, name: 'Khan sahab',
    names: ['khan', 'खान'], spoken: { roman: 'Flat 5', deva: 'फ्लैट 5' }, usual: 1,
    unit: 'packet', packetLiters: 0.5, price: 32, priceUnit: 'packet' }),
  home({ id: 'flat-3', label: 'Flat 3', number: { wing: null, num: '3' }, name: 'Verma ji',
    names: ['verma', 'varma', 'वर्मा'], spoken: { roman: 'Flat 3', deva: 'फ्लैट 3' }, usual: 1 }),
  home({ id: 'flat-9', label: 'Flat 9', number: { wing: null, num: '9' }, name: 'Reddy ji',
    names: ['reddy', 'redi', 'रेड्डी', 'रेडी'], spoken: { roman: 'Flat 9', deva: 'फ्लैट 9' }, usual: 1 }),
  home({ id: 'flat-4', label: 'Flat 4', number: { wing: null, num: '4' }, name: 'Singh ji',
    names: ['singh', 'सिंह'], spoken: { roman: 'Flat 4', deva: 'फ्लैट 4' }, usual: 2.5, price: 70 }),
  home({ id: 'flat-15', label: 'Flat 15', number: { wing: null, num: '15' }, name: 'Joshi ji',
    names: ['joshi', 'जोशी'], spoken: { roman: 'Flat 15', deva: 'फ्लैट 15' }, usual: 0.5 }),
].map((h, i) => ({ ...h, whatsapp: null, route: i + 1 }));

// History as offsets from the demo date, so the seed looks the same whatever "today" is.
const HISTORY = [
  { homeId: 'flat-15', mode: 'add', liters: 0.25, from: -23, to: -23, note: 'Guests' },
  { homeId: 'flat-7', mode: 'skip', from: -18, to: -16, note: 'Out of town' },
  { homeId: 'flat-12', mode: 'add', liters: 1, from: -13, to: -13, note: 'Guests' },
  { homeId: 'flat-4', mode: 'set', liters: 3, from: -8, to: -8, note: 'Puja at home' },
  { homeId: 'flat-9', mode: 'skip', from: -6, to: null, note: 'Travelling' },
  { homeId: 'b-102', mode: 'skip', from: -1, to: 1, note: 'Wedding in the family' },
  { homeId: 'b-204', mode: 'skip', from: 0, to: 0, note: 'Fast day' },
];

/** A fresh ledger for the milkman's own homes: no history, every home on its usual amount. */
export function buildLedger(homes, now = Date.now()) {
  return {
    version: STATE_VERSION,
    seq: 0,
    homes: structuredClone(homes),
    events: [],
    bills: [],
    sent: [],
    dialog: { pending: null, lastEventId: null, parked: [] },
    log: [],
    createdAt: now,
  };
}

/** A fresh demo state for the given "today" (YYYY-MM-DD). */
export function buildSeed(today, now = Date.now()) {
  const events = HISTORY.map((e, i) => ({
    id: `seed-${i + 1}`,
    seq: i + 1,
    homeId: e.homeId,
    mode: e.mode,
    liters: e.liters ?? null,
    from: addDays(today, e.from),
    to: e.to === null ? null : addDays(today, e.to),
    createdAt: now - (30 - i) * 86400000,
    source: 'seed',
    transcript: e.note,
    undoneAt: null,
    sentIn: null,
    correctionSentIn: null,
  }));
  return {
    version: STATE_VERSION,
    seq: events.length,
    homes: structuredClone(HOMES),
    events,
    bills: [],
    sent: [],
    dialog: { pending: null, lastEventId: null, parked: [] },
    log: [],
  };
}
