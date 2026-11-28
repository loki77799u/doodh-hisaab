// Ledger replay and the month bill (PLAN.md B01–B06), plus the ≤ 8-word read-back rule (R01).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { monthBills, billMessage } from '../core/bill.js';
import { toSendRows } from '../core/whatsapp.js';
import { morningList, quantityFor } from '../core/ledger.js';
import { handleUtterance } from '../core/dialog.js';
import { loadJsonl, freshState, ctxAt, TODAY } from './helpers.js';

const billOf = (state, id) => monthBills(state, TODAY).bills.find((b) => b.homeId === id);
const say = (state, text) => handleUtterance(state, { text }, ctxAt());

test('B01 seed bill 1–28 Nov', () => {
  const state = freshState();
  const { total, from, to } = monthBills(state, TODAY);
  assert.equal(from, '2026-11-01');
  assert.equal(to, TODAY);
  assert.equal(total, 20962);
  assert.equal(billOf(state, 'flat-12').amount, 1740);
  assert.equal(billOf(state, 'flat-12').totalLiters, 29);
  assert.equal(billOf(state, 'flat-4').amount, 4935);
  assert.equal(billOf(state, 'flat-4').totalLiters, 70.5);
  assert.equal(billOf(state, 'flat-5').amount, 1792);
});

test('B02 "Flat 12, aaj do liter" → 30 L, ₹1,800', () => {
  const state = freshState();
  say(state, 'Flat 12, aaj do liter');
  assert.equal(billOf(state, 'flat-12').totalLiters, 30);
  assert.equal(billOf(state, 'flat-12').amount, 1800);
});

test('B03 "Flat 9, phir se chalu" → 22 L, ₹1,320', () => {
  const state = freshState();
  say(state, 'Flat 9, phir se chalu');
  assert.equal(billOf(state, 'flat-9').totalLiters, 22);
  assert.equal(billOf(state, 'flat-9').amount, 1320);
});

test('B04 "Flat 5, ek packet extra" → ₹1,824', () => {
  const state = freshState();
  say(state, 'Flat 5, ek packet extra');
  assert.equal(billOf(state, 'flat-5').amount, 1824);
});

test('B05 undo puts Flat 12 back to ₹1,740', () => {
  const state = freshState();
  say(state, 'Flat 12, aaj do liter');
  say(state, 'galat');
  assert.equal(billOf(state, 'flat-12').amount, 1740);
});

test('B06 morning list: three homes off, 9.5 L', () => {
  const list = morningList(freshState(), TODAY);
  assert.deepEqual(list.off.map((h) => h.id), ['b-102', 'b-204', 'flat-9']);
  assert.equal(list.total, 9.5);
});

test('later entries win and extras stack', () => {
  const state = freshState();
  say(state, 'Flat 12, aaj do liter');
  say(state, 'Flat 12 aaj ek liter aur');
  assert.equal(quantityFor(state, 'flat-12', TODAY), 3);
  say(state, 'Flat 12 aaj band');
  assert.equal(quantityFor(state, 'flat-12', TODAY), 0);
});

test('open-ended set changes the usual, and resume returns to it', () => {
  const state = freshState();
  say(state, 'Singh ji, kal se roz paune do liter');
  assert.equal(quantityFor(state, 'flat-4', '2026-12-05'), 1.75);
  say(state, 'Flat 4 parson se band');
  assert.equal(quantityFor(state, 'flat-4', '2026-12-05'), 0);
  say(state, 'Flat 4 phir se chalu');
  assert.equal(quantityFor(state, 'flat-4', '2026-12-05'), 1.75);
});

test('bill message compresses identical days', () => {
  const state = freshState();
  const home = state.homes.find((h) => h.id === 'flat-12');
  const text = billMessage(home, billOf(state, 'flat-12'));
  assert.match(text, /1–14 Nov: 1 L roz/);
  assert.match(text, /15 Nov: 2 L \(extra\)/);
  assert.match(text, /Kul 29 L × ₹60\/L = ₹1,740/);
});

test('R01 every saved-entry read-back is 8 words or fewer', () => {
  const exempt = /^(Aaj |Das ghar|Samjha|Awaaz|Kaunsa|Flat 12: kya|Itna|Yeh)/;
  const all = [...loadJsonl('phrases.jsonl'), ...loadJsonl('dialogs.jsonl').flatMap((d) => d.steps)];
  for (const r of all.map((f) => f.reply).filter(Boolean)) {
    if (exempt.test(r)) continue;
    assert.ok(r.split(/\s+/).length <= 8, `"${r}" is ${r.split(/\s+/).length} words`);
  }
});

test('spoken quantities use Hindi words up to 30, digits above', async () => {
  const { quantityWords } = await import('../core/numbers.js');
  assert.equal(quantityWords(11.5).roman, 'saadhe gyarah');
  assert.equal(quantityWords(11.5).deva, 'साढ़े ग्यारह');
  assert.equal(quantityWords(20).roman, 'bees');
  assert.equal(quantityWords(29.75).roman, 'paune tees');
  assert.equal(quantityWords(52.5).roman, 'saadhe 52');
  assert.equal(quantityWords(1.75).roman, 'paune do');
});

test('R-09 "kam" down to nothing: no milk that day, and the family is told "band"', () => {
  const state = freshState();
  say(state, 'Verma ji aaj do liter kam');
  assert.equal(quantityFor(state, 'flat-3', TODAY), 0);
  assert.match(toSendRows(state).find((r) => r.homeId === 'flat-3').text, /28 Nov: doodh band\./);
});
