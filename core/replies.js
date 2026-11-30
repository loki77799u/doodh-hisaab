// Everything the app says, in Roman Hinglish (on screen) and Devanagari (for the hi-IN voice).
// Read-backs for saved entries stay at 8 words or fewer and always repeat home, amount and date.
import { spokenDate, shortDate, diffDays } from './dates.js';
import { quantityWords, countWords, rupees, capitalize } from './numbers.js';

const r = (roman, deva) => ({ roman, deva });
const join = (...parts) => r(parts.map((p) => p.roman).filter(Boolean).join(' '), parts.map((p) => p.deva).filter(Boolean).join(' '));

const LIKH_LIYA = r('Likh liya.', 'लिख लिया।');
const UNIT_WORD = { liter: r('liter', 'लीटर'), packet: r('packet', 'पैकेट') };

function label(home, punct = ',') {
  return r(`${home.spoken.roman}${punct}`, `${home.spoken.deva}${punct}`);
}

function amount(value, unit) {
  return join(quantityWords(value), UNIT_WORD[unit] ?? UNIT_WORD.liter);
}

/** Read-back after a save. `finalLiters` is the day's resulting quantity (used for "kam"). */
export function entryReply(event, home, today, { qty, finalLiters }) {
  const when = spokenDate(event.from, today);
  const unit = qty?.unit ?? 'liter';
  const perUnit = unit === 'packet' ? (home.packetLiters ?? 0.5) : 1;
  const done = (...parts) => join(label(home), ...parts);

  if (event.mode === 'skip') {
    if (event.to === null) return done(when, r('se band.', 'से बंद।'), LIKH_LIYA);
    const days = diffDays(event.from, event.to) + 1;
    if (days === 1) return done(when, r('band.', 'बंद।'), LIKH_LIYA);
    return done(when, r('se', 'से'), countWords(days), r('din band.', 'दिन बंद।'));
  }
  if (event.mode === 'resume') return done(when, r('se chalu.', 'से चालू।'), LIKH_LIYA);
  if (event.mode === 'add' && event.liters > 0) {
    const whenPart = diffDays(today, event.from) === 0 ? r('', '') : when;
    return done(whenPart, amount(qty.value, unit), r('extra.', 'एक्स्ट्रा।'), LIKH_LIYA);
  }
  // "kam" that takes the day to nothing is a day off, not "0 liter" (R-09).
  if (event.mode === 'add' && finalLiters <= 0) return done(when, r('band.', 'बंद।'), LIKH_LIYA);
  // set, or "kam" (negative add): say the amount the family will actually get.
  const value = event.mode === 'add' ? finalLiters / perUnit : qty.value;
  if (event.to === null) return done(when, r('se roz', 'से रोज़'), dot(amount(value, unit)));
  return done(when, dot(amount(value, unit)), LIKH_LIYA);
}

function dot(p) {
  return r(`${p.roman}.`, `${p.deva}।`);
}

/** "Flat 12 ya 21?" · "Kaunse Gupta ji: B-wing ya 7 number?" · "Flat 12? Haan ya nahi?" */
export function whichHomeQuestion(homes, optionIds) {
  const opts = optionIds.map((id) => homes.find((h) => h.id === id));
  if (opts.length === 1) return r(`${opts[0].spoken.roman}? Haan ya nahi?`, `${opts[0].spoken.deva}? हां या नहीं?`);
  return r(`${whichHomePrefix(opts).roman}${whichHomeOptions(opts).roman}`, `${whichHomePrefix(opts).deva}${whichHomeOptions(opts).deva}`);
}

function whichHomePrefix(opts) {
  if (opts[0].name === opts[1].name && opts[0].qualifier && opts[1].qualifier) {
    const deva = opts[0].names.find((n) => /[^\x00-\x7F]/.test(n));
    return r(`Kaunse ${opts[0].name}: `, deva ? `कौन से ${deva} जी: ` : `कौन से ${opts[0].name}: `);
  }
  return r('', '');
}

function whichHomeOptions(opts) {
  const [a, b] = opts;
  if (a.name === b.name && a.qualifier && b.qualifier) {
    return r(`${a.qualifier.roman} ya ${b.qualifier.roman}?`, `${a.qualifier.deva} या ${b.qualifier.deva}?`);
  }
  if (a.label.startsWith('Flat ') && b.label.startsWith('Flat ')) {
    return r(`${a.label} ya ${b.number.num}?`, `${a.spoken.deva} या ${b.number.num}?`);
  }
  return r(`${a.spoken.roman} ya ${b.spoken.roman}?`, `${a.spoken.deva} या ${b.spoken.deva}?`);
}

/** The short form used when asking again: "Phir se boliye: B-wing ya 7 number?" */
export function reask(kind, homes, pending) {
  const pre = r('Phir se boliye:', 'फिर से बोलिए:');
  if (kind === 'which_home') {
    const opts = pending.options.map((id) => homes.find((h) => h.id === id));
    if (opts.length === 1) return join(pre, r('haan ya nahi?', 'हां या नहीं?'));
    return join(pre, whichHomeOptions(opts));
  }
  if (kind === 'which_kal') return join(pre, r('aane wala ya beeta hua?', 'आने वाला या बीता हुआ?'));
  return join(pre, r('haan ya nahi?', 'हां या नहीं?'));
}

export function whichKalQuestion(magnitude) {
  return magnitude === 2
    ? r('Aane wala parson ya beeta hua parson?', 'आने वाला परसों या बीता हुआ परसों?')
    : r('Aane wala kal ya beeta hua kal?', 'आने वाला कल या बीता हुआ कल?');
}

/** "Das liter? Pakka?" — in packets for a packet home: "Barah packet? Pakka?" (R-05). */
export function confirmLargeQuestion(draft) {
  const packets = draft.qty?.unit === 'packet';
  const w = quantityWords(packets ? draft.qty.value : draft.liters);
  const unit = packets ? UNIT_WORD.packet : UNIT_WORD.liter;
  return r(`${capitalize(w.roman)} ${unit.roman}? Pakka?`, `${w.deva} ${unit.deva}? पक्का?`);
}

export function confirmLlmQuestion(home, draft, today) {
  const read = entryReply(draft, home, today, { qty: draft.qty, finalLiters: draft.liters });
  const strip = (s) => s.replace(/\s*(Likh liya\.|लिख लिया।)$/, '').replace(/[.।]$/, '');
  return r(`${strip(read.roman)}? Sahi hai?`, `${strip(read.deva)}? सही है?`);
}

export function morningReply(list) {
  const total = quantityWords(list.total);
  const totalPart = list.total > 0
    ? r(`Kul ${total.roman} liter.`, `कुल ${total.deva} लीटर।`)
    : r('Aaj koi doodh nahi.', 'आज कोई दूध नहीं।');
  if (!list.off.length) return join(r('Aaj koi ghar band nahi.', 'आज कोई घर बंद नहीं।'), totalPart);
  const n = countWords(list.off.length);
  const names = r(list.off.map((h) => h.spoken.roman).join(', '), list.off.map((h) => h.spoken.deva).join(', '));
  return join(
    r(`Aaj ${n.roman} ghar band: ${names.roman}.`, `आज ${n.deva} घर बंद: ${names.deva}।`),
    totalPart,
  );
}

/** "Sharma ji ko kitna doodh dena hai aaj?" → "Flat 12: aaj do liter." (read-only) */
export function homeTodayReply(home, liters, date, today) {
  const when = spokenDate(date, today);
  if (liters === 0) return join(label(home, ':'), when, r('band.', 'बंद।'));
  const packet = home.unit === 'packet';
  const value = packet ? liters / (home.packetLiters ?? 0.5) : liters;
  return join(label(home, ':'), when, dot(amount(value, packet ? 'packet' : 'liter')));
}

/** "Sharma ji ka bill kitna bana?" → that home's month so far. Nothing goes on the To send list. */
export function homeBillReply(home, bill) {
  const liters = quantityWords(bill.totalLiters);
  return join(label(home, ':'), r(
    `is mahine ab tak ${liters.roman} liter, ${rupees(bill.amount)} rupaye.`,
    `इस महीने अब तक ${liters.deva} लीटर, ${rupees(bill.amount)} रुपये।`,
  ));
}

/** The bills are only prepared: he sends each one himself from the "To send" list. */
export function billQuestion(count, total) {
  const n = countWords(count);
  return r(
    `${capitalize(n.roman)} ghar ke bill, kul ${rupees(total)} rupaye. Bhejne ke liye taiyaar karun?`,
    `${n.deva} घर के बिल, कुल ${rupees(total)} रुपये। भेजने के लिए तैयार करूं?`,
  );
}

export function billsQueued(count) {
  if (count === 0) return r('Yeh bill pehle hi bhej diye.', 'ये बिल पहले ही भेज दिए।');
  const n = countWords(count);
  return r(`${capitalize(n.roman)} bill bhejne ki list mein.`, `${n.deva} बिल भेजने की लिस्ट में।`);
}

export function alreadyRunning(home) {
  return r(`${home.spoken.roman} pehle se chalu hai.`, `${home.spoken.deva} पहले से चालू है।`);
}

/** "Kam kar do" for a home that is off that day: nothing to take away, so nothing is saved or sent. */
export function alreadyOff(home) {
  return r(`${home.spoken.roman} pehle se band hai.`, `${home.spoken.deva} पहले से बंद है।`);
}

export function unknownHome(mention) {
  const m = mention?.roman ?? 'Yeh ghar';
  return r(`${m} list mein nahi hai.`, `${m} लिस्ट में नहीं है।`);
}

export function noChange(home) {
  return r(`${home.spoken.roman}: kya likhun? Jaise: aaj do liter.`, `${home.spoken.deva}: क्या लिखूं? जैसे: आज दो लीटर।`);
}

export const FIXED = {
  undone: r('Pichhli entry hata di.', 'पिछली एंट्री हटा दी।'),
  // The entry had already gone to the family, so a correction is waiting on the "To send" list.
  undoneAfterSend: r('Pichhli entry hata di. Sudhaar bhejiye.', 'पिछली एंट्री हटा दी। सुधार भेजिए।'),
  nothingToUndo: r('Hatane ke liye koi entry nahi.', 'हटाने के लिए कोई एंट्री नहीं।'),
  alreadyUndone: r('Aakhri entry hat chuki. Ab sahi entry boliye.', 'आख़िरी एंट्री हट चुकी। अब सही एंट्री बोलिए।'),
  notUnderstood: r('Samjha nahi. Aise boliye: Flat 12, aaj do liter.', 'समझा नहीं। ऐसे बोलिए: फ्लैट 12, आज दो लीटर।'),
  empty: r('Awaaz saaf nahi aayi. Mic paas rakhkar phir boliye.', 'आवाज़ साफ़ नहीं आई। माइक पास रखकर फिर बोलिए।'),
  // A question about a home that matched two homes: no question is opened, he asks again.
  whichHomeForQuery: r('Kaunsa ghar? Flat number ke saath phir puchhiye.', 'कौन सा घर? फ्लैट नंबर के साथ फिर पूछिए।'),
  noHome: r('Kaunsa ghar? Aise boliye: Flat 12, aaj do liter.', 'कौन सा घर? ऐसे बोलिए: फ्लैट 12, आज दो लीटर।'),
  badQuantity: r('Itna nahi likh sakta. Jaise boliye: dedh liter.', 'इतना नहीं लिख सकता। जैसे बोलिए: डेढ़ लीटर।'),
  dateOutOfRange: r('Yeh tareekh bahut door hai.', 'यह तारीख बहुत दूर है।'),
  cancelled: r('Theek hai, chhod diya.', 'ठीक है, छोड़ दिया।'),
  parked: r('Theek hai, baad mein poochhunga.', 'ठीक है, बाद में पूछूंगा।'),
  notSaved: r('Theek hai, nahi likha.', 'ठीक है, नहीं लिखा।'),
  billNotSent: r('Theek hai, abhi nahi banaya.', 'ठीक है, अभी नहीं बनाया।'),
};
