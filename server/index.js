// Doodh Hisaab server: serves the demo screen and a small JSON API. Starts with zero keys.
import express from 'express';
import { fileURLToPath } from 'node:url';
import { loadConfig, publicStatus } from './config.js';
import { createStore } from './store.js';
import { createSessions, roomName } from './sessions.js';
import { transcribe } from './stt/index.js';
import { rewriteWithLlm, LLM_RETRY_PROBLEMS } from './llm-fallback.js';
import { handleUtterance } from '../core/dialog.js';
import { parseUtterance } from '../core/parser.js';
import { toSendRows, markSent, markNotSent, formatIndianMobile } from '../core/whatsapp.js';
import { daySheet, morningList } from '../core/ledger.js';
import { monthBills } from '../core/bill.js';
import { addDays, todayIST } from '../core/dates.js';
import { homesToRows } from '../core/homes.js';

const PUBLIC_DIR = fileURLToPath(new URL('../public/', import.meta.url));
const MAX_TEXT = 300;
const MAX_ALTERNATIVES = 5;

/** A tiny per-IP limiter for calls that spend API credits (only matters when keys are set). */
function rateLimiter(limit, windowMs) {
  const hits = new Map();
  return (ip, now = Date.now()) => {
    const recent = (hits.get(ip) ?? []).filter((t) => now - t < windowMs);
    if (recent.length >= limit) return false;
    recent.push(now);
    hits.set(ip, recent);
    return true;
  };
}

function cleanText(value) {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, MAX_TEXT) : '';
}

function cleanAlternatives(list) {
  if (!Array.isArray(list)) return undefined;
  const alts = list.slice(0, MAX_ALTERNATIVES)
    .map((a) => ({ text: cleanText(a?.text), confidence: Number.isFinite(a?.confidence) ? a.confidence : undefined }))
    .filter((a) => a.text);
  return alts.length ? alts : undefined;
}

/** Which ledger this browser is on: the one local ledger, its own, or a shared room. */
function ledgerInfo(req) {
  if (!req.sessionId) return { mode: 'single', room: null };
  const room = roomName(req.sessionId);
  return { mode: room ? 'room' : 'own', room };
}

function pendingView(state) {
  const p = state.dialog.pending;
  if (!p) return null;
  const optionLabel = (id) => {
    const h = state.homes.find((x) => x.id === id);
    const sameName = p.options.length === 2 && p.options.every((o) => state.homes.find((x) => x.id === o).name === h.name);
    const say = sameName && h.qualifier ? `${h.qualifier.roman} wale` : h.label;
    const hi = sameName && h.qualifier ? `${h.qualifier.deva} वाले` : h.spoken.deva;
    return { id, say, label: say, hi };
  };
  // Saved with the question when it was asked, so confirm_bill and confirm_llm show it too (R-12).
  const question = p.question?.roman ?? null;
  const questionHi = p.question?.deva ?? null;
  const answers = p.kind === 'which_home' ? p.options.map(optionLabel)
    : p.kind === 'which_kal'
      ? [{ say: 'Aane wala', label: 'Aane wala (future)', hi: 'आने वाला' }, { say: 'Beeta hua', label: 'Beeta hua (past)', hi: 'बीता हुआ' }]
      : [{ say: 'Haan', label: 'Haan', hi: 'हां' }, { say: 'Nahi', label: 'Nahi', hi: 'नहीं' }];
  return { kind: p.kind, question, questionHi, answers, attempts: p.attempts };
}

export function createApp(config = loadConfig(), { persist = true } = {}) {
  // Locally there is one ledger, saved to disk. On a shared live link (PER_VISITOR=1) every visitor
  // gets their own in-memory ledger, so nobody sees or resets anyone else's entries.
  const sessions = config.perVisitor ? createSessions(config) : null;
  const single = sessions ? null : createStore(config, { persist });
  const app = express();
  // Behind a host's proxy every request comes from the proxy; without this all users share one
  // rate-limit bucket (R-07).
  app.set('trust proxy', config.trustProxy);
  const allowSpend = rateLimiter(30, 10 * 60 * 1000);
  const ctx = (store, now = Date.now()) => ({ today: store.today(), now });

  // A cap on paid voice calls per IST day across all visitors, on top of the per-IP limit.
  let spend = { day: null, count: 0 };
  function allowDaily() {
    const day = todayIST();
    if (spend.day !== day) spend = { day, count: 0 };
    if (spend.count >= config.dailySpendLimit) return false;
    spend.count += 1;
    return true;
  }

  function view(store, now = Date.now()) {
    const state = store.state;
    const today = store.today();
    const morning = morningList(state, today);
    return {
      today,
      demoDate: state.demoDate,
      now,
      custom: Boolean(state.customRows),
      homes: state.homes.map((h) => ({
        id: h.id, label: h.label, name: h.name, spoken: h.spoken.roman, hi: h.spoken.deva, unit: h.unit, usual: h.usual,
        price: h.price, priceUnit: h.priceUnit, packetLiters: h.packetLiters ?? null,
      })),
      sheet: daySheet(state, today),
      tomorrow: daySheet(state, addDays(today, 1)),
      morning: { off: morning.off.map((h) => h.id), total: morning.total },
      events: state.events.filter((e) => e.source !== 'seed').slice(-25).reverse(),
      // He sends these himself with one tap each (wa.me links); nothing is sent automatically.
      toSend: toSendRows(state),
      sent: (state.sent ?? []).slice(-20).reverse().map(({ id, kind, homeId, text, sentAt }) => ({ id, kind, homeId, text, sentAt })),
      pending: pendingView(state),
      parked: state.dialog.parked.slice(-10).reverse(),
      billTotal: monthBills(state, today).total,
    };
  }

  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Permissions-Policy': 'microphone=(self)',
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; media-src 'self' blob:",
    });
    next();
  });
  app.use(express.static(PUBLIC_DIR, { extensions: ['html'] }));
  app.use('/api', express.json({ limit: '32kb' }));

  // Health checks come before the session middleware, so they never create a visitor ledger.
  app.get('/api/health', (_req, res) => res.json({ ok: true, upSec: Math.round(process.uptime()) }));
  app.use('/api', sessions ? sessions.middleware : (req, _res, next) => { req.store = single; next(); });

  app.post('/api/room', (req, res) => {
    if (!sessions) return res.json({ ledger: ledgerInfo(req) });
    const room = String(req.body?.room ?? '').trim();
    if (!room) sessions.leave(req, res);
    else if (!sessions.join(req, res, room)) {
      return res.status(400).json({ error: 'bad_room', message: 'Room names are 3-32 letters, digits or dashes.' });
    }
    res.json({ ledger: ledgerInfo(req), state: view(req.store) });
  });

  app.get('/api/status', (req, res) => {
    res.json({ ...publicStatus(config), ledger: ledgerInfo(req), demoDate: req.store.state.demoDate, today: req.store.today() });
  });

  app.get('/api/state', (req, res) => res.json(view(req.store)));

  app.post('/api/utterance', async (req, res) => {
    const body = req.body ?? {};
    const source = ['voice', 'text', 'chip'].includes(body.source) ? body.source : 'text';
    const input = {
      text: cleanText(body.text),
      alternatives: cleanAlternatives(body.alternatives),
      confidence: Number.isFinite(body.confidence) ? body.confidence : undefined,
      source,
    };
    const state = req.store.state;
    const hadQuestion = !!state.dialog.pending;
    let result = handleUtterance(state, input, ctx(req.store));
    let note = null;
    // The AI fallback runs only when no question was open, a key is set, and the parser gave up or read
    // the sentence without a home or a change ("Verma ji gaav gaye hain 3 din"). Parsed commands never wait for it.
    const missed = result.parse?.intent === 'unknown' || LLM_RETRY_PROBLEMS.has(result.parse?.problem);
    if (!hadQuestion && missed) {
      if (!config.openaiKey) note = 'AI fallback: key not set';
      else if (!allowSpend(req.ip)) note = 'AI fallback: rate limit reached';
      else if (!allowDaily()) note = 'AI fallback: daily limit reached';
      else {
        const rewrite = await rewriteWithLlm(input.text, { config, homes: state.homes });
        // Check the rewrite with the pure parser first, so a rejected one changes nothing. Undo is never
        // taken from the model: a misread would delete an entry with no question asked.
        const check = rewrite && parseUtterance({ text: rewrite, source }, { homes: state.homes, today: req.store.today() });
        if (!rewrite) note = 'AI fallback could not read it either';
        else if (check.intent === 'morning_list' || check.intent === 'month_bill'
          || (check.intent === 'entry' && !check.problem)) {
          result = handleUtterance(state, { text: rewrite, source, via: 'llm' }, ctx(req.store));
          note = `AI fallback read it as: "${rewrite}"`;
        } else note = 'AI fallback could not read it either';
      }
    }
    req.store.save();
    res.json({
      reply: result.reply, parse: result.parse ?? null, asked: result.asked ?? null,
      saved: result.saved ?? null, undone: result.undone ?? null, note, state: view(req.store),
    });
  });

  app.post('/api/stt', express.raw({ type: ['audio/*', 'application/octet-stream'], limit: '1mb' }), async (req, res) => {
    if (!config.sarvamKey && !config.openaiKey) {
      return res.status(503).json({ error: 'no_server_stt', ...publicStatus(config).stt });
    }
    if (!Buffer.isBuffer(req.body) || req.body.length < 1000) {
      return res.status(400).json({ error: 'no_audio', message: 'No audio received.' });
    }
    if (!allowSpend(req.ip)) return res.status(429).json({ error: 'rate_limited', message: 'Too many voice requests. Wait a few minutes.' });
    if (!allowDaily()) {
      return res.status(503).json({ error: 'daily_limit', message: "Today's server speech-to-text budget is used up. Using the browser's own speech-to-text." });
    }
    const out = await transcribe(req.body, { config, homes: req.store.state.homes });
    if (out.error === 'stt_failed') return res.status(502).json(out);
    if (out.error) return res.status(503).json(out);
    res.json(out);
  });

  // He tapped "Send on WhatsApp" (the link opens WhatsApp with the text filled in). `sig` is the text
  // he saw; if the message changed in between, nothing is marked and he sees the new one.
  app.post('/api/send/mark', (req, res) => {
    const out = markSent(req.store.state, String(req.body?.key ?? ''), String(req.body?.sig ?? ''), Date.now());
    if (out.error === 'not_found') return res.status(404).json({ error: 'not_found', state: view(req.store) });
    if (out.error) return res.status(409).json({ error: 'changed', message: 'This message changed. Send the new one.', state: view(req.store) });
    req.store.save();
    res.json({ sent: out.record.id, state: view(req.store) });
  });

  // "Mark not sent" for a slip: the message is back on the list.
  app.post('/api/send/unmark', (req, res) => {
    const out = markNotSent(req.store.state, String(req.body?.id ?? ''));
    if (out.error) return res.status(404).json({ error: 'not_found', state: view(req.store) });
    req.store.save();
    res.json({ state: view(req.store) });
  });

  app.get('/api/bills', (req, res) => {
    const state = req.store.state;
    res.json(monthBills(state, req.store.today()));
  });

  app.get('/api/log', (req, res) => {
    res.set('Content-Disposition', 'attachment; filename="doodh-hisaab-log.json"');
    res.json(req.store.state.log);
  });

  // The milkman's own homes for this ledger (a room, or this visitor's own).
  app.get('/api/homes', (req, res) => {
    const state = req.store.state;
    const rows = state.customRows
      ? state.customRows.map((r) => ({ ...r, whatsapp: formatIndianMobile(r.whatsapp) }))
      : homesToRows(state.homes);
    res.json({ custom: Boolean(state.customRows), rows });
  });

  app.post('/api/homes', (req, res) => {
    const rows = req.body?.homes === null ? null : req.body?.homes;
    const out = req.store.setHomes(rows);
    if (out.error) return res.status(400).json({ error: 'bad_homes', message: out.error, row: out.row ?? null });
    res.json({ state: view(req.store), kept: Boolean(out.kept) });
  });

  app.post('/api/demo/reset', (req, res) => {
    req.store.reset();
    res.json({ state: view(req.store) });
  });

  app.post('/api/demo/date', (req, res) => {
    if (!req.store.setDemoDate(String(req.body?.date ?? ''))) return res.status(400).json({ error: 'bad_date', message: 'Use YYYY-MM-DD or "real".' });
    res.json({ state: view(req.store) });
  });

  app.use('/api', (_req, res) => res.status(404).json({ error: 'not_found' }));

  // Errors never echo request bodies or keys.
  app.use((err, _req, res, _next) => {
    const status = err.status ?? err.statusCode ?? 500;
    if (status >= 500) console.error('Request failed:', err.message);
    const message = status === 413 ? 'That recording is too long (max about 8 seconds).' : 'Something went wrong.';
    res.status(status).json({ error: status === 413 ? 'too_large' : 'error', message });
  });

  return { app, store: single, sessions };
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const config = loadConfig();
  const { app, store } = createApp(config);
  const server = app.listen(config.port, config.host, () => {
    const s = publicStatus(config);
    console.log(`Doodh Hisaab is running. Open http://localhost:${config.port}  (Sarvam: ${s.stt.sarvam}, OpenAI: ${s.stt.openai})`);
  });
  // Keep the free host awake (see config.keepAwakeUrl). Failures are ignored; the next try is 10 min later.
  if (config.keepAwakeUrl) {
    console.log('Keep-awake: calling the public health URL every 10 minutes.');
    setInterval(() => {
      fetch(config.keepAwakeUrl, { signal: AbortSignal.timeout(15000) }).catch(() => {});
    }, 10 * 60 * 1000).unref();
  }
  const stop = () => {
    store?.flush();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
