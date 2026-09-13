const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');
const multer = require('multer');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

const { readDB, writeDB, TYPES } = require('./db');
const { SCHEMA } = require('./schema');
const authRoutes = require('./auth-routes');
const analytics = require('./analytics');

const ENV_PATH = path.join(__dirname, '.env');
ensureEnvFile();
require('dotenv').config({ path: ENV_PATH });

// Only ./public is ever served to browsers — server code, .env, node_modules
// and the database file live outside it and are never reachable over HTTP.
const SITE_ROOT = path.join(__dirname, '..', 'public');
const UPLOADS_DIR = path.join(__dirname, 'uploads');
const PORT = process.env.PORT || 4000;

function ensureEnvFile() {
  if (fs.existsSync(ENV_PATH)) return;
  const password = crypto.randomBytes(9).toString('base64url');
  const secret = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(
    ENV_PATH,
    `ADMIN_PASSWORD=${password}\nSESSION_SECRET=${secret}\nPORT=4000\n`,
    'utf8'
  );
  console.log('\nCreated server/.env with a generated admin password.');
  console.log(`ADMIN LOGIN PASSWORD: ${password}`);
  console.log('(Change ADMIN_PASSWORD in server/.env any time, then restart the server.)\n');
}

const app = express();
app.disable('x-powered-by');
// Behind Hostinger's (or any) reverse proxy, this makes req.secure and
// X-Forwarded-Proto honored so "secure: 'auto'" below works correctly.
app.set('trust proxy', 1);

// CSP is already set per-page via <meta> tags tuned for each page's needs, so
// it's left to those; helmet still adds the headers a meta tag can't cover
// (X-Content-Type-Options, X-Frame-Options, Referrer-Policy, etc).
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));

app.use(
  session({
    name: 'tablo.sid',
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      // 'auto' marks the cookie secure when the request arrived over HTTPS
      // (via trust proxy above) and leaves it non-secure for local http dev.
      secure: 'auto',
      maxAge: 1000 * 60 * 60 * 24 * 7 // 7 days
    }
  })
);
app.use(express.json({ limit: '1mb' }));

// Page-view tracking for the admin analytics dashboard. Only real page loads
// count — every page on the public site is a bare path or ends in .html, so
// this naturally excludes API calls, uploads, and static assets (css/js/img)
// without needing an explicit exclude list. The admin panel itself is
// excluded so the owner's own visits don't skew visitor stats.
app.use((req, res, next) => {
  if (req.method === 'GET' && req.path !== '/tabloadmin' && (req.path === '/' || req.path.endsWith('.html'))) {
    analytics.recordVisit(req.path, req.ip);
  }
  next();
});

const loginLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { ok: false, error: 'Too many login attempts. Please try again in a few minutes.' }
});

// Extension is derived from the verified mimetype, never from the client-supplied
// filename, so a renamed/mismatched file can't land on disk with a misleading extension.
const IMAGE_MIME_EXT = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif'
};
const VIDEO_MIME_EXT = {
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov'
};
const MIME_EXT = { ...IMAGE_MIME_EXT, ...VIDEO_MIME_EXT };
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOADS_DIR),
  filename: (req, file, cb) => cb(null, `${crypto.randomUUID()}${MIME_EXT[file.mimetype] || ''}`)
});
const upload = multer({
  storage,
  limits: { fileSize: 60 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = file.fieldname === 'video' ? VIDEO_MIME_EXT : IMAGE_MIME_EXT;
    const ok = Object.prototype.hasOwnProperty.call(allowed, file.mimetype);
    cb(ok ? null : new Error(
      file.fieldname === 'video'
        ? 'Only MP4, WEBM or MOV videos are allowed'
        : 'Only JPEG, PNG, WEBP or GIF images are allowed'
    ), ok);
  }
});

// Every post type gets a photo gallery (multiple images).
const MAX_IMAGES = 8;
const uploadFields = upload.fields([{ name: 'images', maxCount: MAX_IMAGES }, { name: 'video', maxCount: 1 }]);
function unlinkUpload(urlPath) {
  if (!urlPath || !urlPath.startsWith('/uploads/')) return;
  fs.unlink(path.join(UPLOADS_DIR, path.basename(urlPath)), () => {});
}

function requireAdmin(req, res, next) {
  if (req.session && req.session.isAdmin) return next();
  return res.status(401).json({ ok: false, error: 'Not authenticated' });
}

function timingSafeEqual(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) {
    crypto.timingSafeEqual(bufA, bufA); // keep comparison time constant-ish
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

// ---------- Admin auth ----------
app.post('/api/admin/login', loginLimiter, (req, res) => {
  const { password } = req.body || {};
  if (!password || !timingSafeEqual(password, process.env.ADMIN_PASSWORD)) {
    analytics.recordLogin('admin_login', 'admin', false, req.ip);
    return res.status(401).json({ ok: false, error: 'Incorrect password' });
  }
  analytics.recordLogin('admin_login', 'admin', true, req.ip);
  req.session.isAdmin = true;
  res.json({ ok: true });
});

app.get('/api/admin/analytics', requireAdmin, (req, res) => {
  res.json({ ok: true, stats: analytics.getStats() });
});

app.delete('/api/admin/analytics/logins', requireAdmin, async (req, res) => {
  await analytics.clearLogins();
  res.json({ ok: true });
});

app.post('/api/admin/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

app.get('/api/admin/session', (req, res) => {
  res.json({ loggedIn: !!(req.session && req.session.isAdmin) });
});

// ---------- Customer accounts ----------
app.use('/api/auth', authRoutes.router());

// ---------- Posts API ----------
function validateType(req, res, next) {
  if (!TYPES.includes(req.params.type)) {
    return res.status(404).json({ ok: false, error: 'Unknown post type' });
  }
  next();
}

app.get('/api/posts/:type', validateType, (req, res) => {
  const db = readDB();
  const list = [...db[req.params.type]].sort((a, b) => b.createdAt - a.createdAt);
  res.json({ ok: true, posts: list });
});

function validatePostBody(type, body) {
  const schema = SCHEMA[type];
  for (const field of schema.required) {
    if (!body[field] || !String(body[field]).trim()) {
      return `Field "${field}" is required`;
    }
  }
  if (!schema.categories.includes(body.category)) {
    return 'Invalid category';
  }
  return null;
}

app.post('/api/posts/:type', requireAdmin, validateType, (req, res, next) => {
  uploadFields(req, res, (err) => {
    if (err) return res.status(400).json({ ok: false, error: err.message });
    next();
  });
}, async (req, res) => {
  const type = req.params.type;
  const schema = SCHEMA[type];
  const body = req.body || {};

  const validationError = validatePostBody(type, body);
  if (validationError) return res.status(400).json({ ok: false, error: validationError });

  const post = { id: crypto.randomUUID(), createdAt: Date.now() };
  for (const field of schema.fields) {
    post[field] = body[field] ? String(body[field]).trim() : '';
  }
  const videoFile = req.files && req.files.video && req.files.video[0];
  post.video = videoFile ? `/uploads/${videoFile.filename}` : '';
  const imageFiles = (req.files && req.files.images) || [];
  post.images = imageFiles.map((f) => `/uploads/${f.filename}`);

  const db = readDB();
  db[type].push(post);
  await writeDB(db);
  res.status(201).json({ ok: true, post });
});

app.put('/api/posts/:type/:id', requireAdmin, validateType, (req, res, next) => {
  uploadFields(req, res, (err) => {
    if (err) return res.status(400).json({ ok: false, error: err.message });
    next();
  });
}, async (req, res) => {
  const type = req.params.type;
  const schema = SCHEMA[type];
  const body = req.body || {};

  const db = readDB();
  const existing = db[type].find((p) => p.id === req.params.id);
  if (!existing) return res.status(404).json({ ok: false, error: 'Post not found' });

  const validationError = validatePostBody(type, body);
  if (validationError) return res.status(400).json({ ok: false, error: validationError });

  const post = { ...existing };
  for (const field of schema.fields) {
    post[field] = body[field] ? String(body[field]).trim() : '';
  }

  const videoFile = req.files && req.files.video && req.files.video[0];
  if (videoFile) {
    unlinkUpload(existing.video);
    post.video = `/uploads/${videoFile.filename}`;
  }

  const imageFiles = (req.files && req.files.images) || [];
  if (imageFiles.length) {
    (existing.images || []).forEach(unlinkUpload);
    if (existing.image) unlinkUpload(existing.image);
    post.images = imageFiles.map((f) => `/uploads/${f.filename}`);
  }

  db[type] = db[type].map((p) => (p.id === req.params.id ? post : p));
  await writeDB(db);
  res.json({ ok: true, post });
});

app.delete('/api/posts/:type/:id', requireAdmin, validateType, async (req, res) => {
  const type = req.params.type;
  const db = readDB();
  const post = db[type].find((p) => p.id === req.params.id);
  if (!post) return res.status(404).json({ ok: false, error: 'Post not found' });

  db[type] = db[type].filter((p) => p.id !== req.params.id);
  await writeDB(db);

  (post.images || []).forEach(unlinkUpload);
  if (post.image) unlinkUpload(post.image);
  unlinkUpload(post.video);
  res.json({ ok: true });
});

// ---------- Static site ----------
app.get('/tabloadmin', (req, res) => res.sendFile(path.join(SITE_ROOT, 'tabloadmin.html')));
app.use('/uploads', express.static(UPLOADS_DIR, { dotfiles: 'deny' }));
app.use(express.static(SITE_ROOT, { dotfiles: 'deny' }));

app.use((req, res) => res.status(404).send('Not found'));

// Generic error handler — logs the real error server-side but never leaks
// stack traces or file paths to the client.
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ ok: false, error: 'Malformed request body' });
  }
  console.error(err);
  const status = err && err.status && err.status < 500 ? err.status : 500;
  res.status(status).json({ ok: false, error: 'Internal server error' });
});

app.listen(PORT, () => {
  console.log(`TABLO site + admin API running at http://localhost:${PORT}`);
  console.log(`Admin panel: http://localhost:${PORT}/tabloadmin`);
});
