// The conversation: questions, answers, saving, undo and the month bill.
// Pure state changes on a plain object, so every step can be tested without a server or a mic.
import { parseUtterance, parseAnswer, completeDraft, nextNeed } from './parser.js';
import { quantityFor, morningList } from './ledger.js';
import { monthBills, homeBill } from './bill.js';
import { monthStart } from './dates.js';
import { prepareBills } from './whatsapp.js';
import * as say from './replies.js';

const homeById = (state, id) => state.homes.find((h) => h.id === id);

function nextId(state, prefix) {
  state.seq += 1;
  return { id: `${prefix}-${state.seq}`, seq: state.seq };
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
  // "Paav bhar kam" for a home that is already off that day: there is nothing to take away. Saying so is
  // honest; saving it would put a pointless "doodh band" message on his WhatsApp list.
  if (draft.mode === 'add' && draft.liters < 0 && quantityFor(state, home.id, draft.from) <= 0) {
    return { reply: say.alreadyOff(home), saved: null };
  }
  const { id, seq } = nextId(state, 'e');
  const event = {
    id, seq, homeId: home.id, mode: draft.mode,
    liters: draft.mode === 'set' || draft.mode === 'add' ? draft.liters : null,
    from: draft.from, to: draft.to, createdAt: ctx.now, source: draft.inputSource ?? 'text',
    transcript: draft.transcript, undoneAt: null, sentIn: null, correctionSentIn: null,
  };
  state.events.push(event);
  state.dialog.lastEventId = id;
  // Nothing goes to the family now: the change waits on the "To send" list until he sends it himself.
  const reply = say.entryReply(event, home, ctx.today, { qty: draft.qty, finalLiters: quantityFor(state, home.id, event.from) });
  return { reply, saved: event };
}

function questionFor(state, kind, draft) {
  if (kind === 'which_home') return say.whichHomeQuestion(state.homes, draft.options);
  if (kind === 'which_kal') return say.whichKalQuestion(draft.dateSpec.magnitude);
  if (kind === 'confirm_large') return say.confirmLargeQuestion(draft);
  if (kind === 'confirm_llm') return say.confirmLlmQuestion(homeById(state, draft.home), draft, draftToday(draft));
  throw new Error(`unknown question ${kind}`);
}

/** Opens a question. The pending entry keeps the question so the screen can show it for every kind. */
function ask(state, kind, draft) {
  const question = questionFor(state, kind, draft);
  state.dialog.pending = { kind, draft, options: draft.options ?? [], attempts: 0, question };
  return question;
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
  // One step of undo. A second "galat" right after says the last entry is already gone, so it
  // doesn't sound as if nothing was ever saved.
  if (!ev) return { reply: state.events.some((e) => e.undoneAt) ? say.FIXED.alreadyUndone : say.FIXED.nothingToUndo };
  ev.undoneAt = ctx.now;
  state.dialog.lastEventId = null;
  // Not sent yet: it simply drops out of that home's message. Already sent: the home's next message
  // on the "To send" list starts with a correction (see core/whatsapp.js).
  return { reply: ev.sentIn ? say.FIXED.undoneAfterSend : say.FIXED.undone, undone: ev };
}

function queueBills(state, ctx) {
  return { reply: say.billsQueued(prepareBills(state, ctx.today)) };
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
    case 'home_today':
    case 'home_bill': {
      if (parse.problem) return { reply: problemReply(state, parse) };
      const home = homeById(state, parse.home);
      if (!home) return { reply: say.FIXED.whichHomeForQuery };
      if (parse.intent === 'home_today') {
        return { reply: say.homeTodayReply(home, quantityFor(state, home.id, parse.from), parse.from, ctx.today) };
      }
      return { reply: say.homeBillReply(home, homeBill(state, home, monthStart(ctx.today), ctx.today)) };
    }
    case 'month_bill': {
      const { bills, total } = monthBills(state, ctx.today);
      const question = say.billQuestion(bills.length, total);
      state.dialog.pending = { kind: 'confirm_bill', draft: { transcript: parse.transcript }, options: [], attempts: 0, question };
      return { reply: question, asked: 'confirm_bill' };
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
      if (p.kind === 'confirm_bill') return queueBills(state, ctx);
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
 * `ctx`: {today, now}. Returns {reply:{roman, deva}, parse?, saved?, asked?}.
 */
export function handleUtterance(state, input, ctx) {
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
