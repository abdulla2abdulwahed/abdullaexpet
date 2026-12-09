// Hero slider: admin API, validation, scheduling, listing links, roles and
// the slides embedded in the homepage.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { setupEnv, Client, PNG_BYTES } = require('./helpers');

setupEnv();
const UPLOADS = process.env.TABLO_UPLOADS_DIR;
const migrations = require('../migrations');
const admins = require('../lib/admins');
const H = require('../lib/hero');
const { createApp } = require('../app');

let server;
let sessionStore;
let base;
let owner;
let editor;

const MP4 = Buffer.concat([Buffer.from('00000018667479706973736f6d0000020069736f6d', 'hex'), Buffer.alloc(64)]);
const MOV = Buffer.concat([Buffer.from('0000001466747970717420200000000071742020', 'hex'), Buffer.alloc(64)]);

function form(fields, files = {}) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  for (const [k, f] of Object.entries(files)) fd.append(k, new Blob([f.bytes], { type: f.type }), f.name);
  return fd;
}
const png = (name = 'bg.png') => ({ bytes: PNG_BYTES, type: 'image/png', name });

async function signIn(username, password) {
  const c = await new Client(base).init();
  const r = await c.post('/api/admin/login', { json: { username, password } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return c;
}

// The slides the homepage embedded for this visitor (null = standard hero).
async function homepageData(client = new Client(base), url = '/') {
  const r = await client.get(url);
  assert.equal(r.status, 200);
  const m = r.data.match(/<script type="application\/json" id="heroData">([\s\S]*?)<\/script>/);
  assert.ok(m, 'heroData script present');
  return { data: JSON.parse(m[1]), html: r.data, headers: r.headers };
}

async function newSlide(client, fields, files = { heroImage: png() }) {
  const r = await client.post('/api/admin/hero/slides', { form: form(fields, files) });
  return r;
}

async function clearSlides() {
  const r = await owner.get('/api/admin/hero');
  for (const s of r.data.slides) await owner.del(`/api/admin/hero/slides/${s.id}`);
}

before(async () => {
  await migrations.run({ log: () => {} });
  await admins.create({ username: 'owner', password: 'Gold-Harbor-77x', role: 'admin' });
  await admins.create({ username: 'editor1', password: 'Cedar-Lantern-42', role: 'editor' });
  const built = createApp();
  sessionStore = built.sessionStore;
  await new Promise((resolve) => {
    server = built.app.listen(0, '127.0.0.1', () => {
      base = `http://127.0.0.1:${server.address().port}`;
      resolve();
    });
  });
  owner = await signIn('owner', 'Gold-Harbor-77x');
  editor = await signIn('editor1', 'Cedar-Lantern-42');
});

after(async () => {
  await new Promise((r) => server.close(r));
  await sessionStore.close();
});

test('without slides the homepage keeps the standard hero', async () => {
  const { data, html, headers } = await homepageData();
  assert.equal(data, null);
  assert.match(html, /data-hero-mode="static"/);
  assert.doesNotMatch(html, /rel="preload" as="image"/);
  assert.equal(headers.get('cache-control'), 'no-cache');
});

test('a slide is created with text in 3 languages and shows on the homepage', async () => {
  const r = await newSlide(editor, {
    title1_ku: 'یەک شوێن، هەموو ئەگەرەکان.',
    title1_en: 'One place. Every possibility.',
    title2_en: '</script><img src=x onerror=alert(1)>',
    kicker_en: 'Erbil',
    buttonText_en: 'Explore',
    buttonLink: 'properties.html',
    priceChip_en: '[PRICE]'
  });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const s = r.data.slide;
  assert.equal(s.state, 'live');
  assert.equal(s.buttonLink, '/properties.html', 'relative page link normalized');
  assert.match(s.image, /^\/uploads\/[0-9a-f-]{36}\.png$/);
  assert.equal(s.createdBy, 'editor1');

  const { data, html } = await homepageData();
  assert.match(html, /data-hero-mode="slider"/);
  assert.match(html, new RegExp(`<link rel="preload" as="image" href="${s.image}"`));
  assert.equal(data.slides.length, 1);
  assert.equal(data.slides[0].title1.ku, 'یەک شوێن، هەموو ئەگەرەکان.');
  assert.deepEqual(data.settings, { autoplay: true, interval: 6, transition: 'fade' });
  // Text can't break out of the embedded JSON.
  assert.doesNotMatch(html.split('id="heroData">')[1].split('</script>')[0], /<\/script|<img/i);
  assert.equal(data.slides[0].title2.en, '</script><img src=x onerror=alert(1)>', 'stored as plain text');
  for (const k of ['createdBy', 'updatedBy', 'visible', 'startDate', 'linkId']) assert.ok(!(k in data.slides[0]), `${k} not public`);
  await clearSlides();
});

test('slide validation', async () => {
  const cases = [
    [{ title1_en: 'No background' }, {}, /background image/],
    [{ title1_en: 'x', buttonLink: 'javascript:alert(1)' }, undefined, /button link/],
    [{ title1_en: 'x', buttonLink: '//evil.example' }, undefined, /button link/],
    [{ title1_en: 'x', buttonText_en: 'Go' }, undefined, /link for the button/],
    [{ title1_en: 'x', startDate: '2026-12-10', endDate: '2026-12-01' }, undefined, /end date/],
    [{ title1_en: 'x', mediaType: 'video' }, undefined, /background video/],
    [{ title1_en: 'x', linkType: 'property', linkId: '00000000-0000-4000-8000-000000000000' }, {}, /listing/]
  ];
  for (const [fields, files, re] of cases) {
    const r = await newSlide(owner, fields, files);
    assert.equal(r.status, 400, JSON.stringify(fields));
    assert.match(r.data.error, re);
  }
  // Hero videos: MP4/WEBM only, checked by content.
  let r = await newSlide(owner, { mediaType: 'video' }, { heroVideo: { bytes: MOV, type: 'video/quicktime', name: 'a.mov' } });
  assert.equal(r.status, 400);
  r = await newSlide(owner, { mediaType: 'video' }, { heroVideo: { bytes: MOV, type: 'video/mp4', name: 'renamed.mp4' } });
  assert.equal(r.status, 400);
  assert.match(r.data.error, /not a real MP4\/WEBM/);
  r = await newSlide(owner, { mediaType: 'video' }, { heroVideo: { bytes: PNG_BYTES, type: 'video/mp4', name: 'fake.mp4' } });
  assert.equal(r.status, 400);
  assert.equal((await owner.get('/api/admin/hero')).data.slides.length, 0);
  assert.deepEqual(fs.readdirSync(UPLOADS).filter((f) => !f.startsWith('.')), [], 'rejected uploads leave no files');
});

test('hidden, scheduled and ended slides are not shown; states are reported', async () => {
  const day = (offset) => new Date(Date.now() + offset * 86400000 + 3 * 3600000).toISOString().slice(0, 10);
  const mk = async (title, extra) => (await newSlide(owner, { title1_en: title, ...extra })).data.slide;
  await mk('Live always', {});
  await mk('Hidden', { visible: '0' });
  await mk('Starts tomorrow', { startDate: day(1) });
  await mk('Ended yesterday', { endDate: day(-1) });
  await mk('Running today', { startDate: day(0), endDate: day(0) });
  const { data } = await homepageData();
  assert.deepEqual(data.slides.map((s) => s.title1.en), ['Live always', 'Running today']);
  const admin = (await editor.get('/api/admin/hero')).data;
  assert.deepEqual(admin.slides.map((s) => s.state), ['live', 'hidden', 'scheduled', 'ended', 'live']);

  // Erbil time decides the day boundaries.
  const s = { visible: true, startDate: '2026-12-01', endDate: '2026-12-01' };
  assert.equal(H.slideState(s, {}, Date.parse('2026-11-30T20:59:59Z')), 'scheduled');
  assert.equal(H.slideState(s, {}, Date.parse('2026-11-30T21:00:00Z')), 'live');
  assert.equal(H.slideState(s, {}, Date.parse('2026-12-01T20:59:59Z')), 'live');
  assert.equal(H.slideState(s, {}, Date.parse('2026-12-01T21:00:00Z')), 'ended');
  await clearSlides();
});

test('a slide linked to a listing uses its data and hides with it', async () => {
  const lr = await owner.post('/api/admin/posts/property', {
    form: form({ title_en: 'Modern Villa', category: 'villa', price: '285000', currency: 'USD' }, { images: png('villa.png') })
  });
  assert.equal(lr.status, 201, JSON.stringify(lr.data));
  const listing = lr.data.post;

  const r = await newSlide(editor, { linkType: 'property', linkId: listing.id, kicker_en: 'Featured' }, {});
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const slide = r.data.slide;
  assert.equal(slide.image, '', 'no own image needed');

  let { data } = await homepageData();
  const pub = data.slides[0].listing;
  assert.equal(pub.title.en, 'Modern Villa');
  assert.equal(pub.price, 285000);
  assert.equal(pub.cover, listing.cover);
  assert.equal(pub.url, '/properties.html');
  assert.ok(!('status' in pub));

  // Listing hidden -> slide not shown; listing deleted -> still not shown,
  // and the slide can still be edited (e.g. turned off).
  await owner.put(`/api/admin/posts/property/${listing.id}`, { json: { status: 'hidden' } });
  ({ data } = await homepageData());
  assert.equal(data, null);
  assert.equal((await owner.get('/api/admin/hero')).data.slides[0].state, 'listing_unavailable');
  await owner.del(`/api/admin/posts/property/${listing.id}`);
  assert.equal((await owner.get('/api/admin/hero')).data.slides[0].state, 'listing_missing');
  const off = await editor.put(`/api/admin/hero/slides/${slide.id}`, { json: { visible: false } });
  assert.equal(off.status, 200, JSON.stringify(off.data));
  assert.equal(off.data.slide.state, 'hidden');
  await clearSlides();
});

test('reorder needs the full, current list of slides', async () => {
  const a = (await newSlide(owner, { title1_en: 'A' })).data.slide;
  const b = (await newSlide(owner, { title1_en: 'B' })).data.slide;
  const c = (await newSlide(owner, { title1_en: 'C' })).data.slide;
  let r = await editor.put('/api/admin/hero/order', { json: { ids: [c.id, a.id] } });
  assert.equal(r.status, 409);
  r = await editor.put('/api/admin/hero/order', { json: { ids: [c.id, a.id, a.id] } });
  assert.equal(r.status, 409);
  r = await editor.put('/api/admin/hero/order', { json: { ids: [c.id, a.id, b.id] } });
  assert.equal(r.status, 200);
  const { data } = await homepageData();
  assert.deepEqual(data.slides.map((s) => s.title1.en), ['C', 'A', 'B']);
  await clearSlides();
});

test('settings and deleting are admin-only; settings are validated', async () => {
  const s = (await newSlide(editor, { title1_en: 'Mine' })).data.slide;
  assert.equal((await editor.del(`/api/admin/hero/slides/${s.id}`)).status, 403);
  assert.equal((await editor.put('/api/admin/hero/settings', { json: { interval: 8 } })).status, 403);
  assert.equal((await owner.put('/api/admin/hero/settings', { json: { interval: 2 } })).status, 400);
  assert.equal((await owner.put('/api/admin/hero/settings', { json: { transition: 'spin' } })).status, 400);
  const r = await owner.put('/api/admin/hero/settings', { json: { autoplay: false, interval: '٨', transition: 'slide' } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.deepEqual(r.data.settings, { autoplay: false, interval: 8, transition: 'slide' });
  const { data } = await homepageData();
  assert.deepEqual(data.settings, { autoplay: false, interval: 8, transition: 'slide' });
  assert.equal((await new Client(base).init().then((c) => c.get('/api/admin/hero'))).status, 401);
  await clearSlides();
});

test('homepage preview of a hidden slide works for signed-in staff only', async () => {
  const s = (await newSlide(owner, { title1_en: 'Draft', visible: '0' })).data.slide;
  const anon = await homepageData(new Client(base), `/?heroPreview=${s.id}`);
  assert.equal(anon.data, null);
  const staff = await homepageData(editor, `/?heroPreview=${s.id}`);
  assert.equal(staff.data.preview, true);
  assert.deepEqual(staff.data.slides.map((x) => x.title1.en), ['Draft']);
  assert.match(staff.headers.get('x-robots-tag'), /noindex/);
  assert.equal(staff.headers.get('cache-control'), 'no-store');
  await clearSlides();
});

test('replaced and deleted media files are removed from disk', async () => {
  const fileOf = (url) => path.join(UPLOADS, path.basename(url));
  const s = (await newSlide(owner, { title1_en: 'Media', mediaType: 'video' }, {
    heroImage: png(),
    heroVideo: { bytes: MP4, type: 'video/mp4', name: 'v.mp4' },
    heroVideoMobile: { bytes: MP4, type: 'video/mp4', name: 'm.mp4' },
    heroRender: png('render.png')
  })).data.slide;
  assert.match(s.video, /\.mp4$/);
  [s.image, s.video, s.videoMobile, s.render].forEach((u) => assert.ok(fs.existsSync(fileOf(u)), u));

  // New image replaces the old one; switching to an image background drops the videos.
  const r = await owner.put(`/api/admin/hero/slides/${s.id}`, { form: form({ mediaType: 'image' }, { heroImage: png('new.png') }) });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const u = r.data.slide;
  assert.notEqual(u.image, s.image);
  assert.equal(u.video, '');
  assert.equal(u.videoMobile, '');
  assert.ok(!fs.existsSync(fileOf(s.image)));
  assert.ok(!fs.existsSync(fileOf(s.video)));
  assert.ok(!fs.existsSync(fileOf(s.videoMobile)));

  const rm = await owner.put(`/api/admin/hero/slides/${s.id}`, { form: form({ removeRender: '1' }) });
  assert.equal(rm.data.slide.render, '');
  assert.ok(!fs.existsSync(fileOf(s.render)));

  assert.equal((await owner.del(`/api/admin/hero/slides/${s.id}`)).status, 200);
  assert.ok(!fs.existsSync(fileOf(u.image)));
});

test('a damaged hero.json does not take the homepage down', async () => {
  const file = path.join(process.env.TABLO_DATA_DIR, 'hero.json');
  const saved = fs.existsSync(file) ? fs.readFileSync(file) : null;
  fs.writeFileSync(file, '{"slides": [');
  const errors = [];
  const orig = console.error;
  console.error = (m) => errors.push(String(m));
  try {
    const { data, html } = await homepageData();
    assert.equal(data, null);
    assert.match(html, /data-hero-mode="static"/);
    assert.ok(errors.some((e) => /hero/.test(e)));
  } finally {
    console.error = orig;
    if (saved) fs.writeFileSync(file, saved);
    else fs.unlinkSync(file);
  }
});
