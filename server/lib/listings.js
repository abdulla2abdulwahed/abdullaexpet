// Listing data model (schema v2) for properties, travel packages, cars and
// blog posts: field definitions, validation, create/update (with partial
// updates), media handling and the public projection.
const crypto = require('crypto');
const V = require('./validate');
const { unlinkUpload, isOwnUpload } = require('./uploads');

// ---------- Option lists (the UI translates these keys) ----------
const LISTING_STATUSES = ['active', 'hidden', 'sold', 'rented'];
const BLOG_STATUSES = ['active', 'hidden'];
const CURRENCIES = ['USD', 'IQD'];
const BADGES = ['', 'new', 'exclusive', 'price_reduced', 'hot_deal', 'limited_offer'];

const PROPERTY_TYPES = ['villa', 'apartment', 'penthouse', 'townhouse', 'land', 'commercial'];
const DEAL_TYPES = ['sale', 'rent'];
const PROPERTY_FEATURES = [
  'pool', 'garden', 'balcony', 'elevator', 'security_24h', 'cctv', 'generator', 'solar',
  'central_ac', 'central_heating', 'gym', 'storage', 'maid_room', 'smart_home',
  'gated_community', 'water_tank'
];

const TRAVEL_CATEGORIES = ['beach', 'city', 'adventure', 'religious', 'honeymoon', 'family'];
const TRAVEL_INCLUDES = ['flight', 'hotel', 'visa', 'transfer', 'tours', 'meals', 'insurance'];
const PRICE_UNITS = ['person', 'package'];

const CAR_CATEGORIES = ['economy', 'sedan', 'suv', 'luxury'];
const TRANSMISSIONS = ['automatic', 'manual'];
const FUELS = ['petrol', 'hybrid', 'electric', 'diesel'];
const DRIVER_OPTIONS = ['none', 'optional', 'required']; // none = self-drive only

const BLOG_CATEGORIES = ['property', 'travel', 'cars'];

// 3D/360 tour embeds are limited to known providers (also allowed in the CSP).
const TOUR_HOSTS = ['matterport.com', 'kuula.co', 'momento360.com', 'cloudpano.com', 'youtube.com', 'youtube-nocookie.com', 'vimeo.com'];

const MAX_PRICE = 1e13;
const I18N_FIELDS = new Set(['title', 'description', 'metaDescription', 'destination', 'excerpt', 'body']);

// ---------- Field definitions ----------
const has = (b, k) => Object.prototype.hasOwnProperty.call(b, k);

const F = {
  i18n: (max) => ({ read: (b, n) => V.readI18n(b, n, max), def: () => ({ ku: '', ar: '', en: '' }) }),
  text: (max) => ({ read: (b, n) => (has(b, n) ? V.cleanText(b[n], max) : undefined), def: () => '' }),
  line: (max) => ({ read: (b, n) => (has(b, n) ? V.cleanLine(b[n], max) : undefined), def: () => '' }),
  int: (min, max) => ({
    read: (b, n) => (has(b, n) ? V.toNumber(b[n], { min, max, integer: true, field: n }) : undefined),
    def: () => null
  }),
  num: (min, max) => ({ read: (b, n) => (has(b, n) ? V.toNumber(b[n], { min, max, field: n }) : undefined), def: () => null }),
  oneOf: (list, fallback) => ({
    read: (b, n) => (has(b, n) ? V.toEnum(b[n], list, { field: n, fallback }) : undefined),
    def: () => (fallback === undefined ? '' : fallback)
  }),
  bool: (d = false) => ({ read: (b, n) => (has(b, n) ? V.toBool(b[n]) : undefined), def: () => d }),
  // Checkbox groups send nothing when all are unchecked, so forms include a
  // hidden `${name}__present` marker to make "cleared" distinguishable.
  list: (allowed) => ({
    read: (b, n) => (has(b, n) || has(b, `${n}__present`) ? V.toEnumList(b[n], allowed, { field: n }) : undefined),
    def: () => []
  }),
  url: (opts) => ({ read: (b, n) => (has(b, n) ? V.toUrl(b[n], { field: n, ...opts }) : undefined), def: () => '' }),
  dates: () => ({ read: (b, n) => (has(b, n) ? V.toDateRanges(b[n], { field: n }) : undefined), def: () => [] }),
  slug: () => ({ read: (b, n) => (has(b, n) ? V.toSlug(b[n], { field: n }) : undefined), def: () => '' }),
  location: () => ({ read: (b, n) => (has(b, n) ? V.cleanLine(b[n], 60) : undefined), def: () => '' }),
  coords: () => ({
    read: (b) => {
      if (has(b, 'lat') || has(b, 'lng')) return V.toCoords(b.lat, b.lng);
      if (has(b, 'coords')) {
        const c = typeof b.coords === 'string' ? safeJson(b.coords) : b.coords;
        return c ? V.toCoords(c.lat, c.lng) : null;
      }
      return undefined;
    },
    def: () => null
  })
};

function safeJson(s) {
  try {
    return JSON.parse(s);
  } catch {
    throw new V.ValidationError('Malformed map coordinates', 'coords');
  }
}

const COMMON_LISTING = {
  title: F.i18n(160),
  description: F.i18n(8000),
  badge: F.oneOf(BADGES, ''),
  status: F.oneOf(LISTING_STATUSES, 'active'),
  featured: F.bool(false),
  price: F.num(0, MAX_PRICE),
  currency: F.oneOf(CURRENCIES, 'USD'),
  slug: F.slug(),
  metaDescription: F.i18n(320),
  tourUrl: F.url({ allowedHosts: TOUR_HOSTS })
};

const SCHEMAS = {
  property: {
    ...COMMON_LISTING,
    category: F.oneOf(PROPERTY_TYPES),
    dealType: F.oneOf(DEAL_TYPES, 'sale'), // rent => price is per month
    city: F.location(),
    area: F.location(),
    addressText: F.line(200),
    coords: F.coords(),
    beds: F.int(0, 100),
    baths: F.int(0, 100),
    size: F.num(0, 10000000), // m²
    floor: F.int(-5, 300),
    yearBuilt: F.int(1900, 2100),
    parking: F.int(0, 100),
    furnished: F.oneOf(['', 'yes', 'no'], ''),
    features: F.list(PROPERTY_FEATURES)
  },
  travel: {
    ...COMMON_LISTING,
    category: F.oneOf(TRAVEL_CATEGORIES),
    departureCity: F.location(),
    destination: F.i18n(120),
    dateRanges: F.dates(), // available departure dates (from==to for a single date)
    nights: F.int(0, 365),
    hotelStars: F.int(0, 5), // 0 = not specified
    includes: F.list(TRAVEL_INCLUDES),
    priceUnit: F.oneOf(PRICE_UNITS, 'person')
  },
  car: {
    ...COMMON_LISTING,
    category: F.oneOf(CAR_CATEGORIES),
    brand: F.line(60),
    modelYear: F.int(1950, 2100),
    transmission: F.oneOf(['', ...TRANSMISSIONS], ''),
    fuel: F.oneOf(['', ...FUELS], ''),
    seats: F.int(1, 60),
    accel: F.line(40),
    city: F.location(), // where the car can be picked up
    // `price` is the daily price for cars.
    priceWeekly: F.num(0, MAX_PRICE),
    priceMonthly: F.num(0, MAX_PRICE),
    driverOption: F.oneOf(DRIVER_OPTIONS, 'none'),
    driverPrice: F.num(0, MAX_PRICE), // per day
    blockedDates: F.dates() // availability calendar: dates the car is NOT available
  },
  blog: {
    title: F.i18n(160),
    excerpt: F.i18n(600),
    body: F.i18n(60000),
    category: F.oneOf(BLOG_CATEGORIES),
    status: F.oneOf(BLOG_STATUSES, 'active'),
    readTime: F.int(1, 240), // minutes
    slug: F.slug(),
    metaDescription: F.i18n(320)
  }
};

// Media fields managed outside the schema.
const MEDIA = {
  property: { images: true, video: true, panoramas: true, floorPlan: true },
  travel: { images: true, video: true, panoramas: true },
  car: { images: true, video: true, panoramas: true },
  blog: { images: true, video: true }
};

function uploadFieldsFor(type) {
  return Object.keys(MEDIA[type]);
}

function defaults(type) {
  const out = {};
  for (const [name, f] of Object.entries(SCHEMAS[type])) out[name] = f.def();
  out.images = [];
  out.cover = '';
  out.video = '';
  if (MEDIA[type].panoramas) out.panoramas = [];
  if (MEDIA[type].floorPlan) out.floorPlan = '';
  return out;
}

// Reads every schema field present in `body`. Absent fields are left out of
// the result, so updates only touch what the form actually sent.
function readFields(type, body) {
  const out = {};
  for (const [name, f] of Object.entries(SCHEMAS[type])) {
    const v = f.read(body, name);
    if (v !== undefined) out[name] = v;
  }
  return out;
}

function validateMerged(type, item, ctx) {
  if (!V.i18nHasAny(item.title)) throw new V.ValidationError('A title is required in at least one language', 'title');
  if (!item.category) throw new V.ValidationError('Choose a category', 'category');
  if (type === 'property') {
    item.city = ctx.locations.assertCity(item.city, 'city');
    item.area = ctx.locations.assertArea(item.city, item.area, 'area');
  }
  if (type === 'car') item.city = ctx.locations.assertCity(item.city, 'city');
  if (type === 'travel') item.departureCity = ctx.locations.assertCity(item.departureCity, 'departureCity');
  if (type === 'property' && item.status === 'rented' && item.dealType === 'sale') {
    throw new V.ValidationError('A property for sale can be marked Sold, not Rented', 'status');
  }
}

// ---------- Slugs ----------
function autoSlug(type, item) {
  return V.slugify(item.title && item.title.en) || `${type}-${item.id.slice(0, 8)}`;
}

function uniqueSlug(base, type, id, list) {
  const taken = new Set(list.filter((p) => p.id !== id).map((p) => p.slug));
  let slug = base;
  for (let i = 2; taken.has(slug); i++) slug = `${base}-${i}`;
  return slug;
}

function applySlug(type, item, requested, list) {
  if (requested) {
    if (list.some((p) => p.id !== item.id && p.slug === requested)) {
      throw new V.ValidationError(`The link name "${requested}" is already used by another item`, 'slug');
    }
    item.slug = requested;
  } else if (!item.slug) {
    item.slug = uniqueSlug(autoSlug(type, item), type, item.id, list);
  }
}

// ---------- Media ----------
function parseUrlList(value, field) {
  if (value === undefined) return undefined;
  let list = value;
  if (typeof value === 'string') {
    try {
      list = value.trim() ? JSON.parse(value) : [];
    } catch {
      throw new V.ValidationError(`Malformed ${field} list`, field);
    }
  }
  if (!Array.isArray(list)) throw new V.ValidationError(`Malformed ${field} list`, field);
  return list.map(String);
}

// Gallery rules (images and panoramas):
//  - `keepImages` (JSON array of existing URLs, in display order) says which
//    existing photos stay and in what order; new uploads are appended.
//  - Without `keepImages`, uploading new photos replaces the whole gallery
//    (the behaviour of the original admin form); no uploads = unchanged.
function mergeGallery(existing, uploaded, keepRaw, field) {
  const keep = parseUrlList(keepRaw, field);
  const current = existing || [];
  let next;
  if (keep !== undefined) {
    const allowed = new Set(current);
    next = keep.filter((u) => allowed.has(u));
    next = [...new Set(next), ...(uploaded || [])];
  } else if (uploaded && uploaded.length) {
    next = [...uploaded];
  } else {
    next = [...current];
  }
  const removed = current.filter((u) => !next.includes(u));
  return { next, removed };
}

function applyMedia(type, item, existing, body, uploads) {
  const removed = [];
  const media = MEDIA[type];

  const imgs = mergeGallery(existing && existing.images, uploads.images, body.keepImages, 'images');
  item.images = imgs.next;
  removed.push(...imgs.removed);

  // Cover: an existing URL (`cover`), or the Nth newly uploaded photo
  // (`coverNewIndex`, chosen in the form before upload).
  const newIdx = body.coverNewIndex !== undefined && body.coverNewIndex !== '' ? Number(body.coverNewIndex) : NaN;
  if (Number.isInteger(newIdx) && uploads.images && uploads.images[newIdx]) {
    item.cover = uploads.images[newIdx];
  } else if (typeof body.cover === 'string' && item.images.includes(body.cover)) {
    item.cover = body.cover;
  }
  if (!item.images.includes(item.cover)) item.cover = item.images[0] || '';

  if (media.panoramas) {
    const pano = mergeGallery(existing && existing.panoramas, uploads.panoramas, body.keepPanoramas, 'panoramas');
    item.panoramas = pano.next;
    removed.push(...pano.removed);
  }

  if (uploads.video && uploads.video[0]) {
    if (existing && existing.video) removed.push(existing.video);
    item.video = uploads.video[0];
  } else if (V.toBool(body.removeVideo) && item.video) {
    removed.push(item.video);
    item.video = '';
  }

  if (media.floorPlan) {
    if (uploads.floorPlan && uploads.floorPlan[0]) {
      if (existing && existing.floorPlan) removed.push(existing.floorPlan);
      item.floorPlan = uploads.floorPlan[0];
    } else if (V.toBool(body.removeFloorPlan) && item.floorPlan) {
      removed.push(item.floorPlan);
      item.floorPlan = '';
    }
  }
  return removed.filter(isOwnUpload);
}

// ---------- Create / update / delete ----------
function createListing(type, body, uploads, ctx) {
  const list = ctx.list;
  const now = Date.now();
  const item = { id: crypto.randomUUID(), type, createdAt: now, updatedAt: now, ...defaults(type) };
  const fields = readFields(type, body);
  Object.assign(item, fields);
  validateMerged(type, item, ctx);
  applySlug(type, item, fields.slug, list);
  applyMedia(type, item, null, body, uploads);
  item.createdBy = ctx.user || '';
  item.updatedBy = ctx.user || '';
  return item;
}

// Returns { item, removedFiles } — the caller deletes removed files only after
// the new data has been saved successfully.
function updateListing(type, existing, body, uploads, ctx) {
  const item = { ...defaults(type), ...JSON.parse(JSON.stringify(existing)) };
  const fields = readFields(type, body);
  // i18n fields merge per language, so a form that only sends e.g. title_en
  // doesn't wipe the Kurdish and Arabic titles.
  for (const [name, value] of Object.entries(fields)) {
    item[name] = I18N_FIELDS.has(name) ? { ...(item[name] || {}), ...value } : value;
  }
  validateMerged(type, item, ctx);
  applySlug(type, item, fields.slug, ctx.list);
  const removedFiles = applyMedia(type, item, existing, body, uploads);
  item.updatedAt = Date.now();
  item.updatedBy = ctx.user || '';
  return { item, removedFiles };
}

function mediaFiles(item) {
  return [
    ...(item.images || []),
    ...(item.panoramas || []),
    item.image,
    item.video,
    item.floorPlan
  ].filter(isOwnUpload);
}

function deleteMediaFiles(urls) {
  urls.forEach(unlinkUpload);
}

// ---------- Public projection ----------
const PRIVATE_FIELDS = ['legacyV1', 'createdBy', 'updatedBy'];

function isPubliclyListed(type, item) {
  return item.status === 'active';
}

// Detail pages also show sold/rented items (so shared links keep working,
// with a "Sold" banner); hidden items are never public.
function isPubliclyViewable(type, item) {
  return item.status !== 'hidden';
}

function toPublic(type, item, locations) {
  const out = {};
  for (const [k, v] of Object.entries(item)) if (!PRIVATE_FIELDS.includes(k)) out[k] = v;
  if (type === 'property') {
    const n = locations.names(item.city, item.area);
    out.cityName = n.city;
    out.areaName = n.area;
  }
  if (type === 'car') out.cityName = locations.names(item.city).city;
  if (type === 'travel') out.departureCityName = locations.names(item.departureCity).city;
  if (!out.cover) out.cover = (item.images && item.images[0]) || '';
  return out;
}

// Admin list search/filter: ?q=text&status=active&featured=1
function filterForAdmin(list, query) {
  const q = V.cleanLine(query.q, 100).toLowerCase();
  const status = V.cleanLine(query.status, 20);
  const featured = query.featured === '1' || query.featured === 'true';
  return list.filter((p) => {
    if (status && p.status !== status) return false;
    if (featured && !p.featured) return false;
    if (!q) return true;
    const hay = [
      ...Object.values(p.title || {}),
      ...Object.values(p.destination || {}),
      p.slug,
      p.brand,
      p.addressText,
      p.category
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return hay.includes(q);
  });
}

module.exports = {
  LISTING_STATUSES,
  BLOG_STATUSES,
  CURRENCIES,
  BADGES,
  PROPERTY_TYPES,
  DEAL_TYPES,
  PROPERTY_FEATURES,
  TRAVEL_CATEGORIES,
  TRAVEL_INCLUDES,
  PRICE_UNITS,
  CAR_CATEGORIES,
  TRANSMISSIONS,
  FUELS,
  DRIVER_OPTIONS,
  BLOG_CATEGORIES,
  TOUR_HOSTS,
  SCHEMAS,
  defaults,
  uploadFieldsFor,
  createListing,
  updateListing,
  mediaFiles,
  deleteMediaFiles,
  isPubliclyListed,
  isPubliclyViewable,
  toPublic,
  filterForAdmin,
  autoSlug,
  uniqueSlug
};
