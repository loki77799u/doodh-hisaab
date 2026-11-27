// Read-back through the browser's own voice: Devanagari text with a hi-IN voice at 1.1x.
// Falls back to an en-IN voice reading the Roman text, then to silence (the text stays on screen).

let voices = [];
const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;

function loadVoices() {
  voices = synth ? synth.getVoices() : [];
}
if (synth) {
  loadVoices();
  synth.addEventListener?.('voiceschanged', loadVoices);
}

function pick(lang) {
  const matches = voices.filter((v) => v.lang?.toLowerCase().replace('_', '-') === lang);
  return matches.find((v) => v.localService) ?? matches[0] ?? null;
}

/** Which voice will be used: "hi-IN", "en-IN", or null (no voice). */
export function voiceStatus() {
  if (!synth) return null;
  if (pick('hi-in')) return 'hi-IN';
  if (pick('en-in')) return 'en-IN';
  return null;
}

/** Speaks a {roman, deva} reply. Resolves when speech ends (or right away with no voice). */
export function speak(reply) {
  return new Promise((resolve) => {
    if (!synth || !reply) return resolve(false);
    synth.cancel();
    const hi = pick('hi-in');
    const en = hi ? null : pick('en-in');
    if (!hi && !en) return resolve(false);
    const u = new SpeechSynthesisUtterance(hi ? reply.deva : reply.roman);
    u.voice = hi ?? en;
    u.lang = hi ? 'hi-IN' : 'en-IN';
    u.rate = 1.1;
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      resolve(ok);
    };
    u.onend = () => finish(true);
    u.onerror = () => finish(false);
    // Some browsers never fire onend; don't leave the app waiting.
    setTimeout(() => finish(true), 1500 + (u.text.length * 90));
    synth.speak(u);
  });
}

export function stopSpeaking() {
  synth?.cancel();
}
