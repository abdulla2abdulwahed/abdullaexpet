// End-to-end tests of the phase 1 security work against a real server on a
// random port, using a throwaway data folder.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { setupEnv, Client, PNG_BYTES } = require('./helpers');

setupEnv();
const migrations = require('../migrations');
const admins = require('../lib/admins');
const totp = require('../lib/totp');
const { createApp } = require('../app');

let server;
let sessionStore;
let base;
const OWNER_PW = 'correct-horse-battery';

function listen() {
  const built = createApp();
  sessionStore = built.sessionStore;
  return new Promise((resolve) => {
    server = built.app.listen(0, '127.0.0.1', () => {
      base = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
}

async function stop() {
  await new Promise((r) => server.close(r));
  await sessionStore.close();
}

async function signIn(username, password) {
  const c = await new Client(base).init();
  const r = await c.post('/api/admin/login', { json: { username, password } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return c;
}

before(async () => {
  await migrations.run({ log: () => {} });
  await admins.create({ username: 'owner', password: OWNER_PW, role: 'admin' });
  await admins.create({ username: 'editor1', password: 'editor-password-1', role: 'editor' });
  await admins.create({ username: 'locktest', password: 'lock-test-password', role: 'editor' });
  await listen();
});

after(stop);

test('security headers are set on pages', async () => {
  const r = await new Client(base).get('/');
  const csp = r.headers.get('content-security-policy');
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /script-src 'self'/);
  assert.match(csp, /object-src 'none'/);
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.match(r.headers.get('strict-transport-security'), /max-age=/);
  assert.match(r.headers.get('permissions-policy'), /camera=\(\)/);
  assert.equal(r.headers.get('x-powered-by'), null);
});

test('admin page and API are marked noindex and no-store', async () => {
  const c = new Client(base);
  for (const url of ['/tabloadmin', '/api/admin/session']) {
    const r = await c.get(url);
    assert.match(r.headers.get('x-robots-tag'), /noindex/, url);
    assert.equal(r.headers.get('cache-control'), 'no-store', url);
  }
});

test('state-changing requests without a CSRF token are rejected', async () => {
  const c = new Client(base);
  const r = await c.post('/api/admin/login', { json: { username: 'owner', password: OWNER_PW }, csrf: false });
  assert.equal(r.status, 403);
  assert.equal(r.data.code, 'csrf');
});

test('cross-site requests are rejected even with a valid token', async () => {
  const c = await new Client(base).init();
  let r = await c.post('/api/admin/login', { json: { username: 'owner', password: OWNER_PW }, headers: { 'sec-fetch-site': 'cross-site' } });
  assert.equal(r.status, 403);
  r = await c.post('/api/admin/login', { json: { username: 'owner', password: OWNER_PW }, headers: { origin: 'https://evil.example' } });
  assert.equal(r.status, 403);
});

test('wrong password is refused, and 5 failures lock the account', async () => {
  const c = await new Client(base).init();
  for (let i = 1; i <= 4; i++) {
    const r = await c.post('/api/admin/login', { json: { username: 'locktest', password: 'wrong-password' } });
    assert.equal(r.status, 401, `attempt ${i}`);
    assert.equal(r.data.error, 'Incorrect username or password');
  }
  let r = await c.post('/api/admin/login', { json: { username: 'locktest', password: 'wrong-password' } });
  assert.equal(r.status, 429);
  assert.match(r.data.error, /locked/);
  // Even the right password is refused while locked.
  r = await c.post('/api/admin/login', { json: { username: 'LockTest', password: 'lock-test-password' } });
  assert.equal(r.status, 429);
});

test('unknown usernames lock the same way (no username probing)', async () => {
  const c = await new Client(base).init();
  for (let i = 1; i <= 4; i++) {
    const r = await c.post('/api/admin/login', { json: { username: 'ghost', password: 'whatever-123' } });
    assert.equal(r.status, 401);
    assert.equal(r.data.error, 'Incorrect username or password');
  }
  const r = await c.post('/api/admin/login', { json: { username: 'ghost', password: 'whatever-123' } });
  assert.equal(r.status, 429);
});

test('failed logins are logged without storing what was typed for unknown users', async () => {
  // The log is written asynchronously after each response: wait for it.
  const file = path.join(process.env.TABLO_DATA_DIR, 'logins.json');
  let logins = [];
  let ghost = [];
  for (let i = 0; i < 40; i++) {
    logins = JSON.parse(fs.readFileSync(file, 'utf8'));
    ghost = logins.filter((l) => l.identifier.includes('unknown user'));
    if (ghost.length >= 4) break;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.ok(ghost.length >= 4);
  assert.ok(ghost.every((l) => !l.identifier.includes('ghost')));
  assert.ok(logins.some((l) => l.identifier === 'locktest' && !l.success));
});

test('sign in, session info, sign out', async () => {
  const c = await signIn('owner', OWNER_PW);
  let r = await c.get('/api/admin/session');
  assert.equal(r.data.loggedIn, true);
  assert.equal(r.data.user.username, 'owner');
  assert.equal(r.data.user.role, 'admin');
  assert.equal(r.data.user.passwordHash, undefined);
  r = await c.post('/api/admin/logout');
  assert.equal(r.status, 200);
  r = await c.get('/api/admin/session');
  assert.equal(r.data.loggedIn, false);
  r = await c.get('/api/admin/posts/property');
  assert.equal(r.status, 401);
});

test('session cookie is HttpOnly and SameSite=Lax', async () => {
  const c = await new Client(base);
  const res = await fetch(`${base}/api/csrf`);
  const cookie = res.headers.getSetCookie().find((s) => s.startsWith('tablo.sid='));
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=Lax/i);
  void c;
});

test('session cookie is Secure when the request came over HTTPS (behind the proxy)', async () => {
  const res = await fetch(`${base}/api/csrf`, { headers: { 'x-forwarded-proto': 'https' } });
  const cookie = res.headers.getSetCookie().find((s) => s.startsWith('tablo.sid='));
  assert.match(cookie, /;\s*Secure/i);
});

test('two-factor sign-in: setup, enable, required at login, replay refused', async () => {
  const c = await signIn('editor1', 'editor-password-1');
  let r = await c.post('/api/admin/account/2fa/setup');
  assert.equal(r.status, 200);
  assert.match(r.data.otpauthUrl, /^otpauth:\/\/totp\//);
  assert.match(r.data.qrSvg, /^<svg/);
  const secret = r.data.secret;

  r = await c.post('/api/admin/account/2fa/enable', { json: { code: '000000' } });
  assert.equal(r.status, 400);
  r = await c.post('/api/admin/account/2fa/enable', { json: { code: totp.generate(secret) } });
  assert.equal(r.status, 200);

  // Stored encrypted, never in plain text.
  const stored = admins.findByUsername('editor1');
  assert.equal(stored.totpEnabled, true);
  assert.ok(!JSON.stringify(stored).includes(secret));

  const c2 = await new Client(base).init();
  r = await c2.post('/api/admin/login', { json: { username: 'editor1', password: 'editor-password-1' } });
  assert.equal(r.data.needs2fa, true);
  r = await c2.get('/api/admin/posts/property');
  assert.equal(r.status, 401, 'password alone must not grant access');
  r = await c2.post('/api/admin/login/2fa', { json: { code: '123456' } });
  assert.equal(r.status, 401);
  // The code used to enable 2FA was this time-step; use the next one.
  const nextCode = totp.generate(secret, Date.now() + 30000);
  r = await c2.post('/api/admin/login/2fa', { json: { code: nextCode } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  r = await c2.get('/api/admin/posts/property');
  assert.equal(r.status, 200);

  // Replaying the same code in a new sign-in fails.
  const c3 = await new Client(base).init();
  await c3.post('/api/admin/login', { json: { username: 'editor1', password: 'editor-password-1' } });
  r = await c3.post('/api/admin/login/2fa', { json: { code: nextCode } });
  assert.equal(r.status, 401);
});

test('editors cannot delete listings or see the login log', async () => {
  const owner = await signIn('owner', OWNER_PW);
  const fd = new FormData();
  fd.append('title_en', 'Delete test');
  fd.append('category', 'villa');
  let r = await owner.post('/api/admin/posts/property', { form: fd });
  assert.equal(r.status, 201);
  const id = r.data.post.id;

  await admins.create({ username: 'editor2', password: 'editor-password-2', role: 'editor' });
  const ed = await signIn('editor2', 'editor-password-2');
  r = await ed.del(`/api/admin/posts/property/${id}`);
  assert.equal(r.status, 403);
  r = await ed.get('/api/admin/analytics');
  assert.equal(r.status, 200);
  assert.equal(r.data.stats.recentLogins, undefined);
  r = await ed.del('/api/admin/analytics/logins');
  assert.equal(r.status, 403);

  r = await owner.get('/api/admin/analytics');
  assert.ok(Array.isArray(r.data.stats.recentLogins));
  r = await owner.del(`/api/admin/posts/property/${id}`);
  assert.equal(r.status, 200);
});

test('listings: price + new fields, partial updates, public visibility', async () => {
  const c = await signIn('owner', OWNER_PW);
  const fd = new FormData();
  fd.append('title_ku', 'ڤێلای نموونە');
  fd.append('title_en', 'Sample Villa');
  fd.append('description_en', 'Line one\nLine two');
  fd.append('category', 'villa');
  fd.append('dealType', 'rent');
  fd.append('price', '١,٢٥٠'); // Eastern Arabic digits + comma
  fd.append('currency', 'USD');
  fd.append('city', 'erbil');
  fd.append('beds', '4');
  fd.append('featured', '0');
  fd.append('featured', 'on');
  fd.append('features', 'pool');
  fd.append('features', 'generator');
  let r = await c.post('/api/admin/posts/property', { form: fd });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const p = r.data.post;
  assert.equal(p.price, 1250);
  assert.equal(p.featured, true);
  assert.equal(p.status, 'active');
  assert.equal(p.slug, 'sample-villa');
  assert.deepEqual(p.features, ['pool', 'generator']);
  assert.equal(p.title.ku, 'ڤێلای نموونە');

  // Partial update: only the status changes, everything else stays.
  const upd = new FormData();
  upd.append('status', 'hidden');
  r = await c.put(`/api/admin/posts/property/${p.id}`, { form: upd });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.post.status, 'hidden');
  assert.equal(r.data.post.price, 1250);
  assert.equal(r.data.post.title.ku, 'ڤێلای نموونە');
  assert.deepEqual(r.data.post.features, ['pool', 'generator']);

  // Updating one language keeps the others.
  const upd2 = new FormData();
  upd2.append('title_ar', 'فيلا نموذجية');
  r = await c.put(`/api/admin/posts/property/${p.id}`, { form: upd2 });
  assert.equal(r.data.post.title.ku, 'ڤێلای نموونە');
  assert.equal(r.data.post.title.ar, 'فيلا نموذجية');

  const pub = new Client(base);
  r = await pub.get('/api/posts/property');
  assert.ok(!r.data.posts.some((x) => x.id === p.id), 'hidden listing must not be public');

  const show = new FormData();
  show.append('status', 'active');
  await c.put(`/api/admin/posts/property/${p.id}`, { form: show });
  r = await pub.get('/api/posts/property');
  const listed = r.data.posts.find((x) => x.id === p.id);
  assert.ok(listed);
  assert.equal(listed.createdBy, undefined, 'private fields stripped');
  assert.deepEqual(listed.cityName, { ku: 'هەولێر', ar: 'أربيل', en: 'Erbil' });
});

test('listing detail: by slug or id; sold stays viewable, hidden is 404', async () => {
  const c = await signIn('owner', OWNER_PW);
  const fd = new FormData();
  fd.append('title_en', 'Detail Test House');
  fd.append('category', 'villa');
  let r = await c.post('/api/admin/posts/property', { form: fd });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const p = r.data.post;
  const pub = new Client(base);

  r = await pub.get(`/api/posts/property/${p.slug}`);
  assert.equal(r.status, 200);
  assert.equal(r.data.post.id, p.id);
  assert.equal(r.data.post.createdBy, undefined, 'private fields stripped');
  r = await pub.get(`/api/posts/property/${p.id}`);
  assert.equal(r.data.post.slug, p.slug);

  const sold = new FormData();
  sold.append('status', 'sold');
  await c.put(`/api/admin/posts/property/${p.id}`, { form: sold });
  r = await pub.get(`/api/posts/property/${p.slug}`);
  assert.equal(r.status, 200, 'sold listing keeps its page');
  assert.equal(r.data.post.status, 'sold');
  r = await pub.get('/api/posts/property');
  assert.ok(!r.data.posts.some((x) => x.id === p.id), 'sold listing is not in the list');

  const hide = new FormData();
  hide.append('status', 'hidden');
  await c.put(`/api/admin/posts/property/${p.id}`, { form: hide });
  r = await pub.get(`/api/posts/property/${p.slug}`);
  assert.equal(r.status, 404);
  r = await pub.get('/api/posts/property/no-such-thing');
  assert.equal(r.status, 404);
  r = await pub.get('/api/posts/nope/x');
  assert.equal(r.status, 404);
});

test('listings: bad input is rejected with a clear message', async () => {
  const c = await signIn('owner', OWNER_PW);
  const cases = [
    [{ category: 'villa' }, /title/i],
    [{ title_en: 'X', category: 'castle' }, /category/i],
    [{ title_en: 'X', category: 'villa', price: 'abc' }, /price/i],
    [{ title_en: 'X', category: 'villa', price: '-5' }, /price/i],
    [{ title_en: 'X', category: 'villa', city: 'atlantis' }, /city/i],
    [{ title_en: 'X', category: 'villa', tourUrl: 'javascript:alert(1)' }, /tourUrl/i],
    [{ title_en: 'X', category: 'villa', tourUrl: 'https://evil.example/tour' }, /not supported/i],
    [{ title_en: 'X', category: 'villa', currency: 'EUR' }, /currency/i]
  ];
  for (const [fields, msg] of cases) {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.append(k, v);
    const r = await c.post('/api/admin/posts/property', { form: fd });
    assert.equal(r.status, 400, JSON.stringify(fields));
    assert.match(r.data.error, msg, JSON.stringify(fields));
  }
});

test('script tags in text are stored as plain text, never as HTML', async () => {
  const c = await signIn('owner', OWNER_PW);
  const fd = new FormData();
  fd.append('title_en', '<script>alert(1)</script>');
  fd.append('category', 'villa');
  const r = await c.post('/api/admin/posts/property', { form: fd });
  assert.equal(r.status, 201);
  // Stored verbatim as text; every renderer escapes it (textContent / escapeHtml).
  assert.equal(r.data.post.title.en, '<script>alert(1)</script>');
  assert.equal(r.data.post.slug, 'script-alert-1-script');
});

test('uploads: real file type is checked, not the name or browser-reported type', async () => {
  const c = await signIn('owner', OWNER_PW);
  const tmpDir = path.join(process.env.TABLO_DATA_DIR, 'tmp-uploads');

  // A script disguised as a JPEG.
  let fd = new FormData();
  fd.append('title_en', 'Upload test');
  fd.append('category', 'villa');
  fd.append('images', new Blob(['<?php system($_GET["c"]); ?>'], { type: 'image/jpeg' }), 'photo.jpg');
  let r = await c.post('/api/admin/posts/property', { form: fd });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /not a real/);
  assert.deepEqual(fs.readdirSync(tmpDir), [], 'rejected temp file deleted');

  // Wrong browser-reported type is refused up front.
  fd = new FormData();
  fd.append('title_en', 'Upload test');
  fd.append('category', 'villa');
  fd.append('images', new Blob(['#!/bin/sh'], { type: 'application/x-sh' }), 'run.sh');
  r = await c.post('/api/admin/posts/property', { form: fd });
  assert.equal(r.status, 400);

  // A real PNG with a misleading name is accepted and renamed .png.
  fd = new FormData();
  fd.append('title_en', 'Upload test');
  fd.append('category', 'villa');
  fd.append('images', new Blob([PNG_BYTES], { type: 'image/jpeg' }), 'evil.php.jpg');
  r = await c.post('/api/admin/posts/property', { form: fd });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const url = r.data.post.images[0];
  assert.match(url, /^\/uploads\/[0-9a-f-]{36}\.png$/);
  assert.equal(r.data.post.cover, url);
  assert.ok(fs.existsSync(path.join(process.env.TABLO_UPLOADS_DIR, path.basename(url))));
  assert.deepEqual(fs.readdirSync(tmpDir), []);

  // Served with sandboxing headers.
  const res = await fetch(base + url);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-security-policy'), /sandbox/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');

  // Non-media files in uploads/ are never served.
  fs.writeFileSync(path.join(process.env.TABLO_UPLOADS_DIR, 'x.html'), '<script>1</script>');
  assert.equal((await fetch(`${base}/uploads/x.html`)).status, 404);
});

test('gallery: keep/reorder existing photos, choose the cover, removed files deleted', async () => {
  const c = await signIn('owner', OWNER_PW);
  const fd = new FormData();
  fd.append('title_en', 'Gallery test');
  fd.append('category', 'villa');
  for (let i = 0; i < 3; i++) fd.append('images', new Blob([PNG_BYTES], { type: 'image/png' }), `p${i}.png`);
  let r = await c.post('/api/admin/posts/property', { form: fd });
  const [a, b, d] = r.data.post.images;

  const upd = new FormData();
  upd.append('keepImages', JSON.stringify([d, a]));
  upd.append('cover', a);
  r = await c.put(`/api/admin/posts/property/${r.data.post.id}`, { form: upd });
  assert.deepEqual(r.data.post.images, [d, a]);
  assert.equal(r.data.post.cover, a);
  await new Promise((res) => setTimeout(res, 100));
  assert.equal(fs.existsSync(path.join(process.env.TABLO_UPLOADS_DIR, path.basename(b))), false, 'removed photo deleted');
});

test('changing the password signs out other sessions', async () => {
  await admins.create({ username: 'pwchange', password: 'first-password-1', role: 'editor' });
  const s1 = await signIn('pwchange', 'first-password-1');
  const s2 = await signIn('pwchange', 'first-password-1');
  let r = await s1.post('/api/admin/account/password', { json: { currentPassword: 'first-password-1', newPassword: 'second-password-2' } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  r = await s1.get('/api/admin/session');
  assert.equal(r.data.loggedIn, true, 'the session that changed it stays signed in');
  r = await s2.get('/api/admin/session');
  assert.equal(r.data.loggedIn, false, 'other sessions are signed out');
});

test('sessions survive a server restart', async () => {
  const c = await signIn('owner', OWNER_PW);
  await stop();
  await listen();
  c.base = base;
  const r = await c.get('/api/admin/session');
  assert.equal(r.data.loggedIn, true);
  const raw = fs.readFileSync(path.join(process.env.TABLO_DATA_DIR, 'sessions.json'), 'utf8');
  const sid = decodeURIComponent(c.cookies['tablo.sid']).slice(2).split('.')[0];
  assert.ok(!raw.includes(sid), 'raw session IDs are not stored on disk');
});
