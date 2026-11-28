// Family messages the milkman sends himself (wa.me links): number checks, message text, the To send list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeIndianMobile, formatIndianMobile, waLink, toSendRows, markSent, markNotSent, textSig } from '../core/whatsapp.js';
import { handleUtterance } from '../core/dialog.js';
import { buildHomes } from '../core/homes.js';
import { freshState, ctxAt, NOW } from './helpers.js';

const say = (state, text) => handleUtterance(state, { text }, ctxAt());
const rowFor = (state, key) => toSendRows(state).find((r) => r.key === key);
const send = (state, key) => {
  const row = rowFor(state, key);
  return markSent(state, row.key, row.sig, NOW).record;
};

test('Indian mobile numbers are accepted as typed and stored as 91XXXXXXXXXX', () => {
  for (const typed of ['98765 43210', '9876543210', '+91 98765 43210', '+91-98765-43210', '+919876543210',
    '919876543210', '098765 43210', '0091 98765 43210', '(98765) 43210', ' 98765.43210 ']) {
    assert.deepEqual(normalizeIndianMobile(typed), { number: '919876543210' }, typed);
  }
  assert.deepEqual(normalizeIndianMobile(''), { number: null });
  assert.deepEqual(normalizeIndianMobile('   '), { number: null });
  assert.deepEqual(normalizeIndianMobile(undefined), { number: null });
});

test('anything that is not a 10-digit Indian mobile is refused', () => {
  for (const bad of ['12345', '58765 43210', '98765 4321', '98765 432100', '+1 415 555 0100', '+44 7911 123456',
    '022 2345 6789', '9876543210x', 'sharma', '91 58765 43210', '+92 98765 43210']) {
    assert.deepEqual(normalizeIndianMobile(bad), { error: true }, bad);
  }
});

test('display form and click-to-chat links', () => {
  assert.equal(formatIndianMobile('919876543210'), '+91 98765 43210');
  assert.equal(formatIndianMobile(null), '');
  assert.equal(waLink('919876543210', 'Namaste ji. 1 L & ₹60?'), 'https://wa.me/919876543210?text=Namaste%20ji.%201%20L%20%26%20%E2%82%B960%3F');
  assert.equal(waLink(null, 'a b'), 'https://wa.me/?text=a%20b', 'no number: WhatsApp asks which contact');
  assert.equal(waLink('12345', 'x'), 'https://wa.me/?text=x', 'a bad number is never put in the link');
});

test('the homes editor rejects a bad number with a row error and keeps a good one', () => {
  const ok = buildHomes([{ place: 'Flat 1', name: 'Rao', whatsapp: '098765 43210' }, { place: 'Flat 2', name: 'Das' }]);
  assert.deepEqual(ok.homes.map((h) => h.whatsapp), ['919876543210', null]);
  const bad = buildHomes([{ place: 'Flat 1', name: 'Rao' }, { place: 'Flat 2', name: 'Das', whatsapp: '555 1234' }]);
  assert.equal(bad.row, 2);
  assert.match(bad.error, /^Home 2: the WhatsApp number must be a 10-digit Indian mobile/);
  assert.doesNotMatch(bad.error, /555/);
});

test('nothing on the list until something changes; seed history is never sent', () => {
  assert.deepEqual(toSendRows(freshState()), []);
});

test('one message per home, combining its changes since the last send', () => {
  const state = freshState();
  say(state, 'Flat 12, aaj do liter');
  say(state, 'Gupta ji 7 number aaj band');
  say(state, 'Flat 12, kal se teen din band');
  const rows = toSendRows(state);
  assert.deepEqual(rows.map((r) => r.key), ['change.flat-12', 'change.flat-7'], 'route order');
  assert.equal(rows[0].text, 'Namaste Sharma ji. Flat 12, 28 Nov: 2 liter. 29 Nov se 1 Dec tak doodh band. Galat ho to reply kijiye. — Doodh Hisaab');
  assert.equal(rows[1].text, 'Namaste Gupta ji. Flat 7, 28 Nov: doodh band. Galat ho to reply kijiye. — Doodh Hisaab');
  assert.ok(rows.every((r) => r.text.endsWith('— Doodh Hisaab')));

  send(state, 'change.flat-12');
  say(state, 'Flat 12 phir se chalu');
  assert.equal(rowFor(state, 'change.flat-12').text,
    'Namaste Sharma ji. Flat 12, 28 Nov se doodh phir se chalu: roz 1 liter. Galat ho to reply kijiye. — Doodh Hisaab',
    'only what is new since the last send');
});

test('a packet home is told in packets', () => {
  const state = freshState();
  say(state, 'Flat 5, ek packet extra');
  assert.match(rowFor(state, 'change.flat-5').text, /^Namaste Khan sahab\. Flat 5, 28 Nov: 1 packet extra \(kul 3 packet\)\./);
});

test('galat before sending: the entry drops out of the unsent message', () => {
  const state = freshState();
  say(state, 'Flat 12, aaj do liter');
  say(state, 'Flat 12, kal se teen din band');
  say(state, 'galat');
  assert.equal(rowFor(state, 'change.flat-12').text, 'Namaste Sharma ji. Flat 12, 28 Nov: 2 liter. Galat ho to reply kijiye. — Doodh Hisaab');
  say(state, 'Verma ji aaj band');
  say(state, 'galat');
  assert.equal(rowFor(state, 'change.flat-3'), undefined);
});

test('galat after sending: a correction goes on the list, and is sent like any other', () => {
  const state = freshState();
  say(state, 'Flat 12, aaj do liter');
  send(state, 'change.flat-12');
  assert.equal(say(state, 'galat').reply.roman, 'Pichhli entry hata di. Sudhaar bhejiye.');
  const row = rowFor(state, 'change.flat-12');
  assert.equal(row.kind, 'correction');
  assert.equal(row.text, 'Namaste Sharma ji. Flat 12, sudhaar: 28 Nov wala pichhla sandesh galat tha. Sahi: 1 liter. Galat ho to reply kijiye. — Doodh Hisaab');
  send(state, 'change.flat-12');
  assert.deepEqual(toSendRows(state), []);
});

test('mark not sent: the message comes back, merged with anything newer', () => {
  const state = freshState();
  say(state, 'Flat 12, aaj do liter');
  const rec = send(state, 'change.flat-12');
  say(state, 'Flat 12, kal se teen din band');
  assert.equal(markNotSent(state, rec.id).record.id, rec.id);
  assert.equal(rowFor(state, 'change.flat-12').text,
    'Namaste Sharma ji. Flat 12, 28 Nov: 2 liter. 29 Nov se 1 Dec tak doodh band. Galat ho to reply kijiye. — Doodh Hisaab');
  assert.equal(state.sent.length, 0);
  assert.deepEqual(markNotSent(state, rec.id), { error: 'not_found' });
});

test('a tap on an out-of-date message marks nothing', () => {
  const state = freshState();
  say(state, 'Flat 12, aaj do liter');
  const old = rowFor(state, 'change.flat-12');
  say(state, 'Flat 12, kal se teen din band');
  assert.deepEqual(markSent(state, old.key, old.sig, NOW), { error: 'changed' });
  assert.deepEqual(markSent(state, 'change.flat-21', 'x', NOW), { error: 'not_found' });
  assert.equal(rowFor(state, 'change.flat-12').sig, textSig(rowFor(state, 'change.flat-12').text));
});

test('month bills: prepared on "haan", one per home, never sent by themselves; a fix updates the unsent bill', () => {
  const state = freshState();
  say(state, 'Mahine ka bill banao');
  assert.equal(say(state, 'haan').reply.roman, 'Das bill bhejne ki list mein.');
  const bills = toSendRows(state).filter((r) => r.kind === 'bill');
  assert.equal(bills.length, 10);
  const b = bills.find((r) => r.key === 'bill.flat-12');
  assert.match(b.text, /^Namaste Sharma ji\. Flat 12 ka bill, 1 Nov–28 Nov:/);
  assert.match(b.text, /= ₹1,740\nGalat ho to reply kijiye\. — Doodh Hisaab$/);
  // He fixes an entry after preparing the bills: the unsent bill follows the ledger.
  say(state, 'Flat 12, aaj do liter');
  assert.match(rowFor(state, 'bill.flat-12').text, /= ₹1,800\n/);
  send(state, 'bill.flat-12');
  assert.equal(rowFor(state, 'bill.flat-12'), undefined);
  // Asking again doesn't put an already-sent bill back.
  say(state, 'Mahine ka bill banao');
  assert.equal(say(state, 'haan').reply.roman, 'Nau bill bhejne ki list mein.');
  assert.equal(toSendRows(state).filter((r) => r.kind === 'bill').length, 9);
});

test('"nahi" to the bill question prepares nothing', () => {
  const state = freshState();
  say(state, 'Mahine ka bill banao');
  assert.equal(say(state, 'nahi').reply.roman, 'Theek hai, abhi nahi banaya.');
  assert.deepEqual(toSendRows(state), []);
});
