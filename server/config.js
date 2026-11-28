import { fileURLToPath } from 'node:url';

// Reads settings from the environment. Keys stay on the server: nothing here is ever sent to the browser
// except the words "ready" or "key not set".

const PLACEHOLDER = /^(your[-_ ]|<|changeme|change-me|xxx|placeholder|replace|todo|none$|null$)/i;

/** "ready" when a real-looking value is present, otherwise "key not set" (empty or a placeholder). */
export function keyState(value) {
  const v = (value ?? '').trim();
  if (!v || PLACEHOLDER.test(v)) return 'key not set';
  return 'ready';
}

function realKey(value) {
  return keyState(value) === 'ready' ? value.trim() : null;
}

function modelName(value, fallback) {
  const v = (value ?? '').trim();
  return v || fallback;
}

function keepAwakeUrl(env) {
  if (!['1', 'true', 'yes'].includes((env.KEEP_AWAKE ?? '').trim().toLowerCase())) return null;
  const url = (env.KEEP_AWAKE_URL || env.RENDER_EXTERNAL_URL || '').trim().replace(/\/+$/, '');
  return /^https:\/\/[^\s/]+$/.test(url) ? `${url}/api/health` : null;
}

export function loadConfig(env = process.env) {
  const demoDate = (env.DEMO_DATE ?? '').trim() || '2026-11-28';
  return {
    port: Number(env.PORT) || 3000,
    host: '0.0.0.0',
    sarvamKey: realKey(env.SARVAM_API_KEY),
    openaiKey: realKey(env.OPENAI_API_KEY),
    sarvamSttModel: modelName(env.SARVAM_STT_MODEL, 'saaras:v4'),
    openaiSttModel: modelName(env.OPENAI_STT_MODEL, 'gpt-4o-transcribe'),
    openaiParseModel: modelName(env.OPENAI_PARSE_MODEL, 'gpt-6-luna'),
    demoDate: /^\d{4}-\d{2}-\d{2}$/.test(demoDate) || demoDate === 'real' ? demoDate : '2026-11-28',
    undoWindowSec: Math.max(5, Number(env.UNDO_WINDOW_SEC) || 30),
    // Hops of reverse proxy to trust for the client IP (Render, Railway and Fly put one in front).
    // 0 when the app faces the internet directly, so X-Forwarded-For can't be spoofed.
    // 1 on a shared live link: each visitor gets their own in-memory ledger (see server/sessions.js).
    perVisitor: ['1', 'true', 'yes'].includes((env.PER_VISITOR ?? '').trim().toLowerCase()),
    // Paid voice calls (speech-to-text + AI fallback) allowed per IST day, across all visitors.
    dailySpendLimit: /^\d+$/.test((env.DAILY_SPEND_LIMIT ?? '').trim()) ? Number(env.DAILY_SPEND_LIMIT) : 300,
    // KEEP_AWAKE=1 on Render's free plan: the server calls its own public URL every 10 minutes, so the
    // host never sees 15 idle minutes and never puts it to sleep (which would wipe the ledgers).
    keepAwakeUrl: keepAwakeUrl(env),
    trustProxy: /^\d+$/.test((env.TRUST_PROXY ?? '').trim()) ? Number(env.TRUST_PROXY) : 1,
    dataDir: env.DATA_DIR || fileURLToPath(new URL('../data/', import.meta.url)),
  };
}

/** What the browser may know: provider readiness only, never key values or lengths. */
export function publicStatus(config) {
  return {
    stt: {
      sarvam: config.sarvamKey ? 'ready' : 'key not set',
      openai: config.openaiKey ? 'ready' : 'key not set',
    },
    llm: { openai: config.openaiKey ? 'ready' : 'key not set' },
  };
}
