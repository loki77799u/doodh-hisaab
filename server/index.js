// Doodh Hisaab server: serves the demo screen and a small JSON API. Starts with zero keys.
import express from 'express';
import { fileURLToPath } from 'node:url';
import { loadConfig, publicStatus } from './config.js';
import { createStore } from './store.js';
import { transcribe } from './stt/index.js';
import { rewriteWithLlm } from './llm-fallback.js';
import { handleUtterance, familyReply, takeAlert, sendNow, tickOutbox } from '../core/dialog.js';
import { daySheet, morningList } from '../core/ledger.js';
import { monthBills } from '../core/bill.js';
import { addDays } from '../core/dates.js';
import { whichHomeQuestion, whichKalQuestion, confirmLargeQuestion } from '../core/replies.js';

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

function pendingView(state) {
  const p = state.dialog.pending;
  if (!p) return null;
  const optionLabel = (id) => {
    const h = state.homes.find((x) => x.id === id);
    const sameName = p.options.length === 2 && p.options.every((o) => state.homes.find((x) => x.id === o).name === h.name);
    const say = sameName && h.qualifier ? `${h.qualifier.roman} wale` : h.label;
    return { id, say, label: say };
  };
  let question = null;
  if (p.kind === 'which_home') question = whichHomeQuestion(state.homes, p.options).roman;
  if (p.kind === 'which_kal') question = whichKalQuestion(p.draft.dateSpec?.magnitude).roman;
  if (p.kind === 'confirm_large') question = confirmLargeQuestion(p.draft).roman;
  const answers = p.kind === 'which_home' ? p.options.map(optionLabel)
    : p.kind === 'which_kal' ? [{ say: 'Aane wala', label: 'Aane wala (future)' }, { say: 'Beeta hua', label: 'Beeta hua (past)' }]
      : [{ say: 'Haan', label: 'Haan' }, { say: 'Nahi', label: 'Nahi' }];
  return { kind: p.kind, question, answers, attempts: p.attempts };
}

export function createApp(config = loadConfig(), { persist = true } = {}) {
  const store = createStore(config, { persist });
  const app = express();
  // Behind a host's proxy every request comes from the proxy; without this all users share one
  // rate-limit bucket (R-07).
  app.set('trust proxy', config.trustProxy);
  const undoWindowMs = config.undoWindowSec * 1000;
  const allowSpend = rateLimiter(30, 10 * 60 * 1000);
  const ctx = (now = Date.now()) => ({ today: store.today(), now, undoWindowMs });

  function view(now = Date.now()) {
    const state = store.state;
    const today = store.today();
    tickOutbox(state, now);
    const morning = morningList(state, today);
    return {
      today,
      demoDate: state.demoDate,
      now,
      undoWindowSec: config.undoWindowSec,
      homes: state.homes.map((h) => ({
        id: h.id, label: h.label, name: h.name, spoken: h.spoken.roman, unit: h.unit, usual: h.usual,
        price: h.price, priceUnit: h.priceUnit, packetLiters: h.packetLiters ?? null,
      })),
      sheet: daySheet(state, today),
      tomorrow: daySheet(state, addDays(today, 1)),
      morning: { off: morning.off.map((h) => h.id), total: morning.total },
      events: state.events.filter((e) => e.source !== 'seed').slice(-25).reverse(),
      outbox: state.outbox.slice(-40).reverse(),
      pending: pendingView(state),
      alerts: state.dialog.alerts.length,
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

  app.get('/api/health', (_req, res) => res.json({ ok: true }));

  app.get('/api/status', (_req, res) => {
    res.json({ ...publicStatus(config), demoDate: store.state.demoDate, today: store.today(), undoWindowSec: config.undoWindowSec });
  });

  app.get('/api/state', (_req, res) => res.json(view()));

  app.post('/api/utterance', async (req, res) => {
    const body = req.body ?? {};
    const source = ['voice', 'text', 'chip'].includes(body.source) ? body.source : 'text';
    const input = {
      text: cleanText(body.text),
      alternatives: cleanAlternatives(body.alternatives),
      confidence: Number.isFinite(body.confidence) ? body.confidence : undefined,
      source,
    };
    const state = store.state;
    const hadQuestion = !!state.dialog.pending;
    let result = handleUtterance(state, input, ctx());
    let note = null;
    // The AI fallback runs only when the parser gave up, no question was open, and a key is set.
    if (!hadQuestion && result.parse?.intent === 'unknown') {
      if (!config.openaiKey) note = 'AI fallback: key not set';
      else if (!allowSpend(req.ip)) note = 'AI fallback: rate limit reached';
      else {
        const rewrite = await rewriteWithLlm(input.text, { config, homes: state.homes });
        if (rewrite) {
          const retry = handleUtterance(state, { text: rewrite, source, via: 'llm' }, ctx());
          if (retry.parse?.intent === 'entry' && !retry.parse.problem) {
            result = retry;
            note = `AI fallback read it as: "${rewrite}"`;
          }
        } else note = 'AI fallback could not read it either';
      }
    }
    store.save();
    res.json({
      reply: result.reply, parse: result.parse ?? null, asked: result.asked ?? null,
      saved: result.saved ?? null, undone: result.undone ?? null, note, state: view(),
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
    const out = await transcribe(req.body, { config, homes: store.state.homes });
    if (out.error === 'stt_failed') return res.status(502).json(out);
    if (out.error) return res.status(503).json(out);
    res.json(out);
  });

  app.post('/api/alerts/next', (_req, res) => {
    const alert = takeAlert(store.state);
    store.save();
    res.json({ alert, state: view() });
  });

  app.post('/api/outbox/:id/reply', (req, res) => {
    const msg = familyReply(store.state, req.params.id, req.body?.reply, ctx());
    if (!msg) return res.status(404).json({ error: 'not_found' });
    store.save();
    res.json({ state: view() });
  });

  app.post('/api/outbox/:id/send-now', (req, res) => {
    sendNow(store.state, req.params.id, ctx());
    store.save();
    res.json({ state: view() });
  });

  app.get('/api/bills', (_req, res) => {
    const state = store.state;
    res.json(monthBills(state, store.today()));
  });

  app.get('/api/log', (_req, res) => {
    res.set('Content-Disposition', 'attachment; filename="doodh-hisaab-log.json"');
    res.json(store.state.log);
  });

  app.post('/api/demo/reset', (_req, res) => {
    store.reset();
    res.json({ state: view() });
  });

  app.post('/api/demo/date', (req, res) => {
    if (!store.setDemoDate(String(req.body?.date ?? ''))) return res.status(400).json({ error: 'bad_date', message: 'Use YYYY-MM-DD or "real".' });
    res.json({ state: view() });
  });

  app.use('/api', (_req, res) => res.status(404).json({ error: 'not_found' }));

  // Errors never echo request bodies or keys.
  app.use((err, _req, res, _next) => {
    const status = err.status ?? err.statusCode ?? 500;
    if (status >= 500) console.error('Request failed:', err.message);
    const message = status === 413 ? 'That recording is too long (max about 8 seconds).' : 'Something went wrong.';
    res.status(status).json({ error: status === 413 ? 'too_large' : 'error', message });
  });

  return { app, store };
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const config = loadConfig();
  const { app, store } = createApp(config);
  const server = app.listen(config.port, config.host, () => {
    const s = publicStatus(config);
    console.log(`Doodh Hisaab is running. Open http://localhost:${config.port}  (Sarvam: ${s.stt.sarvam}, OpenAI: ${s.stt.openai})`);
  });
  const stop = () => {
    store.flush();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
