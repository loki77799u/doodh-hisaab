// Every phrase in PLAN.md §5.11: the parse, and the reply the milkman hears (against the seed state).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseUtterance } from '../core/parser.js';
import { handleUtterance } from '../core/dialog.js';
import { todayIST, resolveToday } from '../core/dates.js';
import { loadJsonl, freshState, ctxAt, inputOf, matchesExpect, TODAY } from './helpers.js';

const fixtures = loadJsonl('phrases.jsonl');

for (const fx of fixtures.filter((f) => f.id.startsWith('P'))) {
  test(`${fx.id}${fx.review ? ` [${fx.review}]` : ''} ${fx.in ?? fx.alts?.map((a) => a.text).join(' | ')}`, () => {
    const state = freshState();
    const parse = parseUtterance(inputOf(fx), { homes: state.homes, today: TODAY });
    const problems = matchesExpect(parse, fx.expect);
    assert.deepEqual(problems, [], `parse trace: ${parse.trace.join(' ')}`);
    if (fx.reply) {
      const result = handleUtterance(freshState(), inputOf(fx), ctxAt());
      assert.equal(result.reply.roman, fx.reply);
      assert.ok(result.reply.deva.length > 0, 'a Devanagari reply exists for the voice');
    }
  });
}

test('T01 05:00 IST is still 27 Nov in UTC, but the ledger says 28 Nov', () => {
  const fx = fixtures.find((f) => f.id === 'T01');
  const now = new Date(fx.clock);
  assert.equal(now.toISOString().slice(0, 10), '2026-11-27');
  assert.equal(todayIST(now), fx.expect.today);
  assert.equal(resolveToday('real', now), fx.expect.today);
  assert.equal(resolveToday('2026-11-28', now), '2026-11-28');
});
