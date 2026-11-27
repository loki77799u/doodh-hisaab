// Sarvam speech-to-text (REST, < 30 s clips). Docs: https://docs.sarvam.ai/api-reference-docs/speech-to-text/transcribe
// "codemix" keeps English words in English and Hindi words in Devanagari, which the parser reads directly.
import { httpError } from './http.js';

export async function sarvamTranscribe(audio, { key, config, vocab, timeoutMs }) {
  const form = new FormData();
  form.append('file', new Blob([audio], { type: 'audio/wav' }), 'utterance.wav');
  form.append('model', config.sarvamSttModel);
  form.append('language_code', 'hi-IN');
  if (config.sarvamSttModel.startsWith('saaras')) form.append('mode', 'codemix');
  if (config.sarvamSttModel === 'saaras:v4') form.append('keyterms', JSON.stringify(vocab));

  const res = await fetch('https://api.sarvam.ai/speech-to-text', {
    method: 'POST',
    headers: { 'api-subscription-key': key },
    body: form,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw httpError(res);
  const data = await res.json();
  return String(data.transcript ?? '');
}
