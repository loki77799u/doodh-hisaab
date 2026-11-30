// Demo screen: push-to-talk, chips and text box all go through POST /api/utterance.
// Everything user-provided is rendered with textContent (never innerHTML).
import { SpeechRec, beep, browserSession, serverSession } from './voice.js';
import { speak, stopSpeaking, voiceStatus } from './speak.js';

const $ = (id) => document.getElementById(id);
const MAX_MS = 8000;

const CHIPS = [
  { text: 'Aaj kaun band hai?', why: 'morning list' },
  { text: 'Flat 12, aaj do liter', why: 'a change' },
  { text: 'Galat', why: 'undo' },
  { text: 'Gupta ji, kal se teen din band', why: 'two Guptas' },
  { text: 'Flat 12 kal dedh liter', why: '"kal" unclear' },
  { text: 'Verma ji, aadha liter extra', why: 'extra' },
  { text: 'Flat 5, ek packet extra', why: 'packet home' },
  { text: 'Flat 9, phir se chalu', why: 'restart' },
  { text: 'B-204 kal nahi liya tha', why: 'past "kal"' },
  { text: 'मेहता जी, आज ढाई लीटर', why: 'Devanagari' },
  {
    text: 'flat 12 aaj do liter', label: 'Noisy mic: Flat 12 or 21?', why: 'mishearing', source: 'voice',
    alternatives: [{ text: 'flat 12 aaj do liter', confidence: 0.55 }, { text: 'flat 21 aaj do liter', confidence: 0.4 }],
  },
  { text: 'Flat 21 das liter', why: 'over 5 L' },
  { text: 'Flat 13 aaj ek liter', why: 'not on route' },
  { text: 'Bhaiya kitne ka hai?', why: 'off-topic' },
  { text: 'Mahine ka bill banao', why: 'month bill' },
];

const BANNERS = {
  insecure: { level: 'bad', deva: 'माइक सिर्फ़ सुरक्षित (HTTPS) लिंक पर चलता है।', hi: 'Mic sirf localhost ya HTTPS par chalta hai.', en: 'The mic only works on a secure page. Open http://localhost:3000 (not 0.0.0.0 or an IP address), or an HTTPS link. The text box and chips still work.' },
  denied: { level: 'bad', deva: 'माइक बंद है। ऊपर पते के बाईं ओर वाले निशान पर दबाइए, माइक चालू कीजिए, फिर पेज दोबारा खोलिए।', hi: 'Mic ki permission band hai.', en: 'Microphone permission is blocked. Click the icon left of the address (a lock or sliders) → Microphone → Allow, then reload. You can type below meanwhile.' },
  noMic: { level: 'bad', deva: 'कोई माइक नहीं मिला। ईयरफ़ोन निकालकर या लगाकर फिर दबाइए।', hi: 'Koi mic nahi mila.', en: 'No microphone found. Check your mic or earphones, then try again.' },
  noAudio: { level: 'warn', deva: 'आवाज़ नहीं आई। माइक पास रखकर फिर बोलिए।', hi: 'Awaaz nahi aayi.', en: 'No sound was heard. Is the right mic selected? Plugging in earphones can switch the mic.' },
  noBrowserStt: { level: 'warn', deva: 'इस ब्राउज़र में आवाज़ से लिखना नहीं है। Chrome खोलिए।', hi: 'Is browser mein voice-to-text nahi hai.', en: 'This browser has no built-in speech-to-text. Use Chrome or Edge, or type below.' },
  network: { level: 'warn', deva: 'इंटरनेट नहीं है।', hi: 'Browser speech-to-text ko internet chahiye.', en: "The browser's speech-to-text needs internet. Type below to keep going." },
  dailyLimit: { level: 'warn', deva: 'आज का कोटा खत्म। फिर भी बोलिए, फ़ोन ख़ुद सुनेगा।', hi: 'Aaj ka server voice quota khatam.', en: "Today's server speech-to-text budget is used up, so this browser's own speech-to-text is used now." },
  serverFailed: { level: 'warn', deva: 'आवाज़ सर्वर नहीं चला। फिर से बोलिए।', hi: 'Sarvam aur OpenAI dono fail.', en: 'Server speech-to-text failed. The next press uses the browser mic instead.' },
  homesRestored: { level: 'warn', deva: 'सर्वर फिर से चालू हुआ। ग्राहक वापस आ गए, पहले की एंट्री नहीं हैं।', hi: 'Server restart hua.', en: "The server restarted (the free plan sleeps when idle), so his homes were put back from this phone. Entries saved before the restart are gone." },
  slow: { level: 'warn', deva: 'देर हो रही है। फिर से बोलिए।', hi: 'Der ho rahi hai.', en: 'That is taking long. Say it again, or type it.' },
  noVoice: { level: 'warn', deva: 'फ़ोन में हिंदी आवाज़ नहीं है। जवाब स्क्रीन पर पढ़िए।', hi: 'hi-IN voice nahi mili.', en: 'No Hindi voice is installed in this browser, so replies are shown but not spoken.' },
};

// The milkman's simple view: /?view=doodhwala (add &room=name to share a ledger with your full view).
// Hindi only: the button, what was heard, the reply and the answer buttons. Nothing else.
const SIMPLE = new URLSearchParams(location.search).get('view') === 'doodhwala';
if (SIMPLE) {
  document.documentElement.classList.add('simple');
  document.documentElement.lang = 'hi';
  document.title = 'दूध हिसाब';
  for (const node of document.querySelectorAll('[data-hi]')) node.textContent = node.dataset.hi;
}

// A press shorter than this is a tap: listening carries on until the next tap. Longer is hold-to-talk.
const TAP_MS = 350;

const app = {
  status: null,
  view: null,
  mode: 'browser', // "browser" | "server" | "none"
  holding: false,
  listening: false,
  tapMode: false, // started with a tap: the next tap stops it
  ignoreUp: false, // the tap that stopped tap mode: its release does nothing
  pressedAt: 0,
  busy: false, // a request (alert, speech-to-text or utterance) is in flight: ignore new ones (R-08)
  turn: 0, // bumped by every send and press, so an older reply never overwrites a newer one
  session: null,
  capTimer: null,
  ringTimer: null,
  prevSheet: new Map(),
  bills: null,
};

// ---------- helpers ----------
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) node.append(c);
  return node;
}

async function api(path, body, opts = {}) {
  const res = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: body instanceof Blob ? { 'Content-Type': 'audio/wav' } : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(opts.timeout ?? 10000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok && !opts.allowError) throw Object.assign(new Error(data.message || `HTTP ${res.status}`), { status: res.status, data });
  return { status: res.status, ...data };
}

const homeById = (id) => app.view?.homes.find((h) => h.id === id);
const fmt = (n) => String(Number(Number(n).toFixed(2)));
const qtyText = (home, liters) => (home.unit === 'packet'
  ? `${fmt(liters / (home.packetLiters ?? 0.5))} packet`
  : `${fmt(liters)} L`);
const dateText = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });

// ---------- banners and status ----------
const shown = new Map();
function showBanner(key) {
  if (shown.has(key)) return;
  const b = BANNERS[key];
  const node = el('div', { class: `banner ${b.level === 'bad' ? 'bad' : ''}`, role: 'alert' },
    el('div', {}, el('p', { class: 'hi', lang: 'hi', text: SIMPLE ? (b.deva ?? b.hi) : b.hi }), el('p', { text: b.en })),
    el('button', { type: 'button', 'aria-label': 'Dismiss', text: '×', onclick: () => hideBanner(key) }));
  shown.set(key, node);
  $('banners').append(node);
}
function hideBanner(key) {
  shown.get(key)?.remove();
  shown.delete(key);
}

function pill(id, text, kind) {
  const node = $(id);
  if (!node) return;
  node.textContent = text;
  node.className = `pill ${kind}`;
  renderStatusSummary();
}

/** One closed line above the mic ("Voice ready · Ledger: yours only · details"); the pills open below it. */
function renderStatusSummary() {
  const sum = $('statusSummary');
  if (!sum) return;
  const kindOf = (id) => ($(id)?.className.match(/\b(ok|warn|bad|off)\b/) ?? [])[1];
  const mic = kindOf('stMic');
  const stt = kindOf('stStt');
  let text = 'Voice ready';
  let kind = 'ok';
  if (stt === 'bad') { text = 'Voice not available here, type below'; kind = 'bad'; }
  else if (mic === 'bad') { text = 'Mic blocked, type below'; kind = 'bad'; }
  else if (!stt) { text = 'Voice: checking…'; kind = ''; }
  const ledger = $('stLedger')?.textContent;
  sum.textContent = `${text}${ledger && !ledger.endsWith('…') ? ` · ${ledger}` : ''} · details`;
  sum.className = `pill ${kind}`;
}

function renderStatus() {
  const s = app.status;
  pill('stSarvam', `Sarvam: ${s.stt.sarvam}`, s.stt.sarvam === 'ready' ? 'ok' : 'off');
  pill('stOpenai', `OpenAI: ${s.stt.openai}`, s.stt.openai === 'ready' ? 'ok' : 'off');
  pill('stLlm', `AI fallback: ${s.llm.openai}`, s.llm.openai === 'ready' ? 'ok' : 'off');
  const sttName = app.mode === 'server'
    ? (s.stt.sarvam === 'ready' ? 'Sarvam' : 'OpenAI')
    : app.mode === 'browser' ? 'Browser (hi-IN)' : 'not available';
  pill('stStt', `Speech-to-text: ${sttName}`, app.mode === 'none' ? 'bad' : 'ok');
  const l = s.ledger;
  $('simpleLink').href = `/?view=doodhwala${l?.room ? `&room=${encodeURIComponent(l.room)}` : ''}`;
  if (l?.mode === 'own') pill('stLedger', 'Ledger: yours only', 'ok');
  else if (l?.mode === 'room') pill('stLedger', `Ledger: shared room "${l.room}"`, 'ok');
  else $('stLedger')?.remove();
}

async function checkMic() {
  if (!window.isSecureContext) {
    showBanner('insecure');
    pill('stMic', 'Mic: blocked (not a secure page)', 'bad');
    return;
  }
  try {
    const perm = await navigator.permissions.query({ name: 'microphone' });
    const update = () => {
      if (perm.state === 'denied') { showBanner('denied'); pill('stMic', 'Mic: blocked', 'bad'); }
      else { hideBanner('denied'); pill('stMic', perm.state === 'granted' ? 'Mic: ready' : 'Mic: will ask on first press', perm.state === 'granted' ? 'ok' : 'warn'); }
    };
    update();
    perm.onchange = update;
  } catch {
    pill('stMic', 'Mic: will ask on first press', 'warn');
  }
}

function chooseMode() {
  const s = app.status;
  const serverReady = (s.stt.sarvam === 'ready' || s.stt.openai === 'ready') && window.MediaRecorder && navigator.mediaDevices;
  if (!window.isSecureContext) app.mode = 'none';
  else if (serverReady) app.mode = 'server';
  else if (SpeechRec) app.mode = 'browser';
  else {
    app.mode = 'none';
    showBanner('noBrowserStt');
  }
}

// ---------- push-to-talk ----------
function setPtt(state) {
  const btn = $('ptt');
  btn.classList.remove('listening', 'thinking', 'speaking', 'disabled');
  if (state !== 'idle') btn.classList.add(state);
  const labels = SIMPLE
    ? { idle: 'दबाकर बोलिए', listening: app.tapMode ? 'सुन रहा हूं… रोकने के लिए दबाइए' : 'सुन रहा हूं… छोड़ते ही रुकेगा',
      thinking: 'समझ रहा हूं…', speaking: 'बोल रहा हूं…', disabled: 'माइक नहीं मिला' }
    : { idle: 'Tap or hold to speak', listening: app.tapMode ? 'Listening… tap to stop' : 'Listening… let go to stop',
      thinking: 'Samajh raha hoon…', speaking: 'Speaking…', disabled: 'Mic unavailable' };
  $('pttLabel').textContent = labels[state];
}

function runRing(ms) {
  const btn = $('ptt');
  const start = performance.now();
  clearInterval(app.ringTimer);
  app.ringTimer = setInterval(() => {
    const p = Math.min(1, (performance.now() - start) / ms);
    btn.style.setProperty('--p', String(p));
    if (p >= 1) clearInterval(app.ringTimer);
  }, 50);
}

function stopRing() {
  clearInterval(app.ringTimer);
  $('ptt').style.setProperty('--p', '0');
}

async function press() {
  if (app.listening || app.busy) return;
  stopSpeaking();
  app.holding = true;
  app.pressedAt = performance.now();
  app.turn += 1; // a reply still being spoken from an older turn stops here
  if (app.mode === 'none') {
    setPtt('disabled');
    if (!window.isSecureContext) showBanner('insecure');
    return;
  }
  startListening();
}

function release() {
  app.holding = false;
  if (!app.listening) return;
  if (!app.tapMode && performance.now() - app.pressedAt < TAP_MS) {
    // A quick tap: keep listening until the next tap (or the 8 s limit).
    app.tapMode = true;
    setPtt('listening');
    return;
  }
  app.session?.stop();
}

/** Button or key down: a second tap ends tap mode; otherwise start (tap or hold). */
function down() {
  if (app.listening && app.tapMode) {
    app.tapMode = false;
    app.ignoreUp = true;
    app.session?.stop();
    return;
  }
  press();
}

function up() {
  if (app.ignoreUp) {
    app.ignoreUp = false;
    return;
  }
  release();
}

// Push-to-talk only: the mic is on only while the button is held. There is no automatic listening
// after a question, so nothing is recorded that the milkman didn't mean to say.
function startListening() {
  app.listening = true;
  app.began = false;
  setPtt('listening');
  const limit = MAX_MS;
  showTranscript('', true);
  clearTimeout(app.capTimer);
  // The start beep, the ring and the time limit wait until the mic is really recording, so speaking
  // on the beep doesn't lose the first syllable (R-06).
  const begin = () => {
    if (app.began || !app.listening) return;
    app.began = true;
    beep(880);
    runRing(limit);
    clearTimeout(app.capTimer);
    app.capTimer = setTimeout(() => app.session?.stop(), limit);
  };
  // Some browsers never report that browser recognition started capturing.
  if (app.mode !== 'server') app.capTimer = setTimeout(begin, 1500);
  const common = {
    auto: false,
    onStart: begin,
    onInterim: (t) => showTranscript(t, true),
    onError: (code) => finishListening(() => micError(code)),
  };
  if (app.mode === 'server') {
    app.session = serverSession({ ...common, onDone: (r) => finishListening(() => handleRecording(r)) });
  } else {
    app.session = browserSession({ ...common, onDone: (r) => finishListening(() => handleRecognition(r)) });
  }
}

function finishListening(next) {
  clearTimeout(app.capTimer);
  stopRing();
  if (app.listening && app.began) beep(440);
  app.listening = false;
  app.tapMode = false;
  app.session = null;
  setPtt('idle');
  next();
}

function micError(code) {
  if (code === 'not-allowed' || code === 'service-not-allowed') showBanner('denied');
  else if (code === 'audio-capture') showBanner('noMic');
  else if (code === 'network') showBanner('network');
  else showBanner('noAudio');
}

function tooShort() {
  showTranscript(SIMPLE ? 'फिर से दबाइए और बोलिए।' : 'Tap again and speak, or hold the button while you speak.', false);
}

function handleRecognition(r) {
  if (r.tooShort) return tooShort();
  if (r.noSpeech) {
    showBanner('noAudio');
  } else hideBanner('noAudio');
  send(r.text, 'voice', { alternatives: r.alternatives, confidence: r.confidence });
}

async function handleRecording(r) {
  if (r.tooShort) return tooShort();
  if (r.noAudio) {
    showBanner('noAudio');
    return send('', 'voice');
  }
  hideBanner('noAudio');
  if (app.busy) return;
  app.busy = true;
  setPtt('thinking');
  let out;
  try {
    out = await api('/api/stt', r.wav, { allowError: true, timeout: 15000 });
  } catch {
    showBanner('slow');
    setPtt('idle');
    return;
  } finally {
    app.busy = false;
  }
  if (out.status === 200) {
    hideBanner('serverFailed');
    return send(out.text, 'voice');
  }
  if (out.status === 502 || out.status === 503) {
    showBanner(out.error === 'daily_limit' ? 'dailyLimit' : 'serverFailed');
    app.mode = SpeechRec ? 'browser' : 'none';
    renderStatus();
  }
  showReply({ roman: 'Phir se boliye.', deva: 'फिर से बोलिए।' }, out.message || 'Speech-to-text failed. Please say it again.');
  setPtt('idle');
}

// ---------- sending ----------
async function send(text, source, extras = {}) {
  // One utterance at a time: a second chip tap or answer while the first is in flight is ignored,
  // and a newer turn (another send, or a press) takes over from an older one still speaking (R-08).
  if (app.busy) return;
  if (app.listening && source !== 'voice') {
    // An answer button or chip tapped while the mic is on wins over the mic.
    app.session?.abort();
    finishListening(() => {});
  }
  app.busy = true;
  const turn = ++app.turn;
  stopSpeaking();
  setPtt('thinking');
  showTranscript(text || '(silence)', false);
  let r;
  try {
    r = await api('/api/utterance', { text, source, ...extras });
    hideBanner('slow');
  } catch {
    setPtt('idle');
    showBanner('slow');
    return;
  } finally {
    app.busy = false;
  }
  showReply(r.reply, gloss(r), r.note); // before applyState, so the question isn't shown twice
  applyState(r.state);
  renderParse(r.parse);
  setPtt('speaking');
  await speak(r.reply);
  if (turn !== app.turn) return;
  setPtt('idle');
}

function gloss(r) {
  const p = r.parse;
  if (r.saved) {
    const e = r.saved;
    const home = homeById(e.homeId);
    const what = e.mode === 'skip' ? 'no milk'
      : e.mode === 'resume' ? 'delivery restarts'
        : e.mode === 'add' ? (e.liters > 0 ? `${qtyText(home, e.liters)} extra` : `${qtyText(home, -e.liters)} less`)
          : qtyText(home, e.liters) + (e.to === null ? ' every day' : '');
    const when = e.to === null ? `from ${dateText(e.from)}` : e.to === e.from ? `on ${dateText(e.from)}` : `${dateText(e.from)} to ${dateText(e.to)}`;
    return `Saved for ${home.label} (${home.name}): ${what} ${when}. Added to the "To send" list: he checks it at home and sends it with one tap. Say "galat" to remove it.`;
  }
  if (r.undone) {
    return r.undone.sentIn
      ? 'Removed the last entry. It had already been sent, so a correction for the family is now on the "To send" list.'
      : 'Removed the last entry. It drops out of the unsent message, so the family never sees it.';
  }
  const asked = {
    which_home: 'Not sure which home, so it asks instead of guessing. Nothing saved yet.',
    which_kal: '"Kal" can mean yesterday or tomorrow; it asks which. Nothing saved yet.',
    confirm_large: 'More than 5 liters is unusual, so it double-checks.',
    confirm_bill: 'Bills are worked out. Say "haan" to put every family\'s day-by-day bill on the "To send" list. Nothing is sent until he taps.',
    confirm_llm: 'The AI fallback rewrote the sentence. It is saved only after you confirm.',
  }[r.asked];
  if (asked) return asked;
  if (/pehle se chalu/.test(r.reply.roman)) return 'Delivery is already on. Nothing changed.';
  if (/bill bhejne ki list mein/.test(r.reply.roman)) return 'One day-by-day bill per home is on the "To send" list. He sends each with one tap.';
  if (/pehle hi bhej diye/.test(r.reply.roman)) return 'Every bill up to this date was already sent. "Mark not sent" puts one back.';
  if (/baad mein/.test(r.reply.roman)) return 'No clear answer twice, so it is parked in Pending.';
  if (!p) return '';
  if (p.intent === 'morning_list') return 'Morning check: homes with no milk today, and the total to carry.';
  if (p.intent === 'home_today' && p.home) return 'One home\'s milk for that day. Read only: nothing saved.';
  if (p.intent === 'home_bill' && p.home) return 'One home\'s bill so far this month. Read only: nothing goes on the "To send" list.';
  if ((p.intent === 'home_today' || p.intent === 'home_bill') && !p.problem) return 'That matched more than one home, so it asks you to say the flat number.';
  if (p.intent === 'empty') return 'Nothing was heard, so nothing was saved.';
  if (p.intent === 'unknown') return 'Not a milk entry, so nothing was saved.';
  return {
    unknown_home: 'That home is not on the route. Nothing saved.',
    no_change: 'The home is clear, but not the change. Nothing saved.',
    no_home: 'No home was named. Nothing saved.',
    bad_quantity: 'That quantity does not look right. Nothing saved.',
    date_out_of_range: 'That date is too far away. Nothing saved.',
  }[p.problem] ?? '';
}

// ---------- rendering ----------
function showTranscript(text, interim) {
  const t = $('transcript');
  t.textContent = text || (interim ? 'Listening…' : '—');
  t.classList.toggle('interim', !!interim);
}

function showReply(reply, glossText, note) {
  $('replyBox').hidden = false;
  $('replyRoman').textContent = reply.roman;
  $('replyDeva').textContent = reply.deva;
  $('gloss').textContent = glossText || '';
  $('note').hidden = !note;
  $('note').textContent = note || '';
}

function renderQuestion() {
  const p = app.view.pending;
  $('question').hidden = !p;
  const box = $('answers');
  box.replaceChildren();
  if (!p) return;
  // Shown here unless the reply above already says it (e.g. after a reload, or on another phone).
  const q = (SIMPLE ? p.questionHi : p.question) ?? '';
  const said = $('replyBox').hidden ? '' : $(SIMPLE ? 'replyDeva' : 'replyRoman').textContent;
  $('questionText').textContent = q === said ? '' : q;
  for (const a of p.answers) {
    box.append(el('button', { type: 'button', text: SIMPLE ? (a.hi ?? a.label) : a.label, lang: SIMPLE ? 'hi' : undefined, onclick: () => send(a.say, 'chip') }));
  }
}

function renderParse(p) {
  const dl = $('parseView');
  dl.replaceChildren();
  $('trace').textContent = '';
  if (!p) {
    dl.append(el('dt', { text: 'answer' }), el('dd', { text: 'Read as an answer to the open question.' }));
    $('parseBy').textContent = '· an answer';
    return;
  }
  const rows = [
    ['intent', p.intent],
    ['mode', p.mode],
    ['home', p.home ? `${homeById(p.home)?.label} (${p.home})` : null],
    ['candidates', p.candidates?.length ? p.candidates.map((c) => `${homeById(c.id)?.label} ${c.score}`).join(' · ') : null],
    ['quantity', p.qty ? `${fmt(p.qty.value)} ${p.qty.unit}${p.liters !== null ? ` = ${fmt(p.liters)} L` : ''}` : null],
    ['dates', p.from ? `${p.from} → ${p.to ?? 'open-ended'}` : p.needs === 'which_kal' ? 'kal: direction unclear' : null],
    ['asks', p.needs],
    ['problem', p.problem],
    ['why', p.reason],
    ['read by', p.source === 'llm' ? 'AI rewrite + parser' : 'built-in parser (no AI)'],
  ];
  for (const [k, v] of rows) if (v) dl.append(el('dt', { text: k }), el('dd', { text: String(v) }));
  $('trace').textContent = p.trace?.join('  ') ?? '';
  $('parseBy').textContent = p.source === 'llm' ? '· AI rewrite, then rules' : '· built-in rules, no AI';
}

function renderRoute() {
  const v = app.view;
  const list = $('route');
  const tmr = new Map(v.tomorrow.map((r) => [r.homeId, r]));
  list.replaceChildren();
  for (const row of v.sheet) {
    const h = homeById(row.homeId);
    const badge = row.status === 'skip' ? el('span', { class: 'badge skip', text: 'band' })
      : row.status === 'extra' ? el('span', { class: 'badge extra', text: 'extra' })
        : row.status === 'less' ? el('span', { class: 'badge less', text: 'kam' }) : null;
    const t = tmr.get(row.homeId);
    const li = el('li', {},
      el('div', {}, el('span', { class: 'who', text: h.label }), badge),
      el('div', { class: 'qty', text: row.liters === 0 ? '—' : qtyText(h, row.liters) }),
      el('div', { class: 'sub', text: `${h.name} · usual ${qtyText(h, h.usual)} · ₹${h.price}/${h.priceUnit === 'packet' ? 'packet' : 'L'}` }),
      el('div', { class: 'tmr', text: `kal: ${t.liters === 0 ? 'band' : qtyText(h, t.liters)}` }));
    const key = `${row.liters}|${t.liters}`;
    if (app.prevSheet.has(row.homeId) && app.prevSheet.get(row.homeId) !== key) li.classList.add('flash');
    app.prevSheet.set(row.homeId, key);
    list.append(li);
  }
  $('routeTotal').textContent = `${dateText(v.today)} · ${v.morning.off.length} off · ${fmt(v.morning.total)} L to carry`;
}

// ---------- the "To send" list: he sends each family its message himself, one tap each ----------
const KIND_EN = { change: "Today's change", correction: 'Correction', bill: 'Month bill' };
const KIND_HI = { change: 'बदलाव', correction: 'सुधार', bill: 'महीने का बिल' };
const timeText = (ms) => new Date(ms).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

/** The wa.me link is built on the server; only https://wa.me/ links are ever put in an href. */
function waButton(row, label) {
  const ok = typeof row.link === 'string' && row.link.startsWith('https://wa.me/');
  return el('a', {
    class: 'wa-btn', href: ok ? row.link : undefined, target: '_blank', rel: 'noopener', lang: SIMPLE ? 'hi' : undefined,
    onclick: () => markSent(row),
  }, label);
}

async function markSent(row) {
  // The link opens WhatsApp in a new tab or the app; this tab marks the row as sent.
  let r;
  try {
    r = await api('/api/send/mark', { key: row.key, sig: row.sig }, { allowError: true });
  } catch {
    showBanner('slow');
    return;
  }
  if (r.state) applyState(r.state);
  if (r.status === 409) {
    showReply({ roman: 'Sandesh badal gaya. Naya wala bhejiye.', deva: 'संदेश बदल गया। नया वाला भेजिए।' },
      'This message changed (a new entry came in) just as it was tapped, so it was not marked sent. Send the new one.');
  }
}

async function markNotSent(id) {
  try {
    await post('/api/send/unmark', { id });
  } catch {
    showBanner('slow');
  }
}

function toSendItem(row) {
  const home = homeById(row.homeId);
  const who = SIMPLE ? `${home?.hi ?? home?.label} · ${home?.name}` : `To ${home?.label} · ${home?.name}`;
  const to = row.to ?? (SIMPLE ? 'नंबर नहीं: WhatsApp में नाम चुनिए' : 'no number: WhatsApp asks which contact');
  return el('li', { class: `msg ${row.kind}` },
    el('div', { class: 'meta' }, el('span', { text: who }), el('span', { class: 'when', text: SIMPLE ? KIND_HI[row.kind] : KIND_EN[row.kind] })),
    el('div', { class: 'text', text: row.text }),
    el('div', { class: 'to', text: to }),
    waButton(row, SIMPLE ? 'WhatsApp पर भेजें' : 'Send on WhatsApp'));
}

function sentItem(m) {
  const home = homeById(m.homeId);
  return el('li', { class: `msg sent ${m.kind}` },
    el('div', { class: 'meta' },
      el('span', { text: SIMPLE ? `${home?.hi ?? home?.label} · ${KIND_HI[m.kind]}` : `${home?.label} · ${KIND_EN[m.kind]}` }),
      el('span', { class: 'when', text: SIMPLE ? `भेजा ✓ ${timeText(m.sentAt)}` : `sent ✓ ${timeText(m.sentAt)}` })),
    el('div', { class: 'text', text: m.text }),
    el('div', { class: 'actions' },
      el('button', { type: 'button', text: SIMPLE ? 'नहीं गया? वापस डालें' : 'Mark not sent', onclick: () => markNotSent(m.id) })));
}

function renderToSend() {
  const { toSend, sent } = app.view;
  $('toSendCount').textContent = toSend.length ? `${toSend.length} to send` : '';
  $('toSend').replaceChildren(...toSend.map(toSendItem));
  $('sentCount').textContent = sent.length ? `(${sent.length})` : '';
  $('sentList').replaceChildren(...sent.map(sentItem));
  if (!SIMPLE) return;
  $('sendListBtn').textContent = `संदेश भेजें (${toSend.length})`;
  $('sendListBtn').classList.toggle('has-items', toSend.length > 0);
  $('sendPanelList').replaceChildren(...toSend.map(toSendItem));
  const recent = sent.slice(0, 5);
  $('sendPanelSentHead').hidden = !recent.length;
  $('sendPanelSent').replaceChildren(...recent.map(sentItem));
}

function toggleSendPanel(open = $('sendPanel').hidden) {
  $('sendPanel').hidden = !open;
  if (open) $('sendPanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function renderBill() {
  const select = $('billHome');
  if (!select.options.length) {
    for (const h of app.view.homes) select.append(el('option', { value: h.id, text: `${h.label} · ${h.name}` }));
  }
  $('billTotal').textContent = `All homes: ₹${app.view.billTotal.toLocaleString('en-IN')}`;
  if (!app.bills) app.bills = await api('/api/bills');
  const bill = app.bills.bills.find((b) => b.homeId === select.value);
  const home = homeById(select.value);
  if (!bill || !home) return;
  const rows = bill.days.map((d) => el('tr', { class: d.note === 'band' ? 'band' : d.note === 'extra' ? 'extra' : '' },
    el('td', { text: dateText(d.date) }),
    el('td', { class: 'num', text: d.liters === 0 ? '—' : qtyText(home, d.liters) }),
    el('td', { text: d.note })));
  const table = el('table', {},
    el('thead', {}, el('tr', {}, el('th', { text: 'Date' }), el('th', { class: 'num', text: 'Milk' }), el('th', { text: '' }))),
    el('tbody', {}, rows),
    el('tfoot', {}, el('tr', {}, el('td', { text: 'Total' }), el('td', { class: 'num', text: qtyText(home, bill.totalLiters) }),
      el('td', { text: `₹${bill.amount.toLocaleString('en-IN')}` }))));
  $('bill').replaceChildren(el('div', { class: 'bill-wrap' }, table));
}

function renderParked() {
  const parked = app.view.parked;
  $('parkedCard').hidden = !parked.length;
  $('parked').replaceChildren(...parked.map((p) => el('li', { text: `"${p.transcript}" (${p.kind.replace('_', ' ')})` })));
}

function applyState(view) {
  if (!view) return;
  app.view = view;
  app.bills = null;
  $('demoDate').value = view.today;
  renderRoute();
  renderToSend();
  renderQuestion();
  renderParked();
  renderBill();
  renderHomesCard();
  if (view.custom) cacheHomes();
}

async function post(path, body = {}) {
  const r = await api(path, body);
  applyState(r.state);
}

function renderChips() {
  $('chips').replaceChildren(...CHIPS.map((c) => el('button', {
    type: 'button', class: 'chip', lang: 'hi',
    onclick: () => send(c.text, c.source ?? 'chip', c.alternatives ? { alternatives: c.alternatives } : {}),
  }, c.label ?? c.text, el('span', { class: 'why', text: c.why }))));
}

// ---------- wiring ----------
function wire() {
  const btn = $('ptt');
  btn.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    btn.setPointerCapture?.(e.pointerId);
    down();
  });
  btn.addEventListener('pointerup', up);
  btn.addEventListener('pointercancel', up);
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
  btn.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.repeat) { e.preventDefault(); down(); } });
  btn.addEventListener('keyup', (e) => { if (e.key === 'Enter') up(); });

  const typing = () => ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'Space' || e.repeat || typing() || e.target.closest?.('button:not(#ptt)')) return;
    e.preventDefault();
    down();
  });
  window.addEventListener('keyup', (e) => {
    if (e.code !== 'Space' || typing() || e.target.closest?.('button:not(#ptt)')) return;
    e.preventDefault();
    up();
  });
  $('galatBtn').addEventListener('click', () => send('galat', 'chip'));
  $('sendListBtn').addEventListener('click', () => toggleSendPanel());
  $('sendPanelClose').addEventListener('click', () => {
    toggleSendPanel(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
  $('editHomes').addEventListener('click', openHomesForm);
  $('addHome').addEventListener('click', () => { $('homeRows').append(homeRow({ usual: 1, unit: 'liter', price: 60 })); $('homeRows').lastChild.querySelector('input').focus(); });
  $('cancelHomes').addEventListener('click', closeHomesForm);
  $('demoHomes').addEventListener('click', backToDemoHomes);
  $('homesForm').addEventListener('submit', saveHomes);
  $('tourBtn').addEventListener('click', () => startTour());

  $('typeForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('typeBox').value.trim();
    if (!text || app.busy) return; // keep the typed text while another request is in flight
    $('typeBox').value = '';
    send(text, 'text');
  });
  $('billHome').addEventListener('change', renderBill);
  $('demoDate').addEventListener('change', (e) => e.target.value && post('/api/demo/date', { date: e.target.value }));
  $('realDate').addEventListener('click', () => post('/api/demo/date', { date: 'real' }));
  $('reset').addEventListener('click', async () => {
    if (!window.confirm('Reset the demo to the starting data?')) return;
    await post('/api/demo/reset');
    $('replyBox').hidden = true;
    showTranscript('', false);
  });

}

/** The header picture stays hidden until its file loads, so a missing image never leaves a gap. */
function showHeroWhenLoaded() {
  const img = document.querySelector('#hero img');
  if (!img || SIMPLE) return;
  const show = () => { if (img.naturalWidth) $('hero').hidden = false; };
  if (img.complete) show();
  else img.addEventListener('load', show, { once: true });
}

async function init() {
  showHeroWhenLoaded();
  renderChips();
  wire();
  try {
    // A room link (/?room=name) puts several phones on one ledger, e.g. the milkman's and yours.
    const room = new URLSearchParams(location.search).get('room');
    if (room !== null) await api('/api/room', { room }, { allowError: true });
    app.status = await api('/api/status');
    chooseMode();
    renderStatus();
    applyState(await api('/api/state'));
    await restoreHomes();
  } catch {
    showBanner('slow');
  }
  checkMic();
  setPtt(app.mode === 'none' ? 'disabled' : 'idle');
  if (SIMPLE) keepScreenOn();
  else if (!tourSeen()) startTour();
  // The free host sleeps after ~15 idle minutes, which wipes in-memory ledgers. While a page is
  // open and visible, a light ping keeps it awake; on return, his homes are put back if needed.
  setInterval(() => { if (document.visibilityState === 'visible') fetch('/api/health').catch(() => {}); }, 4 * 60 * 1000);
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible') return;
    try {
      applyState(await api('/api/state'));
      await restoreHomes();
    } catch {
      // offline for a moment: the next action shows the "slow" banner if it persists
    }
  });
  // Voices load late in some browsers; check once they have had a moment.
  setTimeout(() => {
    const v = voiceStatus();
    if (!v && 'speechSynthesis' in window) showBanner('noVoice');
    $('status').append(el('li', { class: `pill ${v === 'hi-IN' ? 'ok' : 'warn'}`, text: `Voice: ${v ?? 'none'}` }));
  }, 1500);
}

// ---------- the milkman's own homes ----------
const homesKey = () => `dh_homes:${app.status?.ledger?.room ?? 'own'}`;

function cacheHomes() {
  api('/api/homes').then((r) => {
    try {
      if (r.custom) localStorage.setItem(homesKey(), JSON.stringify(r.rows));
    } catch {
      // private window: no copy kept
    }
  }).catch(() => {});
}

/** After a server restart the ledger is back to the demo homes: put his homes back from this browser. */
async function restoreHomes() {
  if (app.view?.custom) return;
  let rows = null;
  try {
    rows = JSON.parse(localStorage.getItem(homesKey()) ?? 'null');
  } catch {
    return;
  }
  if (!Array.isArray(rows) || !rows.length) return;
  const r = await api('/api/homes', { homes: rows }, { allowError: true });
  if (r.status === 200) {
    applyState(r.state);
    showBanner('homesRestored');
  }
}

function renderHomesCard() {
  const v = app.view;
  $('homesNote').textContent = v.custom ? `${v.homes.length} homes · his own` : `${v.homes.length} demo homes`;
  $('homesIntro').textContent = v.custom
    ? 'These are the milkman\'s own homes. He can say their numbers or names, in Hindi or English.'
    : 'Sample homes for the demo. For a field test, enter the milkman\'s real homes so he can talk about his own customers.';
}

function homeRow(r = {}) {
  const input = (name, props) => el('input', { name, value: r[name] ?? '', 'aria-label': props.label, ...props, label: undefined });
  const unit = el('select', { name: 'unit', 'aria-label': 'Unit' },
    el('option', { value: 'liter', text: 'liter' }), el('option', { value: 'packet', text: 'packet (½ L)' }));
  unit.value = r.unit === 'packet' ? 'packet' : 'liter';
  const row = el('div', { class: 'home-row' },
    input('place', { label: 'Place', placeholder: 'Flat 12', maxlength: 24 }),
    input('name', { label: 'Name', placeholder: 'Sharma ji', maxlength: 40 }),
    input('usual', { label: 'Usual a day', type: 'number', step: '0.25', min: '0', max: '40', inputmode: 'decimal' }),
    unit,
    input('price', { label: 'Price per unit in rupees', type: 'number', step: '1', min: '1', max: '1000', inputmode: 'numeric' }),
    el('button', { type: 'button', class: 'remove', 'aria-label': 'Remove this home', text: '×', onclick: () => row.remove() }),
    input('whatsapp', { label: "Family's WhatsApp number (optional)", type: 'tel', placeholder: 'WhatsApp (optional): 98765 43210', maxlength: 24, inputmode: 'tel', autocomplete: 'off' }));
  return row;
}

async function openHomesForm() {
  const r = await api('/api/homes');
  app.homesOpened = r.rows;
  $('homeRows').replaceChildren(...r.rows.map(homeRow));
  $('homesError').hidden = true;
  $('homesForm').hidden = false;
  $('editHomes').hidden = true;
}

function closeHomesForm() {
  $('homesForm').hidden = true;
  $('editHomes').hidden = false;
}

async function saveHomes(e) {
  e.preventDefault();
  const rows = [...$('homeRows').children].map((row) => {
    const v = (n) => row.querySelector(`[name="${n}"]`).value.trim();
    return { place: v('place'), name: v('name'), usual: v('usual') === '' ? 1 : Number(v('usual')), unit: v('unit'), price: v('price') === '' ? 60 : Number(v('price')), whatsapp: v('whatsapp') };
  });
  for (const row of $('homeRows').children) row.classList.remove('bad');
  // Only WhatsApp numbers changed: the server keeps every entry. Anything else starts a fresh ledger, so ask.
  const shape = (list) => JSON.stringify((list ?? []).map((x) => [String(x.place ?? '').trim(), String(x.name ?? '').trim(), Number(x.usual), x.unit, Number(x.price)]));
  if (shape(rows) !== shape(app.homesOpened)
    && !window.confirm("Saving these homes starts a fresh ledger. The sample month and today's entries will be cleared. Save anyway?")) return;
  const r = await api('/api/homes', { homes: rows }, { allowError: true });
  if (r.status !== 200) {
    $('homesError').textContent = r.message ?? 'Could not save the homes.';
    $('homesError').hidden = false;
    // r.row counts only the filled-in rows; mark the matching one
    const filled = [...$('homeRows').children].filter((row) => row.querySelector('[name="place"]').value.trim() || row.querySelector('[name="name"]').value.trim());
    filled[(r.row ?? 0) - 1]?.classList.add('bad');
    return;
  }
  applyState(r.state);
  closeHomesForm();
  if (r.kept) showReply({ roman: 'Number save ho gaye.', deva: 'नंबर सेव हो गए।' }, 'Saved the WhatsApp numbers. Every entry is kept.');
  else showReply({ roman: 'Ghar save ho gaye.', deva: 'घर सेव हो गए।' }, `Saved ${r.state.homes.length} homes. The milkman can now say their numbers or names.`);
}

async function backToDemoHomes() {
  if (!window.confirm('Go back to the 10 demo homes? His homes and entries in this ledger are removed.')) return;
  const r = await api('/api/homes', { homes: null });
  try {
    localStorage.removeItem(homesKey());
  } catch {
    // nothing kept
  }
  applyState(r.state);
  closeHomesForm();
}

// ---------- the milkman's view: keep the screen on while the page is open ----------
async function keepScreenOn() {
  if (!('wakeLock' in navigator)) return;
  const lock = async () => {
    try {
      await navigator.wakeLock.request('screen');
    } catch {
      // battery saver or an old browser: the screen may still turn off
    }
  };
  await lock();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') lock(); });
}

// ---------- onboarding tour for judges (skippable, shown once, reopened from the header) ----------
const TOUR = [
  { title: 'Welcome to Doodh Hisaab',
    text: "A doorstep milkman keeps his customer ledger by voice. He says a change at the door, and it's saved and read back in his ear. At home he checks the day's messages and sends each family theirs on WhatsApp. 4 short steps. Skip any time." },
  { sel: '.talk-card', title: 'Speak',
    text: 'Tap the big button, say a change, tap again. Hindi, Hinglish or simple English all work, like "Flat 12, aaj do liter" or "Flat 12 two liters today". It reads back what it saved, always in Hinglish. Say "galat" to undo. Open "How it read your sentence" to see why.' },
  { sel: '#chips', card: true, title: 'No mic? Tap these',
    text: 'Each line goes through the same path as the mic. Try the hard ones too: two Gupta families, "kal" (yesterday or tomorrow?), and a noisy "12 or 21". It asks instead of guessing.' },
  { sel: '#toSend', card: true, title: 'To send on WhatsApp',
    text: 'Nothing reaches a family by itself. Each home that changed gets one short message here. At home he reads them, fixes anything misheard, then taps "Send on WhatsApp", and WhatsApp opens with the text filled in. "Open the milkman\'s simple view" at the bottom shows his Hindi screen.' },
];

function tourSeen() {
  try {
    return localStorage.getItem('dh_tour_done') === '1';
  } catch {
    return false;
  }
}

let tourAt = -1;
function startTour() {
  tourAt = 0;
  $('tour').hidden = false;
  document.body.classList.add('touring');
  showTourStep();
}

function endTour() {
  document.querySelector('.tour-focus')?.classList.remove('tour-focus');
  $('tour').hidden = true;
  document.body.classList.remove('touring');
  tourAt = -1;
  try {
    localStorage.setItem('dh_tour_done', '1');
  } catch {
    // private window: the tour may show again next time
  }
}

function showTourStep() {
  const step = TOUR[tourAt];
  document.querySelector('.tour-focus')?.classList.remove('tour-focus');
  $('tourStep').textContent = `${tourAt + 1} of ${TOUR.length}`;
  $('tourTitle').textContent = step.title;
  $('tourText').textContent = step.text;
  $('tourBack').hidden = tourAt === 0;
  $('tourNext').textContent = tourAt === TOUR.length - 1 ? 'Done' : 'Next';
  let target = step.sel ? document.querySelector(step.sel) : null;
  if (target && step.card) target = target.closest('.card') ?? target;
  if (target) {
    target.classList.add('tour-focus');
    // Near the top of the screen, so the tour card at the bottom doesn't cover it.
    window.scrollTo({ top: target.getBoundingClientRect().top + window.scrollY - 16, behavior: 'smooth' });
  } else window.scrollTo({ top: 0, behavior: 'smooth' });
}

$('tourNext').addEventListener('click', () => {
  if (tourAt >= TOUR.length - 1) return endTour();
  tourAt += 1;
  showTourStep();
});
$('tourBack').addEventListener('click', () => {
  tourAt = Math.max(0, tourAt - 1);
  showTourStep();
});
$('tourSkip').addEventListener('click', endTour);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && tourAt >= 0) endTour(); });

init();
