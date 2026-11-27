// The conversation: questions, answers, saving, undo, the family outbox and alerts.
// Pure state changes on a plain object, so every step can be tested without a server or a mic.
import { parseUtterance, parseAnswer, completeDraft, nextNeed } from './parser.js';
import { quantityFor, morningList } from './ledger.js';
import { monthBills, billMessage, unitText } from './bill.js';
import { addDays, shortDate } from './dates.js';
import * as say from './replies.js';

const homeById = (state, id) => state.homes.find((h) => h.id === id);

/** Marks queued family messages as sent once their undo window has passed. */
export function tickOutbox(state, now) {
  for (const m of state.outbox) if (m.status === 'queued' && m.sendAt <= now) m.status = 'sent';
}

function nextId(state, prefix) {
  state.seq += 1;
  return { id: `${prefix}-${state.seq}`, seq: state.seq };
}

function familyText(home, event, state) {
  const d = (iso) => shortDate(iso).roman;
  const qty = (l) => unitText(home, l).replace(' L', ' liter');
  let body;
  if (event.mode === 'skip') {
    body = event.to === null ? `${d(event.from)} se doodh band.`
      : event.to === event.from ? `${d(event.from)}: doodh band.` : `${d(event.from)} se ${d(event.to)} tak doodh band.`;
  } else if (event.mode === 'resume') {
    body = `${d(event.from)} se doodh phir se chalu: roz ${qty(quantityFor(state, home.id, event.from))}.`;
  } else if (event.mode === 'add') {
    const liters = quantityFor(state, home.id, event.from);
    const total = qty(liters);
    body = event.liters > 0 ? `${d(event.from)}: ${qty(event.liters)} extra (kul ${total}).`
      : liters <= 0 ? `${d(event.from)}: doodh band.` : `${d(event.from)}: ${total}.`;
  } else {
    body = event.to === null ? `${d(event.from)} se roz ${qty(event.liters)}.` : `${d(event.from)}: ${qty(event.liters)}.`;
  }
  return `Namaste ${home.name}. ${home.label}, ${body} Galat ho to 'galat' likhiye. — Doodh Hisaab`;
}

function queueMessage(state, home, fields, now, delayMs) {
  const { id } = nextId(state, 'm');
  const msg = { id, homeId: home.id, to: `${home.name} (${home.phone})`, createdAt: now, sendAt: now + delayMs,
    status: delayMs > 0 ? 'queued' : 'sent', familyReply: null, ...fields };
  state.outbox.push(msg);
  return msg;
}

function save(state, draft, ctx) {
  const home = homeById(state, draft.home);
  if (draft.mode === 'resume') {
    // "Phir se chalu" ends any skip that is on now or still ahead; with none, there is nothing to do.
    const mine = state.events.filter((e) => e.homeId === home.id && !e.undoneAt);
    const skipAhead = mine.some((e) => e.mode === 'skip' && (e.to === null || e.to >= draft.from)
      && !mine.some((r) => r.mode === 'resume' && r.seq > e.seq && r.from <= (e.from > draft.from ? e.from : draft.from)));
    if (!skipAhead) return { reply: say.alreadyRunning(home), saved: null };
  }
  const { id, seq } = nextId(state, 'e');
  const event = {
    id, seq, homeId: home.id, mode: draft.mode,
    liters: draft.mode === 'set' || draft.mode === 'add' ? draft.liters : null,
    from: draft.from, to: draft.to, createdAt: ctx.now, source: draft.inputSource ?? 'text',
    transcript: draft.transcript, undoneAt: null, family: null,
  };
  state.events.push(event);
  state.dialog.lastEventId = id;
  queueMessage(state, home, { kind: 'change', eventId: id, text: familyText(home, event, state) }, ctx.now, ctx.undoWindowMs);
  const reply = say.entryReply(event, home, ctx.today, { qty: draft.qty, finalLiters: quantityFor(state, home.id, event.from) });
  return { reply, saved: event };
}

function ask(state, kind, draft) {
  state.dialog.pending = { kind, draft, options: draft.options ?? [], attempts: 0 };
  if (kind === 'which_home') return say.whichHomeQuestion(state.homes, draft.options);
  if (kind === 'which_kal') return say.whichKalQuestion(draft.dateSpec.magnitude);
  if (kind === 'confirm_large') return say.confirmLargeQuestion(draft);
  if (kind === 'confirm_llm') return say.confirmLlmQuestion(homeById(state, draft.home), draft, draftToday(draft));
  throw new Error(`unknown question ${kind}`);
}

const draftToday = (draft) => draft.today;

function problemReply(state, draft) {
  switch (draft.problem) {
    case 'unknown_home': return say.unknownHome(draft.mention);
    case 'no_home': return say.FIXED.noHome;
    case 'no_change': return say.noChange(homeById(state, draft.home) ?? state.homes[0]);
    case 'bad_quantity': return say.FIXED.badQuantity;
    case 'date_out_of_range': return say.FIXED.dateOutOfRange;
    default: return say.FIXED.notUnderstood;
  }
}

/** Saves the draft, or asks for whatever is still missing. */
function advance(state, draft, ctx) {
  completeDraft(draft, state.homes, ctx.today);
  if (draft.problem) return { reply: problemReply(state, draft) };
  const need = nextNeed(draft);
  if (need) return { reply: ask(state, need, draft), asked: need };
  return save(state, draft, ctx);
}

function park(state, pending, ctx) {
  state.dialog.parked.push({ kind: pending.kind, transcript: pending.draft?.transcript ?? '', at: ctx.now });
}

function undo(state, ctx) {
  const ev = state.events.find((e) => e.id === state.dialog.lastEventId && !e.undoneAt);
  if (!ev) return { reply: say.FIXED.nothingToUndo };
  ev.undoneAt = ctx.now;
  state.dialog.lastEventId = null;
  const home = homeById(state, ev.homeId);
  const msg = state.outbox.find((m) => m.eventId === ev.id && m.kind === 'change');
  if (msg && msg.status === 'queued') {
    msg.status = 'dropped';
    return { reply: say.FIXED.undone, undone: ev };
  }
  const now = unitText(home, quantityFor(state, home.id, ev.from)).replace(' L', ' liter');
  queueMessage(state, home, {
    kind: 'correction', eventId: ev.id,
    text: `Maaf kijiye ${home.name}, ${home.label} ki pichhli entry galat thi, hata di. ${shortDate(ev.from).roman}: ${now}. — Doodh Hisaab`,
  }, ctx.now, 0);
  return { reply: say.FIXED.undoneAfterSend, undone: ev };
}

function sendBills(state, ctx) {
  const { bills } = monthBills(state, ctx.today);
  for (const bill of bills) {
    const home = homeById(state, bill.homeId);
    queueMessage(state, home, { kind: 'bill', eventId: null, text: billMessage(home, bill), amount: bill.amount }, ctx.now, 0);
  }
  return { reply: say.billSent(bills.length) };
}

function handleParse(state, parse, input, ctx) {
  parse.today = ctx.today;
  parse.inputSource = input.source ?? 'text';
  if (input.via === 'llm') parse.source = 'llm';
  switch (parse.intent) {
    case 'empty':
      return { reply: say.FIXED.empty };
    case 'unknown':
      return { reply: say.FIXED.notUnderstood };
    case 'undo':
      return undo(state, ctx);
    case 'morning_list':
      return { reply: say.morningReply(morningList(state, ctx.today)) };
    case 'month_bill': {
      const { bills, total } = monthBills(state, ctx.today);
      state.dialog.pending = { kind: 'confirm_bill', draft: { transcript: parse.transcript }, options: [], attempts: 0 };
      return { reply: say.billQuestion(bills.length, total), asked: 'confirm_bill' };
    }
    default:
      if (parse.problem) return { reply: problemReply(state, parse) };
      return advance(state, parse, ctx);
  }
}

function handleAnswer(state, input, ctx) {
  const p = state.dialog.pending;
  const ans = parseAnswer(input.text ?? '', p, { homes: state.homes, today: ctx.today });
  const draft = p.draft;
  const clear = () => { state.dialog.pending = null; };

  switch (ans.kind) {
    case 'cancel':
      clear();
      return { reply: say.FIXED.cancelled };
    case 'new_entry':
      park(state, p, ctx);
      clear();
      return handleParse(state, parseUtterance(input, { homes: state.homes, today: ctx.today }), input, ctx);
    case 'select':
      clear();
      draft.home = ans.home;
      return advance(state, draft, ctx);
    case 'kal':
      clear();
      draft.dateSpec.offset = ans.direction * draft.dateSpec.magnitude;
      draft.from = null;
      return advance(state, draft, ctx);
    case 'qty':
      clear();
      draft.qtyRaw = ans.qty;
      draft.largeOk = false;
      return advance(state, draft, ctx);
    case 'yes':
      clear();
      if (p.kind === 'confirm_bill') return sendBills(state, ctx);
      if (p.kind === 'confirm_large') draft.largeOk = true;
      if (p.kind === 'confirm_llm') draft.llmOk = true;
      return advance(state, draft, ctx);
    case 'no':
      clear();
      if (p.kind === 'confirm_bill') return { reply: say.FIXED.billNotSent };
      if (p.kind === 'which_home') return { reply: say.FIXED.cancelled };
      return { reply: say.FIXED.notSaved };
    default: {
      p.attempts += 1;
      if (p.attempts >= 2) {
        park(state, p, ctx);
        clear();
        return { reply: say.FIXED.parked };
      }
      return { reply: say.reask(p.kind, state.homes, p), asked: p.kind };
    }
  }
}

/**
 * One utterance in, one reply out. `input`: {text, alternatives?, confidence?, source?, via?}.
 * `ctx`: {today, now, undoWindowMs}. Returns {reply:{roman, deva}, parse?, saved?, asked?}.
 */
export function handleUtterance(state, input, ctx) {
  tickOutbox(state, ctx.now);
  const text = (input.text ?? input.alternatives?.[0]?.text ?? '').trim();
  const entry = { at: ctx.now, text, source: input.source ?? 'text', via: input.via ?? null };
  let result;
  if (state.dialog.pending) {
    result = handleAnswer(state, { ...input, text }, ctx);
  } else {
    const parse = parseUtterance({ ...input, text }, { homes: state.homes, today: ctx.today });
    result = { parse, ...handleParse(state, parse, input, ctx) };
  }
  entry.reply = result.reply.roman;
  state.log.push(entry);
  if (state.log.length > 500) state.log.splice(0, state.log.length - 500);
  return result;
}

/** The simulated family taps "sahi" or "galat" on a message. "galat" queues an alert for the milkman. */
export function familyReply(state, messageId, reply, ctx) {
  const msg = state.outbox.find((m) => m.id === messageId);
  if (!msg || !['sahi', 'galat'].includes(reply)) return null;
  tickOutbox(state, ctx.now);
  msg.familyReply = reply;
  if (msg.status === 'queued') msg.status = 'sent';
  const ev = msg.eventId && state.events.find((e) => e.id === msg.eventId);
  if (ev) ev.family = reply;
  if (reply === 'galat' && ev && msg.kind === 'change') {
    const home = homeById(state, ev.homeId);
    const alert = say.galatAlert(home, ev.from, ctx.today);
    state.dialog.alerts.push({ id: `a-${msg.id}`, homeId: home.id, eventId: ev.id, ...alert });
  }
  return msg;
}

/** Called when the milkman presses the button: the oldest unheard alert, spoken before he talks. */
export function takeAlert(state) {
  return state.dialog.alerts.shift() ?? null;
}

/** "Send now" in the demo: skip the rest of the undo window for one message. */
export function sendNow(state, messageId, ctx) {
  const msg = state.outbox.find((m) => m.id === messageId);
  if (msg && msg.status === 'queued') {
    msg.status = 'sent';
    msg.sendAt = ctx.now;
  }
  return msg ?? null;
}

/** Today's sheet for the screen: quantity per home, and whether it changed. */
export function todayView(state, today) {
  return state.homes.map((h) => {
    const liters = quantityFor(state, h.id, today);
    const tomorrow = quantityFor(state, h.id, addDays(today, 1));
    return { id: h.id, liters, tomorrow, usual: h.usual, changed: liters !== h.usual };
  });
}
