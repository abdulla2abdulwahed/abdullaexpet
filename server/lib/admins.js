// Admin accounts (username + bcrypt password, role admin|editor, optional
// TOTP 2FA) and the failed-login lockout tracker.
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { files } = require('../db');
const box = require('./crypto-box');
const { ValidationError } = require('./validate');

const ROLES = ['admin', 'editor'];
const BCRYPT_COST = 12;
const USERNAME_RE = /^[a-z0-9._-]{3,32}$/;

function normalizeUsername(u) {
  return String(u || '').trim().toLowerCase();
}

function validateUsername(username) {
  if (!USERNAME_RE.test(username)) {
    throw new ValidationError('Username must be 3–32 characters: English letters, numbers, dot, dash or underscore', 'username');
  }
}

function validatePassword(password, username) {
  const pw = String(password || '');
  if (pw.length < 10) throw new ValidationError('Password must be at least 10 characters', 'password');
  // bcrypt only looks at the first 72 bytes; refuse longer rather than
  // silently ignoring the tail.
  if (Buffer.byteLength(pw, 'utf8') > 72) throw new ValidationError('Password is too long (max 72 bytes)', 'password');
  if (username && pw.toLowerCase().includes(username.toLowerCase())) {
    throw new ValidationError('Password must not contain the username', 'password');
  }
  if (/^(.)\1+$/.test(pw)) throw new ValidationError('Password is too simple', 'password');
}

function all() {
  const list = files.admins.get();
  return Array.isArray(list) ? list : [];
}

function count() {
  return all().length;
}

function findById(id) {
  return all().find((a) => a.id === id) || null;
}

function findByUsername(username) {
  const u = normalizeUsername(username);
  return all().find((a) => a.username === u) || null;
}

function publicAdmin(a) {
  if (!a) return null;
  return {
    id: a.id,
    username: a.username,
    role: a.role,
    totpEnabled: !!a.totpEnabled,
    createdAt: a.createdAt,
    lastLoginAt: a.lastLoginAt || null
  };
}

let dummyHash = null;
async function checkPassword(admin, password) {
  // Unknown usernames still pay the bcrypt cost, so response time doesn't
  // reveal which usernames exist.
  if (!admin) {
    if (!dummyHash) dummyHash = await bcrypt.hash(crypto.randomBytes(16).toString('hex'), BCRYPT_COST);
    await bcrypt.compare(String(password || ''), dummyHash);
    return false;
  }
  if (Buffer.byteLength(String(password || ''), 'utf8') > 72) return false;
  return bcrypt.compare(String(password || ''), admin.passwordHash);
}

async function create({ username, password, role = 'editor', createdBy = '' }) {
  const u = normalizeUsername(username);
  validateUsername(u);
  if (!ROLES.includes(role)) throw new ValidationError('Role must be admin or editor', 'role');
  validatePassword(password, u);
  if (findByUsername(u)) throw new ValidationError('That username is already taken', 'username');
  const now = Date.now();
  const admin = {
    id: crypto.randomUUID(),
    username: u,
    passwordHash: await bcrypt.hash(String(password), BCRYPT_COST),
    role,
    totpEnabled: false,
    totpSecretEnc: null,
    totpLastStep: -1,
    createdAt: now,
    createdBy,
    passwordChangedAt: now,
    lastLoginAt: null
  };
  await files.admins.update((list) => {
    list.push(admin);
  });
  return admin;
}

async function patch(id, fn) {
  let found = null;
  await files.admins.update((list) => {
    found = list.find((a) => a.id === id) || null;
    if (found) fn(found);
  });
  if (!found) throw new ValidationError('Admin account not found');
  return found;
}

async function setPassword(id, password) {
  const admin = findById(id);
  if (!admin) throw new ValidationError('Admin account not found');
  validatePassword(password, admin.username);
  const hash = await bcrypt.hash(String(password), BCRYPT_COST);
  return patch(id, (a) => {
    a.passwordHash = hash;
    // Changing this signs out every other session of this admin (see requireStaff).
    a.passwordChangedAt = Date.now();
  });
}

async function setRole(id, role) {
  if (!ROLES.includes(role)) throw new ValidationError('Role must be admin or editor', 'role');
  const target = findById(id);
  if (target && target.role === 'admin' && role !== 'admin' && all().filter((a) => a.role === 'admin').length <= 1) {
    throw new ValidationError('There must always be at least one admin');
  }
  return patch(id, (a) => {
    a.role = role;
  });
}

async function remove(id) {
  const target = findById(id);
  if (!target) throw new ValidationError('Admin account not found');
  if (target.role === 'admin' && all().filter((a) => a.role === 'admin').length <= 1) {
    throw new ValidationError('You cannot delete the last admin account');
  }
  await files.admins.update((list) => list.filter((a) => a.id !== id));
}

async function recordLogin(id) {
  return patch(id, (a) => {
    a.lastLoginAt = Date.now();
  });
}

// ---------- 2FA ----------
function totpSecret(admin) {
  if (!admin || !admin.totpEnabled || !admin.totpSecretEnc) return null;
  return box.decrypt(admin.totpSecretEnc);
}

async function enableTotp(id, secret, step) {
  const enc = box.encrypt(secret);
  return patch(id, (a) => {
    a.totpEnabled = true;
    a.totpSecretEnc = enc;
    a.totpLastStep = step;
  });
}

async function disableTotp(id) {
  return patch(id, (a) => {
    a.totpEnabled = false;
    a.totpSecretEnc = null;
    a.totpLastStep = -1;
  });
}

// Remembers the last accepted time step so the same code can't be replayed.
async function markTotpStep(id, step) {
  return patch(id, (a) => {
    a.totpLastStep = step;
  });
}

// ---------- Lockout ----------
// Tracked per username (known or not, so lockouts don't reveal which
// usernames exist). Kept in memory: a restart clears lockouts, and the
// per-IP rate limiter still applies.
const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60 * 1000;
const failures = new Map();

function lockKey(username) {
  return `u:${normalizeUsername(username)}`;
}

function lockRemainingMs(username) {
  const entry = failures.get(lockKey(username));
  if (!entry || !entry.lockedUntil) return 0;
  const left = entry.lockedUntil - Date.now();
  if (left <= 0) {
    failures.delete(lockKey(username));
    return 0;
  }
  return left;
}

function registerFailure(username) {
  const key = lockKey(username);
  if (failures.size > 10000) {
    const cutoff = Date.now() - LOCK_MS;
    for (const [k, v] of failures) if ((v.lockedUntil || v.last) < cutoff) failures.delete(k);
  }
  const entry = failures.get(key) || { count: 0, lockedUntil: 0, last: 0 };
  entry.count += 1;
  entry.last = Date.now();
  if (entry.count >= MAX_FAILURES) {
    entry.lockedUntil = Date.now() + LOCK_MS;
    entry.count = 0;
  }
  failures.set(key, entry);
  return { locked: !!entry.lockedUntil && entry.lockedUntil > Date.now(), remainingMs: Math.max(0, entry.lockedUntil - Date.now()) };
}

function clearFailures(username) {
  failures.delete(lockKey(username));
}

// For logging failed attempts with unknown usernames without storing what
// was typed in full (people sometimes type their password into the username box).
function maskIdentifier(text) {
  const s = String(text || '').trim();
  if (!s) return '(empty)';
  return `${s.slice(0, 2)}${'*'.repeat(Math.min(6, Math.max(1, s.length - 2)))} (unknown user)`;
}

module.exports = {
  ROLES,
  MAX_FAILURES,
  LOCK_MS,
  normalizeUsername,
  validatePassword,
  all,
  count,
  findById,
  findByUsername,
  publicAdmin,
  checkPassword,
  create,
  setPassword,
  setRole,
  remove,
  recordLogin,
  totpSecret,
  enableTotp,
  disableTotp,
  markTotpStep,
  lockRemainingMs,
  registerFailure,
  clearFailures,
  maskIdentifier
};
