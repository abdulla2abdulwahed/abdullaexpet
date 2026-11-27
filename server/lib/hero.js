// Homepage hero slider: slides and global settings, stored in data/hero.json.
//
// A slide has a background image or video (plus an optional lighter video for
// phones), an optional 3D render image, and text in three languages. It can be
// linked to a listing: an empty title, image, price chip or button link is
// then taken from that listing when the page is shown, so it stays in sync
// with the listing, and the slide disappears while the listing isn't public
// (hidden, sold, rented or deleted). Optional start/end dates, in Erbil time,
// make seasonal slides appear and disappear on their own.
const crypto = require('crypto');
const V = require('./validate');
const L = require('./listings');
const { isOwnUpload, unlinkUpload } = require('./uploads');

const TRANSITIONS = ['fade', 'slide'];
const MEDIA_TYPES = ['image', 'video'];
const LINK_TYPES = ['property', 'travel', 'car'];
const DEFAULT_SETTINGS = Object.freeze({ autoplay: true, interval: 6, transition: 'fade' });
const INTERVAL = { min: 3, max: 30 };
const MAX_SLIDES = 20;
const ERBIL_UTC_OFFSET = '+03:00'; // Asia/Baghdad: UTC+3 all year, no daylight saving

// Text fields (each stored as { ku, ar, en }) and their max lengths.
const TEXT = { kicker: 80, title1: 80, title2: 80, subtitle: 280, buttonText: 40, priceChip: 60 };

// Slide property -> upload field, and the checkbox the form sends to remove it.
const MEDIA = {
  image: { upload: 'heroImage', remove: 'removeImage' },
  video: { upload: 'heroVideo', remove: 'removeVideo' },
  videoMobile: { upload: 'heroVideoMobile', remove: 'removeVideoMobile' },
  render: { upload: 'heroRender', remove: 'removeRender' }
};
const UPLOAD_FIELDS = Object.values(MEDIA).map((m) => m.upload);

// Until listing detail pages exist (phase 4), a linked slide's button opens
// the listing's section page.
const LISTING_PAGES = { property: '/properties.html', travel: '/travel.html', car: '/cars.html' };

class ConflictError extends Error {
  constructor(message) {
    super(message);
    this.status = 409;
  }
}

const has = (b, k) => Object.prototype.hasOwnProperty.call(b, k);

function emptyData() {
  return { settings: { ...DEFAULT_SETTINGS }, slides: [] };
}

function normalizeData(raw) {
  const d = raw && typeof raw === 'object' ? raw : emptyData();
  if (!Array.isArray(d.slides)) d.slides = [];
  d.settings = { ...DEFAULT_SETTINGS, ...(d.settings || {}) };
  return d;
}

function defaults() {
  const s = {
    visible: true,
    mediaType: 'image',
    image: '',
    video: '',
    videoMobile: '',
    render: '',
    buttonLink: '',
    linkType: '',
    linkId: '',
    startDate: '',
    endDate: ''
  };
  for (const k of Object.keys(TEXT)) s[k] = { ku: '', ar: '', en: '' };
  return s;
}

// A page on this site ("/properties.html", "travel.html") or a full https link.
function toLink(value, field = 'buttonLink') {
  const raw = V.cleanLine(value, 500);
  if (!raw) return '';
  const bad = () => new V.ValidationError(
    'The button link must be a page on this site (like /properties.html) or a full link starting with https://',
    field
  );
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) {
    try {
      return V.toUrl(raw, { field });
    } catch {
      throw bad();
    }
  }
  if (raw.startsWith('//') || /[\s\\]/.test(raw)) throw bad();
  return raw.startsWith('/') ? raw : `/${raw}`;
}

// Reads the fields present in `body`; absent ones are left out so an update
// only changes what was sent.
function readFields(body) {
  const out = {};
  for (const [name, max] of Object.entries(TEXT)) {
    const v = V.readI18n(body, name, max);
    if (v !== undefined) out[name] = v;
  }
  if (has(body, 'visible')) out.visible = V.toBool(body.visible);
  if (has(body, 'mediaType')) out.mediaType = V.toEnum(body.mediaType, MEDIA_TYPES, { field: 'mediaType', fallback: 'image' });
  if (has(body, 'buttonLink')) out.buttonLink = toLink(body.buttonLink);
  if (has(body, 'linkType')) out.linkType = V.toEnum(body.linkType, ['', ...LINK_TYPES], { field: 'linkType', fallback: '' });
  if (has(body, 'linkId')) out.linkId = V.cleanLine(body.linkId, 40);
  if (has(body, 'startDate')) out.startDate = V.toDate(body.startDate, { field: 'startDate' });
  if (has(body, 'endDate')) out.endDate = V.toDate(body.endDate, { field: 'endDate' });
  return out;
}

function findListing(db, type, id) {
  if (!LINK_TYPES.includes(type) || !db || !Array.isArray(db[type])) return null;
  return db[type].find((p) => p.id === id) || null;
}

function listingCover(item) {
  return item.cover || (item.images && item.images[0]) || '';
}

function validateSlide(s, ctx, { linkChanged }) {
  if (!s.linkType) s.linkId = '';
  // The link is only re-checked when it changes, so a slide whose listing was
  // deleted can still be hidden or edited.
  if (s.linkType && linkChanged) {
    const item = V.isUuid(s.linkId) ? findListing(ctx.db, s.linkType, s.linkId) : null;
    if (!item) throw new V.ValidationError('Choose which listing this slide links to', 'linkId');
    if (s.mediaType === 'image' && !s.image && !listingCover(item)) {
      throw new V.ValidationError('The linked listing has no photos yet. Upload a background image for the slide.', 'heroImage');
    }
  }
  if (s.startDate && s.endDate && s.endDate < s.startDate) {
    throw new V.ValidationError('The end date is before the start date', 'endDate');
  }
  if (s.mediaType === 'video' && !s.video) {
    throw new V.ValidationError('Upload a background video, or switch the background to an image', 'heroVideo');
  }
  if (s.mediaType === 'image' && !s.image && !s.linkType) {
    throw new V.ValidationError('Upload a background image, or link the slide to a listing to use its cover photo', 'heroImage');
  }
  if (V.i18nHasAny(s.buttonText) && !s.buttonLink && !s.linkType) {
    throw new V.ValidationError('Add a link for the button, or link the slide to a listing', 'buttonLink');
  }
}

// Applies uploads and remove-checkboxes. Returns the files that are no longer
// used; the caller deletes them only after the new data is saved.
function applyMedia(s, existing, body, uploads) {
  const removed = [];
  for (const [prop, m] of Object.entries(MEDIA)) {
    const uploaded = uploads[m.upload] && uploads[m.upload][0];
    if (uploaded) {
      if (existing && existing[prop]) removed.push(existing[prop]);
      s[prop] = uploaded;
    } else if (V.toBool(body[m.remove]) && s[prop]) {
      removed.push(s[prop]);
      s[prop] = '';
    }
  }
  // An image slide keeps no videos: they are large and would never be shown.
  if (s.mediaType === 'image') {
    for (const prop of ['video', 'videoMobile']) {
      if (s[prop]) removed.push(s[prop]);
      s[prop] = '';
    }
  }
  return removed.filter(isOwnUpload);
}

function mergeFields(s, fields) {
  for (const [name, value] of Object.entries(fields)) {
    s[name] = has(TEXT, name) ? { ...(s[name] || {}), ...value } : value;
  }
}

function createSlide(body, uploads, ctx) {
  const now = Date.now();
  const s = { id: crypto.randomUUID(), createdAt: now, updatedAt: now, ...defaults() };
  mergeFields(s, readFields(body));
  const removedFiles = applyMedia(s, null, body, uploads);
  validateSlide(s, ctx, { linkChanged: true });
  s.createdBy = ctx.user || '';
  s.updatedBy = ctx.user || '';
  return { slide: s, removedFiles };
}

function updateSlide(existing, body, uploads, ctx) {
  const s = { ...defaults(), ...JSON.parse(JSON.stringify(existing)) };
  const fields = readFields(body);
  mergeFields(s, fields);
  const removedFiles = applyMedia(s, existing, body, uploads);
  const linkChanged = s.linkType !== existing.linkType || s.linkId !== existing.linkId;
  validateSlide(s, ctx, { linkChanged });
  s.updatedAt = Date.now();
  s.updatedBy = ctx.user || '';
  return { slide: s, removedFiles };
}

// `ids` must name every current slide exactly once, so an order saved from a
// stale page can't silently drop a slide someone else just added.
function reorder(slides, ids) {
  const stale = 'The slide list changed in another window. Reload the page and try again.';
  if (!Array.isArray(ids) || ids.length !== slides.length || new Set(ids).size !== ids.length) throw new ConflictError(stale);
  const byId = new Map(slides.map((s) => [s.id, s]));
  if (!ids.every((id) => byId.has(id))) throw new ConflictError(stale);
  return ids.map((id) => byId.get(id));
}

function readSettings(body, current) {
  const cur = { ...DEFAULT_SETTINGS, ...(current || {}) };
  const interval = has(body, 'interval')
    ? V.toNumber(body.interval, { ...INTERVAL, integer: true, field: 'interval' })
    : null;
  return {
    autoplay: has(body, 'autoplay') ? V.toBool(body.autoplay) : cur.autoplay,
    interval: interval === null ? cur.interval : interval,
    transition: has(body, 'transition')
      ? V.toEnum(body.transition, TRANSITIONS, { field: 'transition', fallback: cur.transition })
      : cur.transition
  };
}

// ---------- Scheduling and visibility ----------
function dayStart(date) {
  return Date.parse(`${date}T00:00:00.000${ERBIL_UTC_OFFSET}`);
}
function dayEnd(date) {
  return Date.parse(`${date}T23:59:59.999${ERBIL_UTC_OFFSET}`);
}

// live | hidden | listing_missing | listing_unavailable | scheduled | ended
function slideState(s, db, now = Date.now()) {
  if (!s.visible) return 'hidden';
  if (s.linkType) {
    const item = findListing(db, s.linkType, s.linkId);
    if (!item) return 'listing_missing';
    if (!L.isPubliclyListed(s.linkType, item)) return 'listing_unavailable';
  }
  if (s.startDate && now < dayStart(s.startDate)) return 'scheduled';
  if (s.endDate && now > dayEnd(s.endDate)) return 'ended';
  return 'live';
}

function listingSummary(type, item) {
  return {
    type,
    id: item.id,
    title: item.title || { ku: '', ar: '', en: '' },
    cover: listingCover(item),
    price: item.price === undefined ? null : item.price,
    currency: item.currency || 'USD',
    dealType: item.dealType || '',
    priceUnit: item.priceUnit || '',
    url: LISTING_PAGES[type]
  };
}

const PUBLIC_FIELDS = ['id', 'mediaType', 'image', 'video', 'videoMobile', 'render', ...Object.keys(TEXT), 'buttonLink'];

function publicSlide(s, db) {
  const out = {};
  for (const k of PUBLIC_FIELDS) out[k] = s[k];
  const item = s.linkType ? findListing(db, s.linkType, s.linkId) : null;
  out.listing = item ? listingSummary(s.linkType, item) : null;
  return out;
}

// What the homepage receives. With `previewId` (signed-in staff only), just
// that slide, whatever its visibility or schedule.
function publicData(raw, db, { now = Date.now(), previewId = null } = {}) {
  const d = normalizeData(raw);
  const slides = previewId
    ? d.slides.filter((s) => s.id === previewId)
    : d.slides.filter((s) => slideState(s, db, now) === 'live');
  const out = { settings: d.settings, slides: slides.map((s) => publicSlide(s, db)) };
  if (previewId) out.preview = true;
  return out;
}

function forAdmin(s, db, now = Date.now()) {
  const item = s.linkType ? findListing(db, s.linkType, s.linkId) : null;
  return {
    ...s,
    state: slideState(s, db, now),
    listing: item ? { ...listingSummary(s.linkType, item), status: item.status } : null
  };
}

function mediaFiles(s) {
  return Object.keys(MEDIA).map((k) => s[k]).filter(isOwnUpload);
}

function deleteFiles(urls) {
  urls.forEach(unlinkUpload);
}

module.exports = {
  TRANSITIONS,
  MEDIA_TYPES,
  LINK_TYPES,
  DEFAULT_SETTINGS,
  INTERVAL,
  MAX_SLIDES,
  TEXT,
  UPLOAD_FIELDS,
  ConflictError,
  emptyData,
  normalizeData,
  toLink,
  createSlide,
  updateSlide,
  reorder,
  readSettings,
  slideState,
  publicData,
  forAdmin,
  mediaFiles,
  deleteFiles
};
