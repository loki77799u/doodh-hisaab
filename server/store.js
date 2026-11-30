// Holds the demo state in memory and snapshots it to data/state.json (written atomically).
import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { buildSeed, buildLedger, STATE_VERSION } from '../core/seed.js';
import { buildHomes, homesToRows } from '../core/homes.js';
import { resolveToday, isISODate } from '../core/dates.js';

export function createStore(config, { persist = true } = {}) {
  const file = join(config.dataDir, 'state.json');
  let state = null;
  let timer = null;

  const today = (now = new Date()) => resolveToday(state?.demoDate ?? config.demoDate, now);

  function writeNow() {
    if (!persist) return;
    try {
      mkdirSync(config.dataDir, { recursive: true });
      const tmp = `${file}.tmp`;
      writeFileSync(tmp, JSON.stringify(state));
      renameSync(tmp, file);
    } catch (err) {
      console.warn(`Could not save demo state (${err.code ?? err.message}). It stays in memory.`);
    }
  }

  function save() {
    clearTimeout(timer);
    timer = setTimeout(writeNow, 200);
  }

  /** Clears the entries. A ledger with the milkman's own homes keeps them (and its date). */
  function reset() {
    const rows = state?.customRows;
    if (rows) {
      const { homes } = buildHomes(rows);
      state = { ...buildLedger(homes), customRows: rows, demoDate: state.demoDate };
    } else {
      const demoDate = config.demoDate;
      state = { ...buildSeed(resolveToday(demoDate)), demoDate };
    }
    save();
    return state;
  }

  /** Replaces the homes with the owner's rows (a fresh ledger), or goes back to the demo with null. */
  function setHomes(rows) {
    if (rows === null) {
      state = { ...buildSeed(resolveToday(config.demoDate)), demoDate: config.demoDate };
      save();
      return { ok: true };
    }
    const built = buildHomes(rows);
    if (built.error) return built;
    // Only the WhatsApp numbers changed: put them on the same homes and keep every entry and the month.
    const shape = (homes) => JSON.stringify(homesToRows(homes).map(({ whatsapp, ...rest }) => rest));
    if (state && shape(state.homes) === shape(built.homes)) {
      state.homes.forEach((h, i) => { h.whatsapp = built.homes[i].whatsapp; });
      if (state.customRows) state.customRows = built.rows;
      save();
      return { ok: true, kept: true };
    }
    state = { ...buildLedger(built.homes), customRows: built.rows, demoDate: state.demoDate };
    save();
    return { ok: true };
  }

  function load() {
    if (persist) {
      try {
        const saved = JSON.parse(readFileSync(file, 'utf8'));
        if (saved?.version === STATE_VERSION && Array.isArray(saved.homes)) {
          state = saved;
          return;
        }
      } catch {
        // no snapshot yet, or an old/corrupt one: start from the seed
      }
    }
    reset();
  }

  function setDemoDate(date) {
    if (date !== 'real' && !isISODate(date)) return false;
    state.demoDate = date;
    state.dialog.pending = null;
    save();
    return true;
  }

  load();
  return {
    get state() { return state; },
    today, save, reset, setHomes, setDemoDate, flush: () => { clearTimeout(timer); writeNow(); },
  };
}
