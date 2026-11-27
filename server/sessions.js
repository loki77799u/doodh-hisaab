// One demo ledger per visitor on a shared live link (PER_VISITOR=1), so judges and testers never see
// or reset each other's entries. A "room" link (/?room=name) lets several phones share one ledger,
// e.g. the milkman's phone and the owner's. Kept in memory only: a restart starts everyone fresh.
import { randomBytes } from 'node:crypto';
import { createStore } from './store.js';

const COOKIE = 'dh_s';
const VALID_ID = /^(?:[A-Za-z0-9_-]{22}|r\.[a-z0-9-]{3,32})$/;

/** "Milkman-Test" → "r.milkman-test"; null for anything else. */
export function roomId(name) {
  const n = String(name ?? '').trim().toLowerCase();
  return /^[a-z0-9-]{3,32}$/.test(n) ? `r.${n}` : null;
}

export const roomName = (id) => (id?.startsWith('r.') ? id.slice(2) : null);

function readCookie(req) {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === COOKIE) {
      try {
        return decodeURIComponent(v.join('='));
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function createSessions(config, { max = 500, idleMs = 48 * 3600 * 1000 } = {}) {
  const map = new Map(); // id → { store, seen }; re-inserted on use, so the oldest is first

  function setCookie(req, res, id) {
    const secure = req.secure ? '; Secure' : '';
    // set, not append: joining a room replaces the cookie made a moment earlier for a new visitor
    res.setHeader('Set-Cookie', `${COOKIE}=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(idleMs / 1000)}${secure}`);
  }

  function storeFor(id, now) {
    let entry = map.get(id);
    if (entry) map.delete(id);
    else entry = { store: createStore(config, { persist: false }) };
    entry.seen = now;
    map.set(id, entry);
    // Drop the least recently used ledgers when over the cap, and any idle for too long.
    for (const [key, value] of map) {
      if (map.size <= max && now - value.seen < idleMs) break;
      map.delete(key);
    }
    return entry.store;
  }

  return {
    /** Express middleware: sets req.sessionId and req.store. */
    middleware(req, res, next) {
      let id = readCookie(req);
      if (!id || !VALID_ID.test(id)) {
        id = randomBytes(16).toString('base64url');
        setCookie(req, res, id);
      }
      req.sessionId = id;
      req.store = storeFor(id, Date.now());
      next();
    },
    /** Moves this browser into a shared room ledger. */
    join(req, res, name) {
      const id = roomId(name);
      if (!id) return false;
      setCookie(req, res, id);
      req.sessionId = id;
      req.store = storeFor(id, Date.now());
      return true;
    },
    /** Back to a private ledger of its own. */
    leave(req, res) {
      const id = randomBytes(16).toString('base64url');
      setCookie(req, res, id);
      req.sessionId = id;
      req.store = storeFor(id, Date.now());
    },
    get size() { return map.size; },
  };
}
