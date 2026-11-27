const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const express = require('express');
const rateLimit = require('express-rate-limit');

const { readUsers, writeUsers, publicUser } = require('./users-db');
const analytics = require('./analytics');
const { rotateCsrfToken } = require('./lib/security');
const { maskIdentifier } = require('./lib/admins');
const { regenerateSession, saveSession, CUSTOMER_SESSION_MS } = require('./lib/auth');

// New session ID at login (prevents session fixation); an admin login in the
// same browser is kept.
async function startCustomerSession(req, userId) {
  await regenerateSession(req, ['adminId', 'adminPwdAt']);
  req.session.userId = userId;
  req.session.cookie.maxAge = CUSTOMER_SESSION_MS;
  const csrf = rotateCsrfToken(req);
  await saveSession(req);
  return csrf;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const GENDERS = ['male', 'female', 'other', 'prefer_not_to_say'];

const authLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Too many attempts. Please try again in a few minutes.' }
});

// Express 4 doesn't forward rejected promises to the error handler by itself.
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function requireUser(req, res, next) {
  if (req.session && req.session.userId) return next();
  return res.status(401).json({ ok: false, error: 'Not authenticated' });
}

function findByEmail(users, email) {
  const lower = String(email).trim().toLowerCase();
  return users.find((u) => u.email.toLowerCase() === lower);
}

function validateSignupBody(body) {
  const errors = [];
  if (!body.name || !String(body.name).trim()) errors.push('Name is required');
  if (!body.email || !EMAIL_RE.test(String(body.email).trim())) errors.push('A valid email is required');
  if (!body.phone || !String(body.phone).trim()) errors.push('Phone number is required');
  if (!body.password || String(body.password).length < 8) errors.push('Password must be at least 8 characters');
  if (body.age !== undefined && body.age !== '' && body.age !== null) {
    const age = Number(body.age);
    if (!Number.isInteger(age) || age < 13 || age > 120) errors.push('Age must be between 13 and 120');
  }
  if (body.gender && !GENDERS.includes(body.gender)) errors.push('Invalid gender value');
  return errors;
}

function router() {
  const r = express.Router();

  // ---------- Local email/password ----------
  r.post('/signup', authLimiter, wrap(async (req, res) => {
    const body = req.body || {};
    const errors = validateSignupBody(body);
    if (errors.length) return res.status(400).json({ ok: false, error: errors[0] });

    const users = readUsers();
    if (findByEmail(users, body.email)) {
      return res.status(409).json({ ok: false, error: 'An account with that email already exists' });
    }

    const passwordHash = await bcrypt.hash(String(body.password), 10);
    const user = {
      id: crypto.randomUUID(),
      name: String(body.name).trim(),
      email: String(body.email).trim().toLowerCase(),
      phone: String(body.phone).trim(),
      whatsapp: body.whatsapp ? String(body.whatsapp).trim() : '',
      age: body.age ? Number(body.age) : null,
      gender: body.gender || '',
      passwordHash,
      createdAt: Date.now()
    };
    users.push(user);
    await writeUsers(users);

    analytics.recordLogin('customer_signup', user.email, true, req.ip, user.phone);
    const csrf = await startCustomerSession(req, user.id);
    res.status(201).json({ ok: true, user: publicUser(user), csrf });
  }));

  r.post('/login', authLimiter, wrap(async (req, res) => {
    const { email, password } = req.body || {};
    if (!email || !password) return res.status(400).json({ ok: false, error: 'Email and password are required' });

    const users = readUsers();
    const user = findByEmail(users, email);
    if (!user || !user.passwordHash) {
      analytics.recordLogin('customer_login', maskIdentifier(email), false, req.ip);
      return res.status(401).json({ ok: false, error: 'Incorrect email or password' });
    }
    const match = await bcrypt.compare(String(password), user.passwordHash);
    if (!match) {
      analytics.recordLogin('customer_login', user.email, false, req.ip, user.phone);
      return res.status(401).json({ ok: false, error: 'Incorrect email or password' });
    }

    analytics.recordLogin('customer_login', user.email, true, req.ip, user.phone);
    const csrf = await startCustomerSession(req, user.id);
    res.json({ ok: true, user: publicUser(user), csrf });
  }));

  r.post('/logout', (req, res) => {
    delete req.session.userId;
    const csrf = rotateCsrfToken(req);
    req.session.save(() => res.json({ ok: true, csrf }));
  });

  r.get('/session', (req, res) => {
    if (!req.session || !req.session.userId) return res.json({ loggedIn: false });
    const users = readUsers();
    const user = users.find((u) => u.id === req.session.userId);
    if (!user) return res.json({ loggedIn: false });
    res.json({ loggedIn: true, user: publicUser(user) });
  });

  r.get('/profile', requireUser, (req, res) => {
    const users = readUsers();
    const user = users.find((u) => u.id === req.session.userId);
    if (!user) return res.status(404).json({ ok: false, error: 'User not found' });
    res.json({ ok: true, user: publicUser(user) });
  });

  r.put('/profile', requireUser, wrap(async (req, res) => {
    const body = req.body || {};
    const users = readUsers();
    const user = users.find((u) => u.id === req.session.userId);
    if (!user) return res.status(404).json({ ok: false, error: 'User not found' });

    if (body.name !== undefined) {
      if (!String(body.name).trim()) return res.status(400).json({ ok: false, error: 'Name is required' });
      user.name = String(body.name).trim();
    }
    if (body.phone !== undefined) {
      if (!String(body.phone).trim()) return res.status(400).json({ ok: false, error: 'Phone number is required' });
      user.phone = String(body.phone).trim();
    }
    if (body.whatsapp !== undefined) user.whatsapp = String(body.whatsapp).trim();
    if (body.age !== undefined) {
      if (body.age === '' || body.age === null) {
        user.age = null;
      } else {
        const age = Number(body.age);
        if (!Number.isInteger(age) || age < 13 || age > 120) {
          return res.status(400).json({ ok: false, error: 'Age must be between 13 and 120' });
        }
        user.age = age;
      }
    }
    if (body.gender !== undefined) {
      if (body.gender && !GENDERS.includes(body.gender)) {
        return res.status(400).json({ ok: false, error: 'Invalid gender value' });
      }
      user.gender = body.gender || '';
    }

    await writeUsers(users);
    res.json({ ok: true, user: publicUser(user) });
  }));

  r.put('/password', requireUser, wrap(async (req, res) => {
    const { currentPassword, newPassword } = req.body || {};
    if (!newPassword || String(newPassword).length < 8) {
      return res.status(400).json({ ok: false, error: 'New password must be at least 8 characters' });
    }
    const users = readUsers();
    const user = users.find((u) => u.id === req.session.userId);
    if (!user) return res.status(404).json({ ok: false, error: 'User not found' });
    if (user.passwordHash) {
      const match = currentPassword && (await bcrypt.compare(String(currentPassword), user.passwordHash));
      if (!match) return res.status(401).json({ ok: false, error: 'Current password is incorrect' });
    }
    user.passwordHash = await bcrypt.hash(String(newPassword), 10);
    await writeUsers(users);
    res.json({ ok: true });
  }));

  return r;
}

module.exports = { router, requireUser };
