// Family messages, sent by the milkman himself with one tap (WhatsApp click-to-chat, https://wa.me/).
// Nothing is sent automatically: he checks the day's changes at home, fixes anything misheard by voice,
// then taps "Send on WhatsApp" for each home. No WhatsApp Business API, no per-message cost.
//
// The "To send" list is worked out from the ledger every time: one message per home that changed since
// its last send (plus a correction for an entry that was sent and then undone), and one per prepared bill.
// Marking a message sent stamps the entries it covered, so the next message only has what is new.
import { quantityFor } from './ledger.js';
import { homeBill, billMessage, unitText } from './bill.js';
import { monthStart, shortDate } from './dates.js';

const FOOTER = 'Galat ho to reply kijiye. — Doodh Hisaab';

// ---------- numbers ----------

/**
 * An Indian mobile as typed ("98765 43210", "+91-98765-43210", "098765 43210", "0091 98765 43210")
 * → {number: "919876543210"}. Empty → {number: null}. Anything else → {error: true}.
 * The error never repeats the number, so it can't end up in a log.
 */
export function normalizeIndianMobile(input) {
  const raw = String(input ?? '').trim();
  if (!raw) return { number: null };
  if (!/^\+?[\d\s\-().]+$/.test(raw)) return { error: true };
  let d = raw.replace(/\D/g, '');
  if (d.startsWith('0091')) d = d.slice(4);
  else if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  else if (raw.startsWith('+')) return { error: true }; // another country code
  if (!/^[6-9]\d{9}$/.test(d)) return { error: true };
  return { number: `91${d}` };
}

/** "919876543210" → "+91 98765 43210" (for the form and the list). */
export function formatIndianMobile(number) {
  if (!/^91\d{10}$/.test(number ?? '')) return '';
  return `+91 ${number.slice(2, 7)} ${number.slice(7)}`;
}

/** The click-to-chat link. With no number, WhatsApp opens its contact picker. */
export function waLink(number, text) {
  const to = /^91\d{10}$/.test(number ?? '') ? number : '';
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
}

// ---------- message text ----------

const d = (iso) => shortDate(iso).roman;
const qtyOf = (home, liters) => unitText(home, liters).replace(' L', ' liter');

/** One change in the family's words: "28 Nov: 2 liter.", "29 Nov se 1 Dec tak doodh band." */
export function changeBody(home, event, state) {
  if (event.mode === 'skip') {
    return event.to === null ? `${d(event.from)} se doodh band.`
      : event.to === event.from ? `${d(event.from)}: doodh band.` : `${d(event.from)} se ${d(event.to)} tak doodh band.`;
  }
  if (event.mode === 'resume') return `${d(event.from)} se doodh phir se chalu: roz ${qtyOf(home, quantityFor(state, home.id, event.from))}.`;
  if (event.mode === 'add') {
    const liters = quantityFor(state, home.id, event.from);
    if (event.liters > 0) return `${d(event.from)}: ${qtyOf(home, event.liters)} extra (kul ${qtyOf(home, liters)}).`;
    return liters <= 0 ? `${d(event.from)}: doodh band.` : `${d(event.from)}: ${qtyOf(home, liters)}.`;
  }
  return event.to === null ? `${d(event.from)} se roz ${qtyOf(home, event.liters)}.` : `${d(event.from)}: ${qtyOf(home, event.liters)}.`;
}

const ownEvents = (state, homeId) => state.events.filter((e) => e.homeId === homeId && e.source !== 'seed');

/** An entry is left out when a later unsent "set" or "band" covers exactly the same days. */
function superseded(e, unsent) {
  return unsent.some((f) => f.seq > e.seq && f.from === e.from && f.to === e.to && (f.mode === 'set' || f.mode === 'skip'));
}

/** The home's change message, or null if nothing changed since its last send. */
function changeRow(state, home) {
  const mine = ownEvents(state, home.id);
  const unsent = mine.filter((e) => !e.undoneAt && !e.sentIn).sort((a, b) => a.seq - b.seq);
  const corrections = mine.filter((e) => e.undoneAt && e.sentIn && !e.correctionSentIn).sort((a, b) => a.seq - b.seq);
  if (!unsent.length && !corrections.length) return null;
  const lines = [];
  for (const ev of corrections) {
    // The fresh entry for that day (if he said one) follows, so only say the old one was wrong.
    const fixed = unsent.some((e) => e.from === ev.from);
    const now = quantityFor(state, home.id, ev.from);
    lines.push(`sudhaar: ${d(ev.from)} wala pichhla sandesh galat tha.${fixed ? '' : ` Sahi: ${now > 0 ? qtyOf(home, now) : 'doodh band'}.`}`);
  }
  const kept = unsent.filter((e) => !superseded(e, unsent));
  for (const ev of kept) {
    const line = changeBody(home, ev, state);
    if (!lines.includes(line)) lines.push(line);
  }
  return {
    key: `change.${home.id}`,
    kind: corrections.length && !kept.length ? 'correction' : 'change',
    homeId: home.id,
    text: `Namaste ${home.name}. ${home.label}, ${lines.join(' ')} ${FOOTER}`,
    eventIds: unsent.map((e) => e.id),
    correctionIds: corrections.map((e) => e.id),
  };
}

function billRow(state, home, prepared) {
  const bill = homeBill(state, home, monthStart(prepared.upTo), prepared.upTo);
  return {
    key: `bill.${home.id}`,
    kind: 'bill',
    homeId: home.id,
    text: billMessage(home, bill),
    amount: bill.amount,
    upTo: prepared.upTo,
  };
}

/** Short and stable: tells the server the milkman tapped the same text it would send now. */
export function textSig(text) {
  let h = 0x811c9dc5;
  for (const ch of text) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

/** The "To send" list, in route order: change messages first, then bills. */
export function toSendRows(state) {
  const rows = [];
  for (const home of state.homes) {
    const row = changeRow(state, home);
    if (row) rows.push(row);
  }
  for (const home of state.homes) {
    const prepared = (state.bills ?? []).find((b) => b.homeId === home.id && !b.sentIn);
    if (prepared) rows.push(billRow(state, home, prepared));
  }
  return rows.map((r) => {
    const home = state.homes.find((h) => h.id === r.homeId);
    return { ...r, sig: textSig(r.text), to: formatIndianMobile(home.whatsapp) || null, link: waLink(home.whatsapp, r.text) };
  });
}

// ---------- sending ----------

/** "haan" to "Mahine ka bill banao": one bill per home goes on the list (not sent). Returns how many. */
export function prepareBills(state, today) {
  state.bills ??= [];
  let count = 0;
  for (const home of state.homes) {
    if (state.bills.some((b) => b.homeId === home.id && b.upTo === today && b.sentIn)) continue; // already sent
    state.bills = state.bills.filter((b) => !(b.homeId === home.id && !b.sentIn));
    state.bills.push({ homeId: home.id, upTo: today, sentIn: null });
    count += 1;
  }
  return count;
}

/**
 * He tapped "Send on WhatsApp". `sig` must match the text now on the list; if the message changed in
 * between (another phone added an entry), nothing is marked and the fresh list is shown.
 */
export function markSent(state, key, sig, now) {
  const row = toSendRows(state).find((r) => r.key === key);
  if (!row) return { error: 'not_found' };
  if (row.sig !== sig) return { error: 'changed' };
  state.seq += 1;
  const id = `s-${state.seq}`;
  const record = { id, key, kind: row.kind, homeId: row.homeId, text: row.text, sentAt: now,
    eventIds: row.eventIds ?? [], correctionIds: row.correctionIds ?? [], billUpTo: row.upTo ?? null };
  for (const e of state.events) {
    if (record.eventIds.includes(e.id)) e.sentIn = id;
    if (record.correctionIds.includes(e.id)) e.correctionSentIn = id;
  }
  if (row.kind === 'bill') {
    const b = state.bills.find((x) => x.homeId === row.homeId && !x.sentIn);
    if (b) b.sentIn = id;
  }
  state.sent ??= [];
  state.sent.push(record);
  if (state.sent.length > 300) state.sent.splice(0, state.sent.length - 300);
  return { record };
}

/** "Mark not sent" for a slip: the message goes back on the list (rebuilt with anything newer). */
export function markNotSent(state, id) {
  const i = (state.sent ?? []).findIndex((s) => s.id === id);
  if (i < 0) return { error: 'not_found' };
  for (const e of state.events) {
    if (e.sentIn === id) e.sentIn = null;
    if (e.correctionSentIn === id) e.correctionSentIn = null;
  }
  for (const b of state.bills ?? []) if (b.sentIn === id) b.sentIn = null;
  // A newer bill may already be waiting for that home: keep only the newest unsent one.
  const seen = new Set();
  state.bills = (state.bills ?? []).reverse()
    .filter((b) => b.sentIn || (seen.has(b.homeId) ? false : seen.add(b.homeId)))
    .reverse();
  const [record] = state.sent.splice(i, 1);
  return { record };
}
