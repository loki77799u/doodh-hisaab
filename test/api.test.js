// The server starts with no .env and no keys, shows the main screen, and never leaks key values.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/index.js';
import { loadConfig, keyState } from '../server/config.js';

let server;
let base;

before(async () => {
  const config = loadConfig({ DEMO_DATE: '2026-11-28' });
  const { app } = createApp(config, { persist: false });
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

const post = (path, body) => fetch(`${base}${path}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
}).then(async (r) => ({ status: r.status, body: await r.json() }));

test('main screen is served', async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Doodh Hisaab/);
});

test('status says "key not set" with no keys, and nothing else about keys', async () => {
  const s = await (await fetch(`${base}/api/status`)).json();
  assert.deepEqual(s.stt, { sarvam: 'key not set', openai: 'key not set' });
  assert.deepEqual(s.llm, { openai: 'key not set' });
  assert.equal(s.today, '2026-11-28');
});

test('placeholders from .env.example count as "key not set"', () => {
  assert.equal(keyState('your-sarvam-key-here'), 'key not set');
  assert.equal(keyState('<openai-key>'), 'key not set');
  assert.equal(keyState(''), 'key not set');
  assert.equal(keyState('a'.repeat(5) + 'b'.repeat(30)), 'ready');
});

test('server speech-to-text answers 503 "key not set" so the browser uses its own', async () => {
  const res = await fetch(`${base}/api/stt`, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: new Uint8Array(2000) });
  assert.equal(res.status, 503);
  const body = await res.json();
  assert.equal(body.error, 'no_server_stt');
  assert.equal(body.sarvam, 'key not set');
});

test('the full core flow works over HTTP with zero keys', async () => {
  let r = await post('/api/utterance', { text: 'Aaj kaun band hai?', source: 'chip' });
  assert.equal(r.body.reply.roman, 'Aaj teen ghar band: Gupta ji B-wing, B-204, Flat 9. Kul saadhe nau liter.');

  r = await post('/api/utterance', { text: 'Flat 12, aaj do liter', source: 'chip' });
  assert.equal(r.body.reply.roman, 'Flat 12, aaj do liter. Likh liya.');
  assert.equal(r.body.state.toSend[0].key, 'change.flat-12', 'waits on the To send list');

  r = await post('/api/utterance', { text: 'Gupta ji, kal se teen din band', source: 'chip' });
  assert.equal(r.body.reply.roman, 'Kaunse Gupta ji: B-wing ya 7 number?');
  assert.equal(r.body.state.pending.question, 'Kaunse Gupta ji: B-wing ya 7 number?');
  assert.equal(r.body.state.pending.answers[0].say, 'B-wing wale');
  r = await post('/api/utterance', { text: r.body.state.pending.answers[0].say, source: 'chip' });
  assert.equal(r.body.reply.roman, 'Gupta ji B-wing, kal se teen din band.');

  r = await post('/api/utterance', { text: 'galat', source: 'chip' });
  assert.equal(r.body.reply.roman, 'Pichhli entry hata di.');

  r = await post('/api/utterance', { text: 'Bhaiya kitne ka hai?', source: 'text' });
  assert.equal(r.body.note, 'AI fallback: key not set');

  r = await post('/api/utterance', { text: 'Mahine ka bill banao', source: 'chip' });
  assert.match(r.body.reply.roman, /^Das ghar ke bill, kul/);
  assert.equal(r.body.state.pending.question, r.body.reply.roman, 'R-12: the bill question is on screen');
  r = await post('/api/utterance', { text: 'haan', source: 'chip' });
  assert.equal(r.body.reply.roman, 'Das bill bhejne ki list mein.');
  assert.equal(r.body.state.toSend.filter((m) => m.kind === 'bill').length, 10);
});

test('reset and demo date', async () => {
  let r = await post('/api/demo/date', { date: '2026-11-30' });
  assert.equal(r.body.state.today, '2026-11-30');
  r = await post('/api/demo/date', { date: 'not-a-date' });
  assert.equal(r.status, 400);
  r = await post('/api/demo/reset', {});
  assert.equal(r.body.state.today, '2026-11-28');
  assert.equal(r.body.state.toSend.length, 0);
  assert.equal(r.body.state.sent.length, 0);
});

test('To send over HTTP: one tap marks it sent, a slip can be undone, galat after sending adds a correction', async () => {
  await post('/api/demo/reset', {});
  let r = await post('/api/utterance', { text: 'Flat 12, aaj do liter', source: 'chip' });
  r = await post('/api/utterance', { text: 'Flat 12, kal se teen din band', source: 'chip' });
  let [row] = r.body.state.toSend;
  assert.equal(r.body.state.toSend.length, 1, 'one message per home');
  assert.equal(row.text, 'Namaste Sharma ji. Flat 12, 28 Nov: 2 liter. 29 Nov se 1 Dec tak doodh band. Galat ho to reply kijiye. — Doodh Hisaab');
  assert.equal(row.to, null, 'demo homes have no number');
  assert.equal(row.link, `https://wa.me/?text=${encodeURIComponent(row.text)}`);
  assert.equal(r.body.state.undoWindowSec, undefined, "no auto-send window any more");

  // A stale tap (the text changed since) marks nothing.
  r = await post('/api/send/mark', { key: row.key, sig: 'old' });
  assert.equal(r.status, 409);
  assert.equal(r.body.state.toSend.length, 1);

  r = await post('/api/send/mark', { key: row.key, sig: row.sig });
  assert.equal(r.status, 200);
  assert.equal(r.body.state.toSend.length, 0);
  assert.equal(r.body.state.sent[0].text, row.text);

  // "Mark not sent" puts it back; then send it again.
  r = await post('/api/send/unmark', { id: r.body.state.sent[0].id });
  assert.equal(r.body.state.toSend[0].text, row.text);
  r = await post('/api/send/mark', { key: row.key, sig: row.sig });
  assert.equal(r.body.state.sent.length, 1);

  // The last entry (the three days off) was already sent: "galat" adds a correction to send.
  r = await post('/api/utterance', { text: 'galat', source: 'chip' });
  assert.equal(r.body.reply.roman, 'Pichhli entry hata di. Sudhaar bhejiye.');
  [row] = r.body.state.toSend;
  assert.equal(row.kind, 'correction');
  assert.equal(row.text, 'Namaste Sharma ji. Flat 12, sudhaar: 29 Nov wala pichhla sandesh galat tha. Sahi: 1 liter. Galat ho to reply kijiye. — Doodh Hisaab');

  r = await post('/api/send/mark', { key: 'change.nobody', sig: 'x' });
  assert.equal(r.status, 404);
  r = await post('/api/send/unmark', { id: 's-0' });
  assert.equal(r.status, 404);
});

test('a home with a WhatsApp number gets a direct link; numbers are stored as 91XXXXXXXXXX', async () => {
  let r = await post('/api/homes', { homes: [
    { place: 'Flat 1', name: 'Rao', usual: 1, unit: 'liter', price: 60, whatsapp: '+91-98765-43210' },
    { place: 'Flat 2', name: 'Das', usual: 1, unit: 'liter', price: 60, whatsapp: '' },
  ] });
  assert.equal(r.status, 200);
  r = await post('/api/utterance', { text: 'Flat 1 aaj do liter', source: 'chip' });
  const [row] = r.body.state.toSend;
  assert.equal(row.to, '+91 98765 43210');
  assert.ok(row.link.startsWith('https://wa.me/919876543210?text=Namaste%20Rao.%20Flat%201%2C%2028%20Nov'));
  const homes = await (await fetch(`${base}/api/homes`)).json();
  assert.deepEqual(homes.rows.map((x) => x.whatsapp), ['+91 98765 43210', '']);

  r = await post('/api/homes', { homes: [{ place: 'Flat 1', name: 'Rao', whatsapp: '12345' }] });
  assert.equal(r.status, 400);
  assert.equal(r.body.row, 1);
  assert.match(r.body.message, /10-digit Indian mobile/);
  assert.doesNotMatch(r.body.message, /12345/, 'the error never repeats the number');
  await post('/api/homes', { homes: null });
});

test('adding only a WhatsApp number to a demo home keeps the month and every entry', async () => {
  await post('/api/homes', { homes: null });
  let r = await post('/api/utterance', { text: 'Flat 12 aaj do liter', source: 'chip' });
  const before = r.body.state;
  const homes = await (await fetch(`${base}/api/homes`)).json();
  homes.rows[0].whatsapp = '98765 43210';
  r = await post('/api/homes', { homes: homes.rows });
  assert.equal(r.status, 200);
  assert.equal(r.body.kept, true);
  assert.equal(r.body.state.billTotal, before.billTotal);
  assert.equal(r.body.state.toSend.length, before.toSend.length);
  assert.ok(r.body.state.toSend[0].link.startsWith('https://wa.me/919876543210?text='));

  homes.rows[0].name = 'Sharma ji / शर्मा';
  homes.rows[0].usual = 2;
  r = await post('/api/homes', { homes: homes.rows });
  assert.equal(r.body.kept, false, 'any other change starts a fresh ledger');
  await post('/api/homes', { homes: null });
});

test('unknown API routes are JSON 404s', async () => {
  const res = await fetch(`${base}/api/nope`);
  assert.equal(res.status, 404);
});

test('R-07 trusts one proxy hop by default, so the rate limit is per user on a host', () => {
  assert.equal(loadConfig({}).trustProxy, 1);
  assert.equal(loadConfig({ TRUST_PROXY: '0' }).trustProxy, 0);
  assert.equal(loadConfig({ TRUST_PROXY: 'yes' }).trustProxy, 1);
  const { app } = createApp(loadConfig({}), { persist: false });
  assert.equal(app.get('trust proxy'), 1);
});

test('keep-awake: off unless asked; uses the public https URL Render provides', () => {
  assert.equal(loadConfig({}).keepAwakeUrl, null);
  assert.equal(loadConfig({ RENDER_EXTERNAL_URL: 'https://x.onrender.com' }).keepAwakeUrl, null);
  assert.equal(loadConfig({ KEEP_AWAKE: '1', RENDER_EXTERNAL_URL: 'https://x.onrender.com/' }).keepAwakeUrl, 'https://x.onrender.com/api/health');
  assert.equal(loadConfig({ KEEP_AWAKE: '1', KEEP_AWAKE_URL: 'http://insecure.example' }).keepAwakeUrl, null);
  assert.equal(loadConfig({ KEEP_AWAKE: '1' }).keepAwakeUrl, null);
});
