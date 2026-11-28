// Month bill: day by day from the 1st to "today", priced per liter or per packet.
import { activeEvents, quantityOn, usualOn } from './ledger.js';
import { eachDay, monthStart, shortDate } from './dates.js';
import { rupees, litersText } from './numbers.js';

function amountFor(home, liters) {
  if (home.priceUnit === 'packet') return (liters / (home.packetLiters ?? 0.5)) * home.price;
  return liters * home.price;
}

/** Quantity in the unit the family knows: "2 packet" or "1.5 L". */
export function unitText(home, liters) {
  if (home.unit === 'packet') return `${litersText(liters / (home.packetLiters ?? 0.5))} packet`;
  return `${litersText(liters)} L`;
}

export function homeBill(state, home, from, to) {
  const events = activeEvents(state, home.id);
  const days = eachDay(from, to).map((date) => {
    const liters = quantityOn(home, events, date);
    const usual = usualOn(home, events, date);
    const note = liters === 0 && usual > 0 ? 'band' : liters > usual ? 'extra' : liters < usual ? 'kam' : '';
    return { date, liters, usual, note };
  });
  const totalLiters = days.reduce((s, d) => s + d.liters, 0);
  const amount = Math.round(days.reduce((s, d) => s + amountFor(home, d.liters), 0));
  return { homeId: home.id, from, to, days, totalLiters: Math.round(totalLiters * 100) / 100, amount };
}

/** Bills for every home for the month so far. */
export function monthBills(state, today) {
  const from = monthStart(today);
  const bills = state.homes.map((h) => homeBill(state, h, from, today));
  return { from, to: today, bills, total: bills.reduce((s, b) => s + b.amount, 0) };
}

/** The bill's WhatsApp text: runs of identical days are compressed ("1–14 Nov: 1 L roz"). */
export function billMessage(home, bill) {
  const lines = [];
  let run = null;
  const flush = () => {
    if (!run) return;
    const a = shortDate(run.start).roman;
    const b = shortDate(run.end).roman;
    const sameMonth = run.start.slice(0, 7) === run.end.slice(0, 7);
    const when = run.start === run.end ? a : `${sameMonth ? a.split(' ')[0] : a}–${b}`;
    const what = run.liters === 0 ? 'band' : `${unitText(home, run.liters)}${run.start === run.end ? '' : ' roz'}`;
    lines.push(`${when}: ${what}${run.note && run.liters !== 0 ? ` (${run.note})` : ''}`);
  };
  for (const d of bill.days) {
    if (run && run.liters === d.liters && run.note === d.note) run.end = d.date;
    else {
      flush();
      run = { start: d.date, end: d.date, liters: d.liters, note: d.note };
    }
  }
  flush();
  const rate = home.priceUnit === 'packet' ? `₹${home.price}/packet` : `₹${home.price}/L`;
  return [
    `Namaste ${home.name}. ${home.label} ka bill, ${shortDate(bill.from).roman}–${shortDate(bill.to).roman}:`,
    ...lines,
    `Kul ${unitText(home, bill.totalLiters)} × ${rate} = ₹${rupees(bill.amount)}`,
    'Galat ho to reply kijiye. — Doodh Hisaab',
  ].join('\n');
}
