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
  const msg = r.body.state.outbox[0];
  assert.equal(msg.status, 'queued');

  r = await post('/api/utterance', { text: 'Gupta ji, kal se teen din band', source: 'chip' });
  assert.equal(r.body.reply.roman, 'Kaunse Gupta ji: B-wing ya 7 number?');
  assert.equal(r.body.state.pending.question, 'Kaunse Gupta ji: B-wing ya 7 number?');
  assert.equal(r.body.state.pending.answers[0].say, 'B-wing wale');
  r = await post('/api/utterance', { text: r.body.state.pending.answers[0].say, source: 'chip' });
  assert.equal(r.body.reply.roman, 'Gupta ji B-wing, kal se teen din band.');

  r = await post('/api/utterance', { text: 'galat', source: 'chip' });
  assert.equal(r.body.reply.roman, 'Pichhli entry hata di.');

  r = await post(`/api/outbox/${msg.id}/send-now`, {});
  r = await post(`/api/outbox/${msg.id}/reply`, { reply: 'galat' });
  assert.equal(r.body.state.alerts, 1);
  r = await post('/api/alerts/next', {});
  assert.equal(r.body.alert.roman, 'Flat 12 ne aaj ki entry galat batayi.');

  r = await post('/api/utterance', { text: 'Bhaiya kitne ka hai?', source: 'text' });
  assert.equal(r.body.note, 'AI fallback: key not set');

  r = await post('/api/utterance', { text: 'Mahine ka bill banao', source: 'chip' });
  assert.match(r.body.reply.roman, /^Das ghar ke bill taiyaar/);
  assert.equal(r.body.state.pending.question, r.body.reply.roman, 'R-12: the bill question is on screen');
  r = await post('/api/utterance', { text: 'haan', source: 'chip' });
  assert.equal(r.body.reply.roman, 'Das ghar ko bill bhej diya.');
  assert.equal(r.body.state.outbox.filter((m) => m.kind === 'bill').length, 10);
});

test('reset and demo date', async () => {
  let r = await post('/api/demo/date', { date: '2026-11-30' });
  assert.equal(r.body.state.today, '2026-11-30');
  r = await post('/api/demo/date', { date: 'not-a-date' });
  assert.equal(r.status, 400);
  r = await post('/api/demo/reset', {});
  assert.equal(r.body.state.today, '2026-11-28');
  assert.equal(r.body.state.outbox.length, 0);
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
