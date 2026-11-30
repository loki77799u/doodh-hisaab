// The AI fallback on a server with a key: when it runs, what it may return, and that a rejected
// rewrite changes nothing. OpenAI is faked; no network call leaves the test.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/index.js';
import { loadConfig } from '../server/config.js';

const realFetch = globalThis.fetch;
const FAKE_KEY = 'fake'; // not a real key: keyState() only needs a non-placeholder value
let llmReply = 'NONE';
let llmCalls = 0;
let server;
let base;
let cookie = '';

before(async () => {
  globalThis.fetch = async (url, opts) => {
    if (String(url).startsWith('https://api.openai.com/')) {
      llmCalls += 1;
      return new Response(JSON.stringify({ output_text: llmReply }), { status: 200 });
    }
    return realFetch(url, opts);
  };
  const config = loadConfig({ DEMO_DATE: '2026-11-28', OPENAI_API_KEY: FAKE_KEY });
  const { app } = createApp(config, { persist: false });
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  globalThis.fetch = realFetch;
  server.close();
});

beforeEach(() => { llmCalls = 0; });

const say = async (text) => {
  const r = await realFetch(`${base}/api/utterance`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify({ text, source: 'text' }),
  });
  cookie = r.headers.get('set-cookie')?.split(';')[0] || cookie;
  return r.json();
};

test('a parsed command never calls the model', async () => {
  const r = await say('Flat 12 aaj do liter');
  assert.equal(llmCalls, 0);
  assert.equal(r.note, null);
  await say('galat');
});

test('the morning question in other words is answered by the parser, no model call', async () => {
  const r = await say('Aaj kisko kisko doodh nahee dena');
  assert.equal(llmCalls, 0);
  assert.equal(r.parse.intent, 'morning_list');
});

test('a home with no change goes to the model, and its rewrite still asks "Sahi hai?"', async () => {
  llmReply = 'Verma ji aaj se 3 din band';
  const r = await say('Verma ji gaav gaye hain 3 din');
  assert.equal(llmCalls, 1);
  assert.match(r.note, /^AI fallback read it as/);
  assert.equal(r.asked, 'confirm_llm');
  assert.equal(r.saved, null);
  await say('nahi');
});

test('no home found goes to the model; it may answer with the morning list', async () => {
  llmReply = 'aaj kaun band hai';
  const r = await say('aaj chhutti wale log bata do');
  assert.equal(llmCalls, 1);
  assert.equal(r.parse.intent, 'morning_list');
});

test('undo from the model is refused and nothing is deleted', async () => {
  await say('Flat 12 aaj do liter');
  const before = (await say('aaj kaun band hai')).state;
  llmReply = 'galat';
  const r = await say('woh wala hata ke dekho zara');
  assert.equal(llmCalls, 1);
  assert.equal(r.note, 'AI fallback could not read it either');
  assert.equal(r.undone, null);
  // The entry is still there: undo now works on it.
  const u = await say('galat');
  assert.equal(u.reply.roman, 'Pichhli entry hata di.');
  assert.ok(before);
});

test('no model call while a question is open', async () => {
  await say('Gupta ji aaj band'); // asks which Gupta
  llmReply = 'Flat 12 aaj do liter';
  await say('Verma ji gaav gaye hain');
  assert.equal(llmCalls, 0);
  await say('cancel');
});
