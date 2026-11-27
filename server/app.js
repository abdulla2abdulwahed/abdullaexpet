// Builds the Express app. Kept separate from server.js so tests can create
// an app against a temporary data folder.
const path = require('path');
const express = require('express');
const session = require('express-session');
const rateLimit = require('express-rate-limit');

const config = require('./config');
const { file } = require('./db');
const { FileSessionStore } = require('./lib/session-store');
const security = require('./lib/security');
const { serveUploads } = require('./lib/uploads');
const { CorruptDataError } = require('./lib/store');
const { ValidationError } = require('./lib/validate');
const { requireStaff, requireAdminRole, ANON_SESSION_MS } = require('./lib/auth');
const analytics = require('./analytics');
const authRoutes = require('./auth-routes');
const adminAuth = require('./routes/admin-auth');
const posts = require('./routes/posts');
const hero = require('./routes/hero');

function createApp() {
  if (!config.SESSION_SECRET || config.SESSION_SECRET.length < 32) {
    throw new Error('SESSION_SECRET in server/.env is missing or too short (needs 32+ characters)');
  }

  const app = express();
  app.disable('x-powered-by');
  // One reverse proxy (nginx) in front: trust its X-Forwarded-* headers so
  // req.secure / req.ip are correct.
  app.set('trust proxy', 1);

  app.use(security.forceHttps());
  app.use(security.securityHeaders());
  app.use(security.privateAreas());

  let warnedInsecure = false;
  app.use((req, res, next) => {
    if (config.IS_PRODUCTION && !req.secure && !warnedInsecure && !['127.0.0.1', '::1'].includes(req.ip)) {
      warnedInsecure = true;
      console.warn('[security] Requests are arriving over plain HTTP, so cookies are not marked Secure. ' +
        'Make sure nginx sends "proxy_set_header X-Forwarded-Proto $scheme;" (see DEPLOY.md).');
    }
    next();
  });

  const sessionStore = new FileSessionStore({ file: file('sessions.json') });
  app.use(
    session({
      name: 'tablo.sid',
      secret: config.SESSION_SECRET,
      store: sessionStore,
      resave: false,
      saveUninitialized: false,
      cookie: {
        httpOnly: true,
        sameSite: 'lax',
        // Secure whenever the request came over HTTPS (via the proxy's
        // X-Forwarded-Proto); plain cookies only for local http development.
        secure: 'auto',
        maxAge: ANON_SESSION_MS // extended at login (see lib/auth.js)
      }
    })
  );
  app.use(express.json({ limit: '1mb' }));

  // Page-view tracking for the admin dashboard: real page loads only, never
  // the admin panel itself.
  app.use((req, res, next) => {
    if (req.method === 'GET' && req.path !== '/tabloadmin' && req.path !== '/tabloadmin.html' &&
        (req.path === '/' || req.path.endsWith('.html'))) {
      analytics.recordVisit(req.path, req.ip);
    }
    next();
  });

  // ---------- API ----------
  const mutationLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 300,
    standardHeaders: true,
    legacyHeaders: false,
    skip: (req) => ['GET', 'HEAD', 'OPTIONS'].includes(req.method),
    message: { ok: false, error: 'Too many requests. Please slow down and try again shortly.' }
  });
  app.use('/api', mutationLimiter);
  app.use('/api', security.csrfProtection());

  app.get('/api/csrf', (req, res) => {
    res.json({ ok: true, token: security.issueCsrfToken(req) });
  });

  app.use('/api/admin', adminAuth.router());
  app.get('/api/admin/analytics', requireStaff, (req, res) => {
    res.json({ ok: true, stats: analytics.getStats({ includeLogins: req.admin.role === 'admin' }) });
  });
  app.delete('/api/admin/analytics/logins', requireAdminRole, async (req, res, next) => {
    try {
      await analytics.clearLogins();
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });
  app.use('/api/admin/posts', posts.adminRouter());
  app.use('/api/admin/hero', hero.adminRouter());
  app.use('/api/posts', posts.publicRouter());
  app.use('/api/auth', authRoutes.router());
  app.use('/api', (req, res) => res.status(404).json({ ok: false, error: 'Not found' }));

  // ---------- Pages & files ----------
  app.get(['/', '/index.html'], hero.homePage());
  app.get('/tabloadmin', (req, res) => res.sendFile(path.join(config.SITE_ROOT, 'tabloadmin.html')));
  app.use('/uploads', serveUploads());
  app.use(express.static(config.SITE_ROOT, { dotfiles: 'deny' }));
  app.use((req, res) => res.status(404).send('Not found'));

  // Logs the real error server-side; never leaks stack traces or paths.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof ValidationError) return res.status(400).json({ ok: false, error: err.message, field: err.field });
    if (err && err.type === 'entity.parse.failed') return res.status(400).json({ ok: false, error: 'Malformed request body' });
    if (err && err.type === 'entity.too.large') return res.status(413).json({ ok: false, error: 'Request is too large' });
    if (err instanceof CorruptDataError) {
      console.error(`[data] ${err.message}`);
      return res.status(503).json({ ok: false, error: 'Data is temporarily unavailable. The site owner has been alerted in the server log.' });
    }
    console.error(err);
    const status = err && err.status && err.status < 500 ? err.status : 500;
    res.status(status).json({ ok: false, error: status === 500 ? 'Internal server error' : err.message });
  });

  return { app, sessionStore };
}

module.exports = { createApp };
