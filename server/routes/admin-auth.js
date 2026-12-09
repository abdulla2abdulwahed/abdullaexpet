// Admin sign-in (username + password, then optional 2FA code), sign-out,
// session info, and the signed-in admin's own password/2FA settings.
const express = require('express');
const rateLimit = require('express-rate-limit');
const qrcode = require('qrcode-generator');

const admins = require('../lib/admins');
const totp = require('../lib/totp');
const box = require('../lib/crypto-box');
const analytics = require('../analytics');
const { ValidationError } = require('../lib/validate');
const { issueCsrfToken, rotateCsrfToken } = require('../lib/security');
const {
  requireStaff,
  currentAdmin,
  clearAdminSession,
  completeAdminLogin,
  regenerateSession,
  saveSession
} = require('../lib/auth');

const PENDING_2FA_MS = 5 * 60 * 1000;

function lockedMessage(ms) {
  const minutes = Math.max(1, Math.ceil(ms / 60000));
  return `Too many failed attempts. This account is locked for ${minutes} more minute${minutes === 1 ? '' : 's'}.`;
}

function router() {
  const r = express.Router();

  // Per-IP limit on top of the per-account lockout. Only failed attempts
  // count, so an admin signing in often is never blocked.
  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    skipSuccessfulRequests: true,
    standardHeaders: true,
    legacyHeaders: false,
    message: { ok: false, error: 'Too many sign-in attempts from this network. Please wait 15 minutes.' }
  });

  r.post('/login', loginLimiter, async (req, res, next) => {
    try {
      const body = req.body || {};
      const username = admins.normalizeUsername(body.username);
      const password = typeof body.password === 'string' ? body.password : '';
      if (!username || !password) return res.status(400).json({ ok: false, error: 'Username and password are required' });

      if (admins.count() === 0) {
        return res.status(503).json({
          ok: false,
          error: 'No admin accounts exist yet. Create one on the server with: npm run admin -- create <username> --role admin'
        });
      }

      const locked = admins.lockRemainingMs(username);
      if (locked) {
        analytics.recordLogin('admin_login', admins.findByUsername(username) ? username : admins.maskIdentifier(username), false, req.ip, '', 'locked');
        return res.status(429).json({ ok: false, error: lockedMessage(locked) });
      }

      const admin = admins.findByUsername(username);
      const ok = await admins.checkPassword(admin, password);
      if (!ok) {
        const f = admins.registerFailure(username);
        analytics.recordLogin('admin_login', admin ? username : admins.maskIdentifier(username), false, req.ip, '', 'wrong password');
        if (f.locked) return res.status(429).json({ ok: false, error: lockedMessage(f.remainingMs) });
        return res.status(401).json({ ok: false, error: 'Incorrect username or password' });
      }

      if (admin.totpEnabled) {
        await regenerateSession(req, ['userId']);
        req.session.pending2fa = { adminId: admin.id, ts: Date.now() };
        const csrf = rotateCsrfToken(req);
        await saveSession(req);
        return res.json({ ok: true, needs2fa: true, csrf });
      }

      const csrf = await completeAdminLogin(req, admin);
      admins.clearFailures(username);
      await admins.recordLogin(admin.id);
      analytics.recordLogin('admin_login', username, true, req.ip);
      res.json({ ok: true, csrf, user: admins.publicAdmin(admin) });
    } catch (err) {
      next(err);
    }
  });

  r.post('/login/2fa', loginLimiter, async (req, res, next) => {
    try {
      const pending = req.session && req.session.pending2fa;
      if (!pending || Date.now() - pending.ts > PENDING_2FA_MS) {
        if (req.session) delete req.session.pending2fa;
        return res.status(401).json({ ok: false, error: 'Your sign-in expired. Please enter your username and password again.', restart: true });
      }
      const admin = admins.findById(pending.adminId);
      if (!admin) return res.status(401).json({ ok: false, error: 'Account not found', restart: true });

      const locked = admins.lockRemainingMs(admin.username);
      if (locked) {
        delete req.session.pending2fa;
        return res.status(429).json({ ok: false, error: lockedMessage(locked), restart: true });
      }

      const secret = admins.totpSecret(admin);
      const step = secret ? totp.verify(secret, (req.body || {}).code, { lastUsedStep: admin.totpLastStep }) : null;
      if (step === null) {
        const f = admins.registerFailure(admin.username);
        analytics.recordLogin('admin_login', admin.username, false, req.ip, '', 'wrong 2FA code');
        if (f.locked) {
          delete req.session.pending2fa;
          return res.status(429).json({ ok: false, error: lockedMessage(f.remainingMs), restart: true });
        }
        return res.status(401).json({ ok: false, error: 'Incorrect or expired code' });
      }

      await admins.markTotpStep(admin.id, step);
      const fresh = admins.findById(admin.id);
      const csrf = await completeAdminLogin(req, fresh);
      admins.clearFailures(admin.username);
      await admins.recordLogin(admin.id);
      analytics.recordLogin('admin_login', admin.username, true, req.ip, '', '2FA');
      res.json({ ok: true, csrf, user: admins.publicAdmin(fresh) });
    } catch (err) {
      next(err);
    }
  });

  r.post('/logout', async (req, res, next) => {
    try {
      clearAdminSession(req);
      const csrf = rotateCsrfToken(req);
      await saveSession(req);
      res.json({ ok: true, csrf });
    } catch (err) {
      next(err);
    }
  });

  r.get('/session', (req, res) => {
    const admin = currentAdmin(req);
    if (!admin && req.session.adminId) {
      delete req.session.adminId;
      delete req.session.adminPwdAt;
    }
    const csrf = issueCsrfToken(req);
    res.json({ loggedIn: !!admin, user: admins.publicAdmin(admin), csrf, setupNeeded: admins.count() === 0 });
  });

  // ---------- Own account ----------
  r.post('/account/password', requireStaff, async (req, res, next) => {
    try {
      const { currentPassword, newPassword } = req.body || {};
      if (!(await admins.checkPassword(req.admin, currentPassword))) {
        return res.status(401).json({ ok: false, error: 'Current password is incorrect' });
      }
      const updated = await admins.setPassword(req.admin.id, newPassword);
      // Keep THIS session signed in; every other session of this admin is now invalid.
      req.session.adminPwdAt = updated.passwordChangedAt;
      await saveSession(req);
      analytics.recordLogin('admin_login', req.admin.username, true, req.ip, '', 'password changed');
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  r.post('/account/2fa/setup', requireStaff, async (req, res, next) => {
    try {
      if (req.admin.totpEnabled) return res.status(400).json({ ok: false, error: 'Two-factor sign-in is already on' });
      const secret = totp.generateSecret();
      req.session.totpSetup = box.encrypt(secret);
      await saveSession(req);
      const url = totp.otpauthUrl({ secret, account: req.admin.username });
      const qr = qrcode(0, 'M');
      qr.addData(url);
      qr.make();
      res.json({ ok: true, secret, otpauthUrl: url, qrSvg: qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true }) });
    } catch (err) {
      next(err);
    }
  });

  r.post('/account/2fa/enable', requireStaff, async (req, res, next) => {
    try {
      if (!req.session.totpSetup) return res.status(400).json({ ok: false, error: 'Start the setup again' });
      const secret = box.decrypt(req.session.totpSetup);
      const step = totp.verify(secret, (req.body || {}).code);
      if (step === null) return res.status(400).json({ ok: false, error: 'That code is not correct. Check the time on your phone and try the newest code.' });
      await admins.enableTotp(req.admin.id, secret, step);
      delete req.session.totpSetup;
      await saveSession(req);
      analytics.recordLogin('admin_login', req.admin.username, true, req.ip, '', '2FA enabled');
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  r.post('/account/2fa/disable', requireStaff, async (req, res, next) => {
    try {
      const { password } = req.body || {};
      if (!(await admins.checkPassword(req.admin, password))) {
        return res.status(401).json({ ok: false, error: 'Password is incorrect' });
      }
      await admins.disableTotp(req.admin.id);
      analytics.recordLogin('admin_login', req.admin.username, true, req.ip, '', '2FA disabled');
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Route-level validation errors → 400 with the message.
  r.use((err, req, res, next) => {
    if (err instanceof ValidationError) return res.status(400).json({ ok: false, error: err.message, field: err.field });
    next(err);
  });

  return r;
}

module.exports = { router };
