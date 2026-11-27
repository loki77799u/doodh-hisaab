// The ledger is a list of events. A day's quantity is found by replaying the events that cover it,
// oldest first: set replaces, add stacks (kam subtracts), skip zeroes, resume goes back to the usual.
import { covers } from './dates.js';

export function activeEvents(state, homeId) {
  return state.events
    .filter((e) => e.homeId === homeId && !e.undoneAt)
    .sort((a, b) => a.seq - b.seq);
}

/** The usual daily quantity on a date: the latest open-ended "set" (e.g. "kal se roz dedh liter"), else the home's usual. */
export function usualOn(home, events, date) {
  let usual = home.usual;
  for (const e of events) {
    if (e.mode === 'set' && e.to === null && e.from <= date) usual = e.liters;
  }
  return usual;
}

/** Liters delivered (or due) at a home on a date. */
export function quantityOn(home, events, date) {
  let q = home.usual;
  for (const e of events) {
    if (!covers(e.from, e.to, date)) continue;
    if (e.mode === 'set') q = e.liters;
    else if (e.mode === 'add') q = Math.max(0, q + e.liters);
    else if (e.mode === 'skip') q = 0;
    else if (e.mode === 'resume') q = usualOn(home, events, date);
  }
  return Math.round(q * 100) / 100;
}

export function quantityFor(state, homeId, date) {
  const home = state.homes.find((h) => h.id === homeId);
  return quantityOn(home, activeEvents(state, homeId), date);
}

/** One line per home for a date: liters, usual, and whether it is skipped or changed. */
export function daySheet(state, date) {
  return state.homes.map((home) => {
    const events = activeEvents(state, home.id);
    const liters = quantityOn(home, events, date);
    const usual = usualOn(home, events, date);
    const status = liters === 0 ? 'skip' : liters === usual ? 'usual' : liters > usual ? 'extra' : 'less';
    return { homeId: home.id, liters, usual, status };
  });
}

/** "Aaj kaun band hai?": homes skipped today, in route order, and the total milk needed. */
export function morningList(state, today) {
  const sheet = daySheet(state, today);
  const off = sheet.filter((r) => r.liters === 0).map((r) => state.homes.find((h) => h.id === r.homeId));
  const total = sheet.reduce((sum, r) => sum + r.liters, 0);
  return { off, total: Math.round(total * 100) / 100 };
}
