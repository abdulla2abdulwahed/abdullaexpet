// express-session store backed by a JSON file. Replaces the default
// MemoryStore, which logged everyone out on every restart and which
// express-session itself warns is not meant for production.
//
// Sessions are kept in memory and flushed to disk (atomically) shortly after
// any change, so a burst of requests causes one write, not one per request.
const crypto = require('crypto');
const session = require('express-session');
const { readJSONFile, writeFileAtomic } = require('./store');

const FLUSH_DELAY_MS = 1000;
const PRUNE_INTERVAL_MS = 15 * 60 * 1000;

class FileSessionStore extends session.Store {
  constructor({ file, defaultTtlMs = 24 * 60 * 60 * 1000 }) {
    super();
    this.file = file;
    this.defaultTtlMs = defaultTtlMs;
    this.sessions = {};
    try {
      const loaded = readJSONFile(file, {});
      this.sessions = loaded && typeof loaded === 'object' ? loaded : {};
    } catch (err) {
      // A corrupt session file only costs people their login, never data, so
      // start fresh instead of refusing to boot.
      console.error(`[sessions] ${err.message} Starting with no sessions.`);
      this.sessions = {};
    }
    this.flushTimer = null;
    this.flushing = Promise.resolve();
    this.prune();
    this.pruneTimer = setInterval(() => this.prune(), PRUNE_INTERVAL_MS);
    this.pruneTimer.unref();
  }

  // Sessions are stored under a hash of the session ID, so a leaked copy of
  // sessions.json doesn't contain cookies anyone could log in with.
  _key(sid) {
    return crypto.createHash('sha256').update(String(sid)).digest('base64url');
  }

  _expiry(sess) {
    const exp = sess && sess.cookie && sess.cookie.expires;
    return exp ? new Date(exp).getTime() : Date.now() + this.defaultTtlMs;
  }

  _scheduleFlush() {
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      this.flush();
    }, FLUSH_DELAY_MS);
    this.flushTimer.unref();
  }

  flush() {
    const snapshot = JSON.stringify(this.sessions);
    this.flushing = this.flushing
      .catch(() => {})
      .then(() => writeFileAtomic(this.file, snapshot))
      .catch((err) => console.error('[sessions] could not save sessions file:', err.message));
    return this.flushing;
  }

  prune() {
    const now = Date.now();
    let removed = 0;
    for (const [sid, entry] of Object.entries(this.sessions)) {
      if (!entry || !entry.expires || entry.expires <= now) {
        delete this.sessions[sid];
        removed++;
      }
    }
    if (removed) this._scheduleFlush();
  }

  get(sid, cb) {
    const key = this._key(sid);
    const entry = this.sessions[key];
    if (!entry) return cb(null, null);
    if (entry.expires <= Date.now()) {
      delete this.sessions[key];
      this._scheduleFlush();
      return cb(null, null);
    }
    cb(null, JSON.parse(JSON.stringify(entry.sess)));
  }

  set(sid, sess, cb) {
    this.sessions[this._key(sid)] = { sess: JSON.parse(JSON.stringify(sess)), expires: this._expiry(sess) };
    this._scheduleFlush();
    cb && cb(null);
  }

  touch(sid, sess, cb) {
    const entry = this.sessions[this._key(sid)];
    if (entry) {
      entry.expires = this._expiry(sess);
      entry.sess.cookie = JSON.parse(JSON.stringify(sess.cookie));
      this._scheduleFlush();
    }
    cb && cb(null);
  }

  destroy(sid, cb) {
    delete this.sessions[this._key(sid)];
    this._scheduleFlush();
    cb && cb(null);
  }

  // Used to sign out every session belonging to one admin (password change,
  // account deletion).
  destroyWhere(predicate) {
    let removed = 0;
    for (const [sid, entry] of Object.entries(this.sessions)) {
      if (entry && predicate(entry.sess)) {
        delete this.sessions[sid];
        removed++;
      }
    }
    if (removed) this._scheduleFlush();
    return removed;
  }

  close() {
    clearInterval(this.pruneTimer);
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    return this.flush();
  }
}

module.exports = { FileSessionStore };
