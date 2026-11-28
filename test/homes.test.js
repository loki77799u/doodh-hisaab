// The milkman's own homes: typed rows → homes the parser understands, in Roman and Devanagari.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildHomes, parsePlace, nameKeys, homesToRows } from '../core/homes.js';
import { buildLedger, HOMES } from '../core/seed.js';
import { handleUtterance } from '../core/dialog.js';
import { quantityFor } from '../core/ledger.js';
import { foldName, devanagariToRoman } from '../core/normalize.js';
import { ctxAt, TODAY } from './helpers.js';

const ROWS = [
  { place: 'Flat 101', name: 'Ramesh Agarwal', usual: 1, unit: 'liter', price: 64 },
  { place: 'A-12', name: 'Gupta ji', usual: 2, unit: 'liter', price: 64 },
  { place: '14', name: 'Gupta ji', usual: 1.5, unit: 'liter', price: 64 },
  { place: 'B-7', name: 'Nair / नायर', usual: 2, unit: 'packet', price: 34 },
  { place: '', name: 'Doctor Mehta sahab', usual: 0.5, unit: 'liter', price: 64 },
];

function ledger() {
  const { homes, error } = buildHomes(ROWS);
  assert.equal(error, undefined);
  return buildLedger(homes);
}
const say = (state, text) => handleUtterance(state, { text }, ctxAt());

test('places: wing and number are read from what the owner types', () => {
  assert.deepEqual(parsePlace('B-204'), { wing: 'b', num: '204' });
  assert.deepEqual(parsePlace('Flat 012'), { wing: null, num: '12' });
  assert.deepEqual(parsePlace('फ्लैट 12'), { wing: null, num: '12' });
  assert.equal(parsePlace('Doctor sahab'), null);
  assert.deepEqual(nameKeys('Ramesh Sharma ji'), ['ramesh', 'sharma']);
});

test('Hindi script names fold to the same key as the English spelling', () => {
  for (const [deva, roman] of [['शर्मा', 'Sharma'], ['मेहता', 'Mehta'], ['गुप्ता', 'Gupta'], ['यादव', 'Yadav'], ['पटेल', 'Patel']]) {
    assert.equal(foldName(deva), foldName(roman), `${deva} = ${roman}`);
  }
  assert.equal(devanagariToRoman('अग्रवाल'), 'agravaal');
});

test('a ledger of the milkman\'s own homes: labels, qualifiers for two Guptas, packets', () => {
  const { homes } = buildHomes(ROWS);
  assert.deepEqual(homes.map((h) => h.label), ['Flat 101', 'A-12', 'No. 14', 'B-7', 'Doctor Mehta sahab']);
  assert.equal(homes[3].name, 'Nair', 'the extra spelling is for matching, not for display');
  const nameOnly = buildHomes([{ name: 'Rao / राव' }]).homes[0];
  assert.deepEqual([nameOnly.label, nameOnly.spoken.deva], ['Rao', 'राव']);
  assert.deepEqual(homes[1].qualifier, { wing: 'a', roman: 'A-wing', deva: 'ए-विंग' });
  assert.deepEqual(homes[2].qualifier, { num: '14', roman: '14 number', deva: '14 नंबर' });
  assert.equal(homes[3].usual, 1, 'two half-liter packets');
  assert.deepEqual(homesToRows(homes).map((r) => r.usual), [1, 2, 1.5, 2, 0.5]);
});

test('his homes work by number, by name and in Hindi script', () => {
  let state = ledger();
  assert.equal(say(state, 'Flat 101 aaj do liter').reply.roman, 'Flat 101, aaj do liter. Likh liya.');
  state = ledger();
  assert.equal(say(state, 'अग्रवाल जी आज दो लीटर').saved?.homeId, 'h-1');
  state = ledger();
  assert.equal(say(state, 'नायर जी कल से तीन दिन बंद').saved?.homeId, 'h-4');
  state = ledger();
  assert.equal(say(state, 'Doctor Mehta aaj band').saved?.homeId, 'h-5');
  state = ledger();
  say(state, 'B 7 ek packet extra');
  assert.equal(quantityFor(state, 'h-4', TODAY), 1.5);
});

test('two homes with one name ask, and "A-wing wale" / "14 number wale" answer', () => {
  let state = ledger();
  assert.equal(say(state, 'Gupta ji aaj band').reply.roman, 'Kaunse Gupta ji: A-wing ya 14 number?');
  assert.equal(say(state, 'A-wing wale').saved.homeId, 'h-2');
  state = ledger();
  say(state, 'Gupta ji aaj band');
  assert.equal(say(state, '14 number wale').saved.homeId, 'h-3');
});

test('bad rows are refused with the row number', () => {
  assert.match(buildHomes([]).error, /at least one/);
  assert.equal(buildHomes([{ place: 'Flat 1', usual: 1.3 }]).row, 1);
  assert.equal(buildHomes([{ place: 'Flat 1' }, { place: 'flat 1' }]).row, 2);
  assert.equal(buildHomes([{ place: 'Flat 1', price: 0 }]).row, 1);
  assert.equal(buildHomes([{ name: 'ab' }]).row, 1);
  assert.equal(buildHomes(Array.from({ length: 61 }, (_, i) => ({ place: String(i + 1) }))).error, 'At most 60 homes.');
});

test('the demo homes round-trip through the form', () => {
  const { homes, error } = buildHomes(homesToRows(HOMES));
  assert.equal(error, undefined);
  assert.equal(homes.length, 10);
});
