// Holds the demo state in memory and snapshots it to data/state.json (written atomically).
import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { buildSeed, STATE_VERSION } from '../core/seed.js';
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

  function reset() {
    const demoDate = config.demoDate;
    state = { ...buildSeed(resolveToday(demoDate)), demoDate };
    save();
    return state;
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
    today, save, reset, setDemoDate, flush: () => { clearTimeout(timer); writeNow(); },
  };
}
