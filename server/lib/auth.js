// Session helpers and access-control middleware for the admin API.
const admins = require('./admins');
const { rotateCsrfToken } = require('./security');

const ADMIN_SESSION_MS = 12 * 60 * 60 * 1000; // admins re-login every 12h
const ANON_SESSION_MS = 2 * 60 * 60 * 1000; // visitors who only fetched a CSRF token
const CUSTOMER_SESSION_MS = 7 * 24 * 60 * 60 * 1000;

// New session ID on every login (prevents session fixation). Keys listed in
// `keep` survive, so e.g. logging into the admin panel doesn't log the same
// browser out of a customer account.
function regenerateSession(req, keep = []) {
  const saved = {};
  for (const k of keep) if (req.session && req.session[k] !== undefined) saved[k] = req.session[k];
  return new Promise((resolve, reject) => {
    req.session.regenerate((err) => {
      if (err) return reject(err);
      Object.assign(req.session, saved);
      resolve();
    });
  });
}

function saveSession(req) {
  return new Promise((resolve, reject) => req.session.save((err) => (err ? reject(err) : resolve())));
}

function clearAdminSession(req) {
  if (!req.session) return;
  delete req.session.adminId;
  delete req.session.adminPwdAt;
  delete req.session.pending2fa;
  delete req.session.totpSetup;
}

// Resolves the signed-in admin, or null. Sessions die when the account is
// deleted or its password changes.
function currentAdmin(req) {
  const id = req.session && req.session.adminId;
  if (!id) return null;
  const admin = admins.findById(id);
  if (!admin || admin.passwordChangedAt !== req.session.adminPwdAt) return null;
  return admin;
}

function requireStaff(req, res, next) {
  const admin = currentAdmin(req);
  if (!admin) {
    // Drop a stale sign-in, but not a 2FA step that's still in progress.
    if (req.session && req.session.adminId) {
      delete req.session.adminId;
      delete req.session.adminPwdAt;
    }
    return res.status(401).json({ ok: false, error: 'Not authenticated' });
  }
  req.admin = admin;
  next();
}

function requireAdminRole(req, res, next) {
  requireStaff(req, res, () => {
    if (req.admin.role !== 'admin') {
      return res.status(403).json({ ok: false, error: 'Only admins can do this. Ask an admin account to do it for you.' });
    }
    next();
  });
}

async function completeAdminLogin(req, admin) {
  await regenerateSession(req, ['userId']);
  req.session.adminId = admin.id;
  req.session.adminPwdAt = admin.passwordChangedAt;
  req.session.cookie.maxAge = ADMIN_SESSION_MS;
  const csrf = rotateCsrfToken(req);
  await saveSession(req);
  return csrf;
}

module.exports = {
  ADMIN_SESSION_MS,
  ANON_SESSION_MS,
  CUSTOMER_SESSION_MS,
  regenerateSession,
  saveSession,
  clearAdminSession,
  currentAdmin,
  requireStaff,
  requireAdminRole,
  completeAdminLogin
};
