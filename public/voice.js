// Mic capture. Two modes:
//  - "browser": the browser's own speech-to-text (Chrome, hi-IN). Used when no server key is set.
//  - "server": record the mic, turn it into a 16 kHz WAV, and let the server send it to Sarvam/OpenAI.

export const SpeechRec = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;

/** A press shorter than this is an accidental tap, not a silent recording (R-06). */
export const MIN_PRESS_MS = 250;

let beepCtx = null;
/** Short tone: 880 Hz when listening starts, 440 Hz when it stops. */
export function beep(freq) {
  try {
    beepCtx ??= new AudioContext();
    if (beepCtx.state === 'suspended') beepCtx.resume();
    const t = beepCtx.currentTime;
    const osc = beepCtx.createOscillator();
    const gain = beepCtx.createGain();
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.12, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    osc.connect(gain).connect(beepCtx.destination);
    osc.start(t);
    osc.stop(t + 0.1);
  } catch {
    // no audio output: the screen still shows the state
  }
}

/**
 * Live recognition in the browser. `auto` = answer window (stops by itself after speech).
 * `onStart` fires once the mic is really capturing, so the start beep doesn't clip the first word.
 */
export function browserSession({ auto, onStart, onInterim, onDone, onError }) {
  const rec = new SpeechRec();
  rec.lang = 'hi-IN';
  rec.interimResults = true;
  rec.maxAlternatives = 3;
  rec.continuous = !auto;
  let finals = [];
  let interim = '';
  let error = null;
  let ended = false;
  let startedAt = 0;

  rec.onaudiostart = () => {
    startedAt = performance.now();
    onStart?.();
  };
  rec.onresult = (e) => {
    finals = [];
    interim = '';
    for (let i = 0; i < e.results.length; i++) {
      const res = e.results[i];
      if (res.isFinal) finals.push(res);
      else interim += res[0].transcript;
    }
    onInterim([...finals.map((r) => r[0].transcript), interim].join(' ').trim());
  };
  rec.onerror = (e) => {
    if (e.error !== 'aborted') error = e.error;
  };
  rec.onend = () => {
    if (ended) return;
    ended = true;
    if (error && error !== 'no-speech') return onError(error);
    let text = finals.map((r) => r[0].transcript).join(' ').trim();
    if (!text) text = interim.trim();
    if (!text && !auto && (!startedAt || performance.now() - startedAt < MIN_PRESS_MS)) return onDone({ tooShort: true });
    const one = finals.length === 1 ? finals[0] : null;
    const alternatives = one
      ? Array.from(one).map((a) => ({ text: a.transcript.trim(), confidence: a.confidence })).filter((a) => a.text)
      : undefined;
    onDone({ text, alternatives, confidence: one ? one[0].confidence : undefined, noSpeech: !text });
  };
  try {
    rec.start();
  } catch (err) {
    onError(err?.name === 'NotAllowedError' ? 'not-allowed' : 'start-failed');
  }
  return { stop: () => rec.stop(), abort: () => { ended = true; rec.abort(); } };
}

/**
 * Records the mic for the server. Reports "no audio" when the level never rises (wrong mic, muted),
 * and "too short" for a quick tap. `onStart` fires once the recorder is running (R-06).
 */
export function serverSession({ auto, onStart, onLevel, onDone, onError }) {
  let stopped = false;
  let startedAt = 0;
  let recorder = null;
  let cleanup = () => {};
  const session = {
    stop: () => { stopped = true; if (recorder?.state === 'recording') recorder.stop(); },
    abort: () => { stopped = true; cleanup(); },
  };

  navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
    .then((stream) => {
      if (stopped) {
        // Let go before the mic opened: an accidental tap.
        stream.getTracks().forEach((t) => t.stop());
        return onDone({ tooShort: true });
      }
      const ctx = new AudioContext();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const buf = new Float32Array(analyser.fftSize);
      let peak = 0;
      let heardAt = 0;
      let quietSince = 0;
      const timer = setInterval(() => {
        analyser.getFloatTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += v * v;
        const rms = Math.sqrt(sum / buf.length);
        peak = Math.max(peak, rms);
        onLevel?.(rms);
        const now = performance.now();
        if (rms > 0.02) { heardAt = now; quietSince = 0; } else if (heardAt && !quietSince) quietSince = now;
        // In the answer window, stop after 1.5 s of quiet once he has spoken.
        if (auto && heardAt && quietSince && now - quietSince > 1500) session.stop();
      }, 100);
      cleanup = () => {
        clearInterval(timer);
        stream.getTracks().forEach((t) => t.stop());
        ctx.close();
      };
      const chunks = [];
      recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      recorder.onstart = () => {
        startedAt = performance.now();
        onStart?.();
      };
      recorder.onstop = async () => {
        const quiet = peak < 0.01;
        const short = !startedAt || performance.now() - startedAt < MIN_PRESS_MS;
        try {
          if (short && !auto) return onDone({ tooShort: true });
          if (quiet) return onDone({ noAudio: true });
          const wav = await toWav16k(new Blob(chunks, { type: recorder.mimeType }), ctx);
          onDone({ wav });
        } catch {
          onError('encode-failed');
        } finally {
          cleanup();
        }
      };
      recorder.start();
      if (stopped) recorder.stop();
    })
    .catch((err) => {
      onError(err?.name === 'NotAllowedError' || err?.name === 'SecurityError' ? 'not-allowed' : 'audio-capture');
    });
  return session;
}

/** Decodes a recording, resamples to 16 kHz mono, and encodes 16-bit PCM WAV. */
export async function toWav16k(blob, ctx) {
  const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
  const rate = 16000;
  const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * rate)), rate);
  const src = offline.createBufferSource();
  src.buffer = decoded;
  src.connect(offline.destination);
  src.start();
  const pcm = (await offline.startRendering()).getChannelData(0);
  const out = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const str = (o, s) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  out.setUint32(4, 36 + pcm.length * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, 1, true);
  out.setUint32(24, rate, true);
  out.setUint32(28, rate * 2, true);
  out.setUint16(32, 2, true);
  out.setUint16(34, 16, true);
  str(36, 'data');
  out.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) {
    const s = Math.max(-1, Math.min(1, pcm[i]));
    out.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Blob([out.buffer], { type: 'audio/wav' });
}
