// OpenAI transcription, the second choice. Docs: https://platform.openai.com/docs/api-reference/audio/createTranscription
import { httpError } from './http.js';

export async function openaiTranscribe(audio, { key, config, vocab, timeoutMs }) {
  const form = new FormData();
  form.append('file', new Blob([audio], { type: 'audio/wav' }), 'utterance.wav');
  form.append('model', config.openaiSttModel);
  form.append('language', 'hi');
  form.append('prompt', `Doodhwala ka hisaab, Hinglish. ${vocab.join(', ')}.`);

  const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}` },
    body: form,
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw httpError(res);
  const data = await res.json();
  return String(data.text ?? '');
}
