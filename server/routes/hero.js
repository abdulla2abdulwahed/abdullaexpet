// Homepage hero slider.
//   Admin:  GET    /api/admin/hero                 slides (with live/scheduled/... state) + settings
//           POST   /api/admin/hero/slides          create (multipart form)
//           PUT    /api/admin/hero/slides/:id      update: only the fields sent change (multipart or JSON)
//           DELETE /api/admin/hero/slides/:id      admin role only
//           PUT    /api/admin/hero/order           { ids: [...] } new order
//           PUT    /api/admin/hero/settings        { autoplay, interval, transition }, admin role only
//   Public: GET / and /index.html get the live slides embedded in the page
//           (see homePage), so the slider shows without an extra request.
const fs = require('fs');
const path = require('path');
const express = require('express');
const config = require('../config');
const { files, listings } = require('../db');
const H = require('../lib/hero');
const { ValidationError, isUuid } = require('../lib/validate');
const { parseUploads, verifyAndStore, cleanupRequestFiles, unlinkUpload } = require('../lib/uploads');
const { requireStaff, requireAdminRole, currentAdmin } = require('../lib/auth');

function load() {
  return H.normalizeData(files.hero.get());
}

function validateId(req, res, next) {
  if (!isUuid(req.params.id)) return res.status(404).json({ ok: false, error: 'Slide not found' });
  next();
}

function adminRouter() {
  const r = express.Router();
  const uploads = parseUploads(H.UPLOAD_FIELDS);

  r.get('/', requireStaff, (req, res) => {
    const data = load();
    const db = listings();
    const now = Date.now();
    res.json({
      ok: true,
      settings: data.settings,
      slides: data.slides.map((s) => H.forAdmin(s, db, now)),
      limits: { maxSlides: H.MAX_SLIDES, interval: H.INTERVAL }
    });
  });

  r.post('/slides', requireStaff, uploads, async (req, res, next) => {
    let stored = {};
    try {
      const data = load();
      if (data.slides.length >= H.MAX_SLIDES) {
        throw new ValidationError(`You can have up to ${H.MAX_SLIDES} slides. Delete one first.`);
      }
      stored = verifyAndStore(req);
      const db = listings();
      const { slide, removedFiles } = H.createSlide(req.body || {}, stored, { db, user: req.admin.username });
      data.slides.push(slide);
      await files.hero.save(data);
      H.deleteFiles(removedFiles);
      res.status(201).json({ ok: true, slide: H.forAdmin(slide, db) });
    } catch (err) {
      cleanupRequestFiles(req);
      Object.values(stored).flat().forEach(unlinkUpload);
      next(err);
    }
  });

  r.put('/slides/:id', requireStaff, validateId, uploads, async (req, res, next) => {
    let stored = {};
    try {
      const data = load();
      const idx = data.slides.findIndex((s) => s.id === req.params.id);
      if (idx === -1) {
        cleanupRequestFiles(req);
        return res.status(404).json({ ok: false, error: 'Slide not found' });
      }
      stored = verifyAndStore(req);
      const db = listings();
      const { slide, removedFiles } = H.updateSlide(data.slides[idx], req.body || {}, stored, { db, user: req.admin.username });
      data.slides[idx] = slide;
      await files.hero.save(data);
      // Replaced files are deleted only once the new data is safely on disk.
      H.deleteFiles(removedFiles);
      res.json({ ok: true, slide: H.forAdmin(slide, db) });
    } catch (err) {
      cleanupRequestFiles(req);
      Object.values(stored).flat().forEach(unlinkUpload);
      next(err);
    }
  });

  r.delete('/slides/:id', requireAdminRole, validateId, async (req, res, next) => {
    try {
      const data = load();
      const slide = data.slides.find((s) => s.id === req.params.id);
      if (!slide) return res.status(404).json({ ok: false, error: 'Slide not found' });
      data.slides = data.slides.filter((s) => s.id !== slide.id);
      await files.hero.save(data);
      H.deleteFiles(H.mediaFiles(slide));
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  r.put('/order', requireStaff, async (req, res, next) => {
    try {
      const data = load();
      data.slides = H.reorder(data.slides, req.body && req.body.ids);
      await files.hero.save(data);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  r.put('/settings', requireAdminRole, async (req, res, next) => {
    try {
      const data = load();
      data.settings = H.readSettings(req.body || {}, data.settings);
      await files.hero.save(data);
      res.json({ ok: true, settings: data.settings });
    } catch (err) {
      next(err);
    }
  });

  r.use((err, req, res, next) => {
    if (err instanceof ValidationError) return res.status(400).json({ ok: false, error: err.message, field: err.field });
    if (err instanceof H.ConflictError) return res.status(409).json({ ok: false, error: err.message });
    next(err);
  });

  return r;
}

// ---------- Homepage ----------
// index.html carries three markers that are filled in here:
//   data-hero-mode="static"  -> "slider" when there are live slides (CSS then
//                               hides the fallback hero before any script runs)
//   <script id="heroData">   -> the slides as JSON
//   <!--HERO_PRELOAD-->      -> a preload hint for the first slide's image
const MODE_MARK = 'data-hero-mode="static"';
const DATA_RE = /<script type="application\/json" id="heroData">[\s\S]*?<\/script>/;
const PRELOAD_MARK = '<!--HERO_PRELOAD-->';

// JSON inside a <script> must never contain "</script>" or similar.
function jsonForHtml(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function escapeAttr(s) {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function homePage() {
  const file = path.join(config.SITE_ROOT, 'index.html');
  let cached = { mtimeMs: -1, html: '' };
  function template() {
    const { mtimeMs } = fs.statSync(file);
    if (mtimeMs !== cached.mtimeMs) cached = { mtimeMs, html: fs.readFileSync(file, 'utf8') };
    return cached.html;
  }

  return (req, res, next) => {
    let html;
    try {
      html = template();
    } catch (err) {
      return next(err);
    }
    const previewId = isUuid(req.query.heroPreview) && currentAdmin(req) ? req.query.heroPreview : null;
    let data = null;
    try {
      data = H.publicData(files.hero.get(), listings(), { previewId });
    } catch (err) {
      // A damaged hero.json must not take the homepage down: show the
      // standard hero and leave the details in the server log.
      console.error(`[hero] ${err.message}`);
    }
    if (data && data.slides.length) {
      html = html
        .replace(MODE_MARK, 'data-hero-mode="slider"')
        .replace(DATA_RE, () => `<script type="application/json" id="heroData">${jsonForHtml(data)}</script>`);
      const first = data.slides[0];
      const img = first.image || (first.listing && first.listing.cover);
      if (img) html = html.replace(PRELOAD_MARK, () => `<link rel="preload" as="image" href="${escapeAttr(img)}" fetchpriority="high" />`);
    }
    // Revalidate on every visit so scheduled slides start and stop on time.
    res.setHeader('Cache-Control', previewId ? 'no-store' : 'no-cache');
    if (previewId) res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.type('html').send(html);
  };
}

module.exports = { adminRouter, homePage, jsonForHtml };
