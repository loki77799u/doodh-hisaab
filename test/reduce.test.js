// "Paav bhar kam kar do": the speech-to-text may write it as "पाव भर" or "0.25 भर"; both reduce the day by a quarter.
// Field test, 28 Nov: said for Reddy ji, who is travelling in the demo data, so there was nothing to reduce.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleUtterance } from '../core/dialog.js';
import { quantityFor } from '../core/ledger.js';
import { toSendRows } from '../core/whatsapp.js';
import { freshState, ctxAt, TODAY } from './helpers.js';

const say = (state, text) => handleUtterance(state, { text, source: 'voice' }, ctxAt());

for (const text of [
  'Sharma जी को आज 0.25 भर कम कर दो।',
  'Sharma ji ka aaj paav bhar kam kar do',
  'शर्मा जी को आज पाव भर कम कर दो',
]) {
  test(`paav bhar kam on a home that is on: ${text}`, () => {
    const state = freshState();
    const result = say(state, text);
    assert.equal(result.reply.roman, 'Flat 12, aaj paun liter. Likh liya.');
    assert.equal(quantityFor(state, 'flat-12', TODAY), 0.75);
  });
}

test('paav bhar kam on a home that is already off: says so, saves nothing, sends nothing', () => {
  const state = freshState();
  assert.equal(quantityFor(state, 'flat-9', TODAY), 0, 'Reddy ji is travelling in the demo data');
  const before = state.events.length;
  const result = say(state, 'Reddy जी को आज 0.25 भर कम कर दो।');
  assert.equal(result.reply.roman, 'Flat 9 pehle se band hai.');
  assert.equal(result.saved, null);
  assert.equal(state.events.length, before);
  assert.equal(state.dialog.lastEventId, null, '"galat" has nothing of this to undo');
  assert.equal(toSendRows(state).some((r) => r.key === 'change.flat-9'), false);
});
