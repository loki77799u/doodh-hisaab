// Dates are plain "YYYY-MM-DD" strings in India time. Nothing here depends on the server's time zone:
// at 5 am IST it is still the previous day in UTC, which is exactly when a milkman starts his route.

const IST = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function todayIST(now = new Date()) {
  return IST.format(now);
}

/** The ledger's "today": the pinned demo date, or the real IST date when demoDate is "real". */
export function resolveToday(demoDate, now = new Date()) {
  return !demoDate || demoDate === 'real' ? todayIST(now) : demoDate;
}

const toUTC = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};
const fromUTC = (ms) => new Date(ms).toISOString().slice(0, 10);

export function addDays(iso, n) {
  return fromUTC(toUTC(iso) + n * 86400000);
}

/** Whole days from a to b (b − a). */
export function diffDays(a, b) {
  return Math.round((toUTC(b) - toUTC(a)) / 86400000);
}

export function isISODate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && fromUTC(toUTC(s)) === s;
}

export function monthStart(iso) {
  return `${iso.slice(0, 8)}01`;
}

export function eachDay(from, to) {
  const days = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  return days;
}

/** True when a date falls inside [from, to]; to = null means open-ended. */
export function covers(from, to, date) {
  return from <= date && (to === null || date <= to);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_DEVA = ['जनवरी', 'फरवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर',
  'अक्टूबर', 'नवंबर', 'दिसंबर'];

/** "27 Nov" and "27 नवंबर". */
export function shortDate(iso) {
  const [, m, d] = iso.split('-').map(Number);
  return { roman: `${d} ${MONTHS[m - 1]}`, deva: `${d} ${MONTHS_DEVA[m - 1]}` };
}

/** How a date is said back: "aaj" for today, "kal" only for tomorrow, otherwise "27 Nov". */
export function spokenDate(iso, today) {
  const diff = diffDays(today, iso);
  if (diff === 0) return { roman: 'aaj', deva: 'आज' };
  if (diff === 1) return { roman: 'kal', deva: 'कल' };
  return shortDate(iso);
}
