// Multi-step conversations from PLAN.md §5.12: questions, answers, undo, the "To send" list, the bill.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleUtterance } from '../core/dialog.js';
import { toSendRows, markSent } from '../core/whatsapp.js';
import { loadJsonl, freshState, ctxAt, NOW } from './helpers.js';

for (const fx of loadJsonl('dialogs.jsonl')) {
  test(`${fx.id}${fx.review ? ` [${fx.review}]` : ''}`, () => {
    const state = freshState();
    let now = NOW;
    for (const [i, step] of fx.steps.entries()) {
      const where = `${fx.id} step ${i + 1}`;
      if (step.wait) {
        now += step.wait * 1000;
        continue;
      }
      const checkToSend = () => {
        for (const [homeId, want] of Object.entries(step.toSend ?? {})) {
          const row = toSendRows(state).find((r) => r.key === `change.${homeId}`);
          assert.equal(row?.text ?? null, want, `${where}: message for ${homeId}`);
        }
        if (step.toSendBills !== undefined) {
          assert.equal(toSendRows(state).filter((r) => r.kind === 'bill').length, step.toSendBills, `${where}: bills to send`);
        }
      };
      if (step.event === 'mark_sent') {
        const row = toSendRows(state).find((r) => r.key === step.key);
        assert.ok(markSent(state, row.key, row.sig, now).record, `${where}: marked sent`);
        checkToSend();
        continue;
      }
      const result = handleUtterance(state, { text: step.say, source: 'text' }, ctxAt(now));
      if (step.reply) assert.equal(result.reply.roman, step.reply, `${where}: reply`);
      if (step.saved) {
        assert.ok(result.saved, `${where}: something was saved`);
        for (const [k, v] of Object.entries(step.saved)) {
          const key = k === 'home' ? 'homeId' : k;
          assert.deepEqual(result.saved[key], v, `${where}: saved.${k}`);
        }
      }
      if (step.undone) assert.ok(result.undone, `${where}: entry undone`);
      if (step.pending !== undefined) assert.equal(state.dialog.parked.length, step.pending, `${where}: pending list`);
      checkToSend();
    }
  });
}

test('galat while a question is open cancels the draft', () => {
  const state = freshState();
  handleUtterance(state, { text: 'Gupta ji aaj band' }, ctxAt());
  const r = handleUtterance(state, { text: 'galat' }, ctxAt());
  assert.equal(r.reply.roman, 'Theek hai, chhod diya.');
  assert.equal(state.dialog.pending, null);
});

test('nothing to undo', () => {
  const r = handleUtterance(freshState(), { text: 'galat' }, ctxAt());
  assert.equal(r.reply.roman, 'Hatane ke liye koi entry nahi.');
});

test('a second "galat" says the last entry is already gone', () => {
  const state = freshState();
  handleUtterance(state, { text: 'Flat 12 aaj do liter' }, ctxAt());
  assert.equal(handleUtterance(state, { text: 'galat' }, ctxAt()).reply.roman, 'Pichhli entry hata di.');
  assert.equal(handleUtterance(state, { text: 'galat' }, ctxAt()).reply.roman, 'Aakhri entry hat chuki. Ab sahi entry boliye.');
});

test('an LLM rewrite is never saved without "Sahi hai?"', () => {
  const state = freshState();
  const r = handleUtterance(state, { text: 'Flat 12 aaj do liter', via: 'llm' }, ctxAt());
  assert.equal(r.reply.roman, 'Flat 12, aaj do liter? Sahi hai?');
  assert.equal(r.saved, undefined);
  const yes = handleUtterance(state, { text: 'haan' }, ctxAt());
  assert.equal(yes.reply.roman, 'Flat 12, aaj do liter. Likh liya.');
  assert.equal(yes.saved.source, 'text');
});

test('nothing is sent by itself: a change waits on the To send list, however long', () => {
  const state = freshState();
  handleUtterance(state, { text: 'Flat 12, aaj do liter' }, ctxAt(NOW));
  handleUtterance(state, { text: 'aaj kaun band hai' }, ctxAt(NOW + 3600 * 1000));
  const [row] = toSendRows(state);
  assert.equal(row.key, 'change.flat-12');
  assert.match(row.text, /^Namaste Sharma ji\. Flat 12, 28 Nov: 2 liter\./);
  assert.equal(state.sent.length, 0);
  // "galat" an hour later still just drops it: it was never sent.
  assert.equal(handleUtterance(state, { text: 'galat' }, ctxAt(NOW + 3600 * 1000)).reply.roman, 'Pichhli entry hata di.');
  assert.equal(toSendRows(state).length, 0);
});

test('a one-home bill question shows that bill and changes nothing', () => {
  const state = freshState();
  const before = JSON.stringify({ events: state.events, pending: state.dialog.pending, toSend: state.toSend });
  const r = handleUtterance(state, { text: 'Sharma ji ka bill kitna bana' }, ctxAt());
  assert.match(r.reply.roman, /^Flat 12: is mahine ab tak .+ liter, [\d,]+ rupaye\.$/);
  assert.equal(state.dialog.pending, null);
  assert.equal(JSON.stringify({ events: state.events, pending: state.dialog.pending, toSend: state.toSend }), before);
});
