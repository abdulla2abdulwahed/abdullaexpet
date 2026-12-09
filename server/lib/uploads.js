// Upload handling.
//
//  - Files are first written to a private temp folder (never web-served).
//  - The real type is detected from the file's first bytes ("magic numbers"),
//    not from the name or the browser-reported type. Anything that isn't a
//    JPEG/PNG/WebP image or MP4/MOV/WebM video is rejected and deleted.
//  - Accepted files get a random name with an extension chosen by us from the
//    detected type, then move into uploads/.
//  - uploads/ is served with headers that stop a browser from ever running
//    anything found there (nosniff + sandboxed CSP), and only known media
//    extensions are served at all.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const express = require('express');
const config = require('../config');
const { ensureDir } = require('./store');
const { ValidationError } = require('./validate');

const MB = 1024 * 1024;
// Sized for visitors on mobile data, and to fit nginx's 100 MB request limit
// (client_max_body_size 100M). The admin checks the same caps, and a 95 MB
// total per save, before sending anything (public/admin.js UPLOAD).
const IMAGE_MAX_BYTES = 10 * MB;
const VIDEO_MAX_BYTES = 60 * MB;

// Upload field name -> what it accepts and how many files. Optional `exts`
// narrows the accepted formats; optional `maxBytes` lowers the size cap.
const FIELDS = {
  images: { kind: 'image', maxCount: 30 },
  panoramas: { kind: 'image', maxCount: 12 },
  floorPlan: { kind: 'image', maxCount: 1 },
  heroImage: { kind: 'image', maxCount: 1 },
  ogImage: { kind: 'image', maxCount: 1 },
  photo: { kind: 'image', maxCount: 1 },
  video: { kind: 'video', maxCount: 1 },
  // Homepage slider. Background videos autoplay for every visitor, so they
  // are limited to formats all browsers play (no MOV) and kept smaller.
  heroRender: { kind: 'image', maxCount: 1 },
  heroVideo: { kind: 'video', maxCount: 1, exts: ['.mp4', '.webm'], maxBytes: 40 * MB },
  heroVideoMobile: { kind: 'video', maxCount: 1, exts: ['.mp4', '.webm'], maxBytes: 20 * MB }
};

const IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/webp'];
const VIDEO_MIMES = ['video/mp4', 'video/quicktime', 'video/webm'];
const SERVED_EXTENSIONS = new Set(['.jpg', '.png', '.webp', '.gif', '.mp4', '.mov', '.webm']);

// ISO-BMFF brands that are images (HEIC/AVIF), not video, despite the 'ftyp' box.
const IMAGE_BMFF_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1', 'avif', 'avis']);

function sniff(file) {
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.alloc(16);
  let n;
  try {
    n = fs.readSync(fd, buf, 0, 16, 0);
  } finally {
    fs.closeSync(fd);
  }
  const b = buf.subarray(0, n);
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { kind: 'image', ext: '.jpg', mime: 'image/jpeg' };
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { kind: 'image', ext: '.png', mime: 'image/png' };
  }
  if (b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') {
    return { kind: 'image', ext: '.webp', mime: 'image/webp' };
  }
  if (b.length >= 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) {
    return { kind: 'video', ext: '.webm', mime: 'video/webm' };
  }
  if (b.length >= 12 && b.toString('latin1', 4, 8) === 'ftyp') {
    const brand = b.toString('latin1', 8, 12).trim().toLowerCase();
    if (IMAGE_BMFF_BRANDS.has(brand)) return null;
    if (brand === 'qt') return { kind: 'video', ext: '.mov', mime: 'video/quicktime' };
    return { kind: 'video', ext: '.mp4', mime: 'video/mp4' };
  }
  return null;
}

function formatError(spec) {
  if (spec.kind === 'image') return 'Only JPEG, PNG or WEBP images are allowed';
  return spec.exts ? 'Only MP4 or WEBM videos are allowed here' : 'Only MP4, MOV or WEBM videos are allowed';
}

function removeQuietly(file) {
  if (file) fs.unlink(file, () => {});
}

function makeMulter() {
  ensureDir(config.UPLOAD_TMP_DIR);
  const storage = multer.diskStorage({
    // Re-created if missing (e.g. someone cleaned out the data folder).
    destination: (req, file, cb) => {
      try {
        ensureDir(config.UPLOAD_TMP_DIR);
        cb(null, config.UPLOAD_TMP_DIR);
      } catch (err) {
        cb(err);
      }
    },
    filename: (req, file, cb) => cb(null, `${crypto.randomUUID()}.upload`)
  });
  return multer({
    storage,
    limits: { fileSize: VIDEO_MAX_BYTES, files: 60, fields: 300, fieldSize: 200 * 1024, parts: 400 },
    fileFilter: (req, file, cb) => {
      const spec = FIELDS[file.fieldname];
      if (!spec) return cb(new ValidationError(`Unexpected upload field "${file.fieldname}"`));
      // First, cheap gate on the browser-reported type; the real check happens
      // after the bytes arrive (see verifyAndStore).
      let allowed = spec.kind === 'video' ? VIDEO_MIMES : IMAGE_MIMES;
      if (spec.exts && spec.exts.every((e) => e !== '.mov')) allowed = allowed.filter((m) => m !== 'video/quicktime');
      if (!allowed.includes(file.mimetype)) return cb(new ValidationError(formatError(spec)));
      cb(null, true);
    }
  });
}

let multerInstance;
function parseUploads(allowedFields) {
  return (req, res, next) => {
    if (!multerInstance) multerInstance = makeMulter();
    const fields = allowedFields.map((name) => ({ name, maxCount: FIELDS[name].maxCount }));
    multerInstance.fields(fields)(req, res, (err) => {
      if (!err) return next();
      cleanupRequestFiles(req);
      if (err instanceof multer.MulterError) {
        const msg = err.code === 'LIMIT_FILE_SIZE'
          ? `A file is too large (max ${VIDEO_MAX_BYTES / MB} MB for video, ${IMAGE_MAX_BYTES / MB} MB for images)`
          : err.code === 'LIMIT_UNEXPECTED_FILE'
            ? `Too many files for "${err.field}"`
            : `Upload rejected (${err.code})`;
        return res.status(400).json({ ok: false, error: msg });
      }
      if (err instanceof ValidationError) return res.status(400).json({ ok: false, error: err.message });
      next(err);
    });
  };
}

function requestFiles(req) {
  const out = [];
  if (req.files && typeof req.files === 'object') {
    for (const list of Object.values(req.files)) out.push(...list);
  }
  return out;
}

function cleanupRequestFiles(req) {
  requestFiles(req).forEach((f) => removeQuietly(f.path));
}

// Verifies every uploaded file's real type and moves accepted files into
// uploads/. All-or-nothing: if any file fails, every temp file is deleted and
// nothing is kept. Returns { fieldName: ['/uploads/<name>.<ext>', ...] }.
function verifyAndStore(req) {
  const files = requestFiles(req);
  const checked = [];
  try {
    for (const f of files) {
      const spec = FIELDS[f.fieldname];
      const detected = sniff(f.path);
      const formats = spec.exts ? 'MP4/WEBM video' : spec.kind === 'video' ? 'MP4/MOV/WEBM video' : 'JPEG/PNG/WEBP image';
      if (!detected || detected.kind !== spec.kind || (spec.exts && !spec.exts.includes(detected.ext))) {
        throw new ValidationError(`"${f.originalname}" is not a real ${formats}`);
      }
      if (detected.kind === 'image' && f.size > IMAGE_MAX_BYTES) {
        throw new ValidationError(`"${f.originalname}" is too large (max ${IMAGE_MAX_BYTES / MB} MB per image)`);
      }
      if (spec.maxBytes && f.size > spec.maxBytes) {
        throw new ValidationError(`"${f.originalname}" is too large (max ${spec.maxBytes / MB} MB here)`);
      }
      checked.push({ f, detected });
    }
  } catch (err) {
    cleanupRequestFiles(req);
    throw err;
  }
  ensureDir(config.UPLOADS_DIR);
  const result = {};
  for (const { f, detected } of checked) {
    const name = `${crypto.randomUUID()}${detected.ext}`;
    fs.renameSync(f.path, path.join(config.UPLOADS_DIR, name));
    (result[f.fieldname] = result[f.fieldname] || []).push(`/uploads/${name}`);
  }
  return result;
}

function unlinkUpload(urlPath) {
  if (typeof urlPath !== 'string' || !urlPath.startsWith('/uploads/')) return;
  const name = path.basename(urlPath);
  if (!name || name.startsWith('.')) return;
  removeQuietly(path.join(config.UPLOADS_DIR, name));
}

function isOwnUpload(urlPath) {
  return typeof urlPath === 'string' && /^\/uploads\/[0-9a-f-]{36}\.(jpg|png|webp|gif|mp4|mov|webm)$/i.test(urlPath);
}

// Static handler for /uploads with hardened headers.
function serveUploads() {
  const statik = express.static(config.UPLOADS_DIR, {
    dotfiles: 'deny',
    index: false,
    fallthrough: true,
    maxAge: '365d',
    immutable: true, // names are random, so a file at a given URL never changes
    setHeaders(res) {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox");
      res.setHeader('Cross-Origin-Resource-Policy', 'same-site');
    }
  });
  return (req, res, next) => {
    if (!SERVED_EXTENSIONS.has(path.extname(req.path).toLowerCase())) return res.status(404).send('Not found');
    statik(req, res, next);
  };
}

module.exports = {
  FIELDS,
  IMAGE_MAX_BYTES,
  VIDEO_MAX_BYTES,
  sniff,
  parseUploads,
  verifyAndStore,
  cleanupRequestFiles,
  unlinkUpload,
  isOwnUpload,
  serveUploads
};
