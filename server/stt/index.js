// Server-side speech-to-text: Sarvam first, then OpenAI. With no key set, the browser's own
// speech-to-text is used instead (the client knows from /api/status). Keys never leave the server.
import { sarvamTranscribe } from './sarvam.js';
import { openaiTranscribe } from './openai.js';

export const STT_TIMEOUT_MS = 6000;

/** A short, key-free reason for the UI: "timeout", "http 401", "network". */
export function shortReason(err) {
  if (err?.name === 'TimeoutError' || err?.name === 'AbortError') return 'timeout';
  if (err?.status) return `http ${err.status}`;
  if (err?.message === 'empty transcript') return 'empty transcript';
  return 'network';
}

/** Words that help the recognizer: home labels and names, plus the ledger's own vocabulary. */
export function vocabulary(homes) {
  const words = new Set(['liter', 'packet', 'extra', 'band', 'chalu', 'galat', 'aaj', 'kal', 'parson', 'dedh', 'dhai', 'aadha', 'paav']);
  for (const h of homes) {
    words.add(h.label);
    words.add(h.name);
    if (h.qualifier) words.add(h.qualifier.roman);
  }
  return [...words].slice(0, 50);
}

export async function transcribe(audio, { config, homes }) {
  const tried = [];
  const providers = [
    ['sarvam', config.sarvamKey, sarvamTranscribe],
    ['openai', config.openaiKey, openaiTranscribe],
  ];
  for (const [name, key, fn] of providers) {
    if (!key) continue;
    try {
      const text = await fn(audio, { key, config, vocab: vocabulary(homes), timeoutMs: STT_TIMEOUT_MS });
      if (!text.trim()) throw new Error('empty transcript');
      return { text: text.trim(), provider: name, tried };
    } catch (err) {
      tried.push({ provider: name, error: shortReason(err) });
    }
  }
  if (!tried.length) return { error: 'no_server_stt' };
  return { error: 'stt_failed', tried };
}
