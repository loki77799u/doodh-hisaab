// Multi-step conversations from PLAN.md §5.12: questions, answers, undo, family "galat", the bill.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleUtterance, familyReply, takeAlert, sendNow } from '../core/dialog.js';
import { loadJsonl, freshState, ctxAt, NOW } from './helpers.js';

for (const fx of loadJsonl('dialogs.jsonl')) {
  test(`${fx.id}${fx.review ? ` [${fx.review}]` : ''}`, () => {
    const state = freshState();
    let now = NOW;
    let lastSaved = null;
    let lastUndone = null;
    for (const [i, step] of fx.steps.entries()) {
      const where = `${fx.id} step ${i + 1}`;
      if (step.wait) {
        now += step.wait * 1000;
        continue;
      }
      if (step.event === 'send_now') {
        const msg = state.outbox.filter((m) => m.kind === 'change').at(-1);
        sendNow(state, msg.id, ctxAt(now));
        continue;
      }
      if (step.event === 'family_reply') {
        const msg = state.outbox.filter((m) => m.kind === 'change' && m.homeId === step.home).at(-1);
        assert.ok(familyReply(state, msg.id, step.reply, ctxAt(now)), `${where}: message found`);
        continue;
      }
      if (step.press) {
        const alert = takeAlert(state);
        assert.equal(alert?.roman, step.alert, `${where}: alert`);
        continue;
      }
      const result = handleUtterance(state, { text: step.say, source: 'text' }, ctxAt(now));
      if (step.reply) assert.equal(result.reply.roman, step.reply, `${where}: reply`);
      if (result.saved) lastSaved = result.saved;
      if (result.undone) lastUndone = result.undone;
      if (step.saved) {
        assert.ok(result.saved, `${where}: something was saved`);
        for (const [k, v] of Object.entries(step.saved)) {
          const key = k === 'home' ? 'homeId' : k;
          assert.deepEqual(result.saved[key], v, `${where}: saved.${k}`);
        }
      }
      if (step.undone) assert.ok(result.undone, `${where}: entry undone`);
      if (step.outbox === 'queued') {
        const msg = state.outbox.find((m) => m.eventId === lastSaved.id);
        assert.equal(msg.status, 'queued', `${where}: message waits for the undo window`);
      }
      if (step.outbox === 'dropped') {
        const msg = state.outbox.find((m) => m.eventId === lastUndone.id && m.kind === 'change');
        assert.equal(msg.status, 'dropped', `${where}: queued message dropped`);
      }
      if (step.outbox === 'correction') {
        assert.equal(state.outbox.at(-1).kind, 'correction', `${where}: correction sent`);
      }
      if (step.pending !== undefined) assert.equal(state.dialog.parked.length, step.pending, `${where}: pending list`);
      if (step.outboxBills !== undefined) {
        assert.equal(state.outbox.filter((m) => m.kind === 'bill').length, step.outboxBills, `${where}: bills`);
      }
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

test('an LLM rewrite is never saved without "Sahi hai?"', () => {
  const state = freshState();
  const r = handleUtterance(state, { text: 'Flat 12 aaj do liter', via: 'llm' }, ctxAt());
  assert.equal(r.reply.roman, 'Flat 12, aaj do liter? Sahi hai?');
  assert.equal(r.saved, undefined);
  const yes = handleUtterance(state, { text: 'haan' }, ctxAt());
  assert.equal(yes.reply.roman, 'Flat 12, aaj do liter. Likh liya.');
  assert.equal(yes.saved.source, 'text');
});

test('the queued family message is sent once the undo window passes', () => {
  const state = freshState();
  handleUtterance(state, { text: 'Flat 12, aaj do liter' }, ctxAt(NOW));
  assert.equal(state.outbox[0].status, 'queued');
  handleUtterance(state, { text: 'aaj kaun band hai' }, ctxAt(NOW + 31000));
  assert.equal(state.outbox[0].status, 'sent');
  assert.match(state.outbox[0].text, /Namaste Sharma ji\. Flat 12, 28 Nov: 2 liter\./);
});
