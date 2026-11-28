// The shared live link (PER_VISITOR=1): every visitor has their own ledger, room links share one,
// health checks don't create ledgers, and a daily cap guards paid voice calls.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/index.js';
import { loadConfig } from '../server/config.js';
import { roomId } from '../server/sessions.js';

let server;
let base;

before(async () => {
  const config = loadConfig({ DEMO_DATE: '2026-11-28', PER_VISITOR: '1', DAILY_SPEND_LIMIT: '0', SARVAM_API_KEY: 'dummy' });
  const { app } = createApp(config, { persist: false });
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

/** A tiny browser: keeps its cookie between calls. */
function visitor() {
  let cookie = '';
  const call = async (path, body, headers = {}) => {
    const r = await fetch(`${base}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}), ...headers },
      body: body === undefined ? undefined : typeof body === 'string' || body instanceof Uint8Array ? body : JSON.stringify(body),
    });
    const set = r.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: r.status, body: await r.json(), setCookie: set };
  };
  return { call, get cookie() { return cookie; } };
}

const flat12 = (state) => state.sheet.find((r) => r.homeId === 'flat-12').liters;

test('each visitor gets their own ledger; one visitor\'s entries and reset never touch another\'s', async () => {
  const a = visitor();
  const b = visitor();
  const first = await a.call('/api/state');
  assert.match(first.setCookie, /^dh_s=[A-Za-z0-9_-]{22}; Path=\/; HttpOnly; SameSite=Lax/);
  await b.call('/api/state');
  assert.notEqual(a.cookie, b.cookie);

  let r = await a.call('/api/utterance', { text: 'Flat 12, aaj do liter', source: 'chip' });
  assert.equal(flat12(r.body.state), 2);
  r = await b.call('/api/state');
  assert.equal(flat12(r.body), 1, 'visitor B still sees the seed');

  await b.call('/api/demo/reset', {});
  r = await a.call('/api/state');
  assert.equal(flat12(r.body), 2, 'B\'s reset did not clear A\'s entry');

  r = await a.call('/api/status');
  assert.deepEqual(r.body.ledger, { mode: 'own', room: null });
});

test('a room link puts two phones on one ledger', async () => {
  const owner = visitor();
  const milkman = visitor();
  let r = await owner.call('/api/room', { room: 'Field-Test' });
  assert.deepEqual(r.body.ledger, { mode: 'room', room: 'field-test' });
  await milkman.call('/api/room', { room: 'field-test' });
  await milkman.call('/api/utterance', { text: 'Flat 12, aaj do liter', source: 'voice' });
  r = await owner.call('/api/state');
  assert.equal(flat12(r.body), 2, 'the owner sees the milkman\'s entry');
  r = await owner.call('/api/log');
  assert.equal(r.body.at(-1).text, 'Flat 12, aaj do liter');

  r = await owner.call('/api/room', { room: '../etc' });
  assert.equal(r.status, 400);
  r = await owner.call('/api/room', { room: '' });
  assert.deepEqual(r.body.ledger, { mode: 'own', room: null });
  assert.equal(flat12(r.body.state), 1, 'leaving the room gives a fresh ledger of its own');
});

test('a forged or odd cookie gets a fresh ledger instead', async () => {
  const r = await fetch(`${base}/api/state`, { headers: { Cookie: 'dh_s=r.; other=1' } });
  assert.match(r.headers.get('set-cookie'), /^dh_s=[A-Za-z0-9_-]{22};/);
});

test('health checks never create a ledger', async () => {
  const r = await fetch(`${base}/api/health`);
  assert.equal(r.headers.get('set-cookie'), null);
});

test('the daily cap stops paid speech-to-text and points the browser to its own', async () => {
  const v = visitor();
  const r = await v.call('/api/stt', new Uint8Array(2000), { 'Content-Type': 'audio/wav' });
  assert.equal(r.status, 503);
  assert.equal(r.body.error, 'daily_limit');
});

test('room names are short, lowercase and safe', () => {
  assert.equal(roomId('Milkman-1'), 'r.milkman-1');
  assert.equal(roomId('ab'), null);
  assert.equal(roomId('a b c'), null);
  assert.equal(roomId('x'.repeat(33)), null);
});

test('old visitor ledgers are dropped once the cap is reached (least recently used first)', async () => {
  const { createSessions } = await import('../server/sessions.js');
  const s = createSessions(loadConfig({ DEMO_DATE: '2026-11-28' }), { max: 2 });
  const hit = (cookie) => {
    const req = { headers: { cookie }, secure: false };
    s.middleware(req, { setHeader() {} }, () => {});
    return req.store;
  };
  const a = hit('dh_s=AAAAAAAAAAAAAAAAAAAAAA');
  hit('dh_s=BBBBBBBBBBBBBBBBBBBBBB');
  assert.equal(hit('dh_s=AAAAAAAAAAAAAAAAAAAAAA'), a, 'A is reused');
  hit('dh_s=CCCCCCCCCCCCCCCCCCCCCC');
  assert.equal(s.size, 2);
  assert.equal(hit('dh_s=AAAAAAAAAAAAAAAAAAAAAA'), a, 'B was the least recently used, so B went, not A');
});

test('his own homes in a room: saved, shared, kept by Reset, and back to the demo on request', async () => {
  const owner = visitor();
  const milkman = visitor();
  await owner.call('/api/room', { room: 'field-1' });
  await milkman.call('/api/room', { room: 'field-1' });
  let r = await owner.call('/api/homes', { homes: [{ place: 'Flat 101', name: 'Agarwal', usual: 1 }, { place: '', name: 'Doctor sahab', usual: 2 }, { place: 'Flat 1', usual: 1.3 }] });
  assert.equal(r.status, 400);
  assert.equal(r.body.row, 3);
  r = await owner.call('/api/homes', { homes: [{ place: 'Flat 101', name: 'Agarwal', usual: 1 }, { place: '', name: 'Doctor sahab', usual: 2 }] });
  assert.equal(r.body.state.custom, true);
  assert.deepEqual(r.body.state.homes.map((h) => h.label), ['Flat 101', 'Doctor sahab']);

  r = await milkman.call('/api/utterance', { text: 'अग्रवाल जी आज दो लीटर', source: 'voice' });
  assert.equal(r.body.reply.roman, 'Flat 101, aaj do liter. Likh liya.');
  r = await owner.call('/api/demo/reset', {});
  assert.equal(r.body.state.custom, true, 'Reset keeps his homes');
  assert.equal(r.body.state.sheet[0].liters, 1, 'and clears the entries');
  r = await owner.call('/api/homes');
  assert.equal(r.body.rows[1].name, 'Doctor sahab');

  r = await owner.call('/api/homes', { homes: null });
  assert.equal(r.body.state.custom, false);
  assert.equal(r.body.state.homes.length, 10);
});
