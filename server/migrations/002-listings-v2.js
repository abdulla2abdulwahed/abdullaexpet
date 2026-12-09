// Schema v1 -> v2.
//
// Every listing gets: price (empty) + currency, status, featured, title and
// description in 3 languages, a URL slug, a cover image, and the structured
// fields the new forms/search use. The ORIGINAL record is kept untouched in
// `legacyV1`, so nothing typed in the old free-text fields is ever lost.
// Values that had to be guessed (language, numbers pulled out of text like
// "4 Beds") are listed in the migration report for the admin to review.
const crypto = require('crypto');
const { slugify } = require('../lib/validate');
const { DEFAULT_LOCATIONS } = require('../lib/locations');

const SORANI_LETTERS = /[ەێۆڕڵڤ]/; // ە ێ ۆ ڕ ڵ ڤ
const ARABIC_SCRIPT = /[؀-ۿ]/;

function detectLang(text) {
  const s = String(text || '');
  if (!s.trim()) return null;
  if (ARABIC_SCRIPT.test(s)) return SORANI_LETTERS.test(s) ? 'ku' : 'ar';
  return 'en';
}

function i18n(text, lang) {
  const out = { ku: '', ar: '', en: '' };
  const s = String(text || '').trim();
  if (s) out[lang] = s;
  return out;
}

function toAsciiDigits(s) {
  return String(s || '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06F0));
}

function firstNumber(text) {
  const m = toAsciiDigits(text).replace(/,/g, '').match(/\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
}

function firstInt(text) {
  const n = firstNumber(text);
  return n === null ? null : Math.round(n);
}

const CITY_PATTERNS = [
  ['erbil', /erbil|arbil|hew[l]?[eê]r|هەولێر|اربيل|أربيل|هولير/i],
  ['sulaymaniyah', /sul[ae]ym|sulaimani|slemani|سلێمانی|السليمانية|سليمانية/i],
  ['duhok', /duhok|dohuk|dihok|دهۆک|دهوك/i],
  ['halabja', /halabja|هەڵەبجە|حلبجة/i]
];
function matchCity(text) {
  const s = String(text || '');
  const hit = CITY_PATTERNS.find(([, re]) => re.test(s));
  return hit ? hit[0] : '';
}

const BADGE_PATTERNS = [
  ['new', /^\s*(new|جديد|نوێ)\s*$/i],
  ['exclusive', /exclusive|حصري|تایبەت/i],
  ['price_reduced', /reduced|discount|تخفيض|داشکان/i],
  ['hot_deal', /hot|deal|عرض/i],
  ['limited_offer', /limited|محدود/i]
];
function mapBadge(text) {
  const s = String(text || '').trim();
  if (!s) return '';
  const hit = BADGE_PATTERNS.find(([, re]) => re.test(s));
  return hit ? hit[0] : '';
}

const CAR_CATEGORY_MAP = {
  suv: 'suv',
  sedan: 'sedan',
  luxury: 'luxury',
  economy: 'economy',
  hatchback: 'economy',
  coupe: 'luxury',
  convertible: 'luxury',
  pickup: 'suv',
  van: 'economy'
};

function baseRecord(type, old, notes) {
  const images = Array.isArray(old.images) && old.images.length ? old.images.filter(Boolean) : old.image ? [old.image] : [];
  const createdAt = Number(old.createdAt) || Date.now();
  if (!old.id) notes.push('had no id; a new one was assigned');
  return {
    id: old.id || crypto.randomUUID(),
    type,
    createdAt,
    updatedAt: createdAt,
    images,
    cover: images[0] || '',
    video: old.video || '',
    slug: '',
    metaDescription: { ku: '', ar: '', en: '' },
    createdBy: '',
    updatedBy: '',
    legacyV1: JSON.parse(JSON.stringify(old))
  };
}

function commonListing(type, old, notes) {
  const lang = detectLang(`${old.title || ''} ${old.description || ''}`) || 'en';
  if (lang !== 'en') notes.push(`text detected as ${lang === 'ku' ? 'Kurdish' : 'Arabic'}`);
  const badge = mapBadge(old.badge);
  if (old.badge && !badge && !/sale|rent|night|فرۆشتن|کرێ|بيع|إيجار|ايجار/i.test(old.badge)) {
    notes.push(`badge "${old.badge}" has no matching option and was cleared (kept in the original data)`);
  }
  return {
    ...baseRecord(type, old, notes),
    lang,
    title: i18n(old.title, lang),
    description: i18n(old.description, lang),
    badge,
    status: 'active',
    featured: false,
    price: null,
    currency: 'USD',
    tourUrl: ''
  };
}

function migrateProperty(old, notes) {
  const c = commonListing('property', old, notes);
  delete c.lang;
  const category = ['villa', 'apartment', 'penthouse', 'townhouse', 'land', 'commercial'].includes(old.category) ? old.category : 'apartment';
  if (category !== old.category) notes.push(`category "${old.category}" unknown, set to apartment`);
  const dealType = /rent|کرێ|ايجار|إيجار/i.test(old.badge || '') ? 'rent' : 'sale';
  const city = matchCity(old.location);
  if (old.location && !city) notes.push(`city not recognized from location "${old.location}" — choose City/Area`);
  let size = firstNumber(old.sqft);
  if (size !== null && /ft|feet|قدم/i.test(old.sqft)) {
    size = Math.round(size / 10.7639);
    notes.push(`size "${old.sqft}" converted from sq ft to ${size} m²`);
  }
  const beds = firstInt(old.beds);
  const baths = firstInt(old.baths);
  if ((old.beds && beds === null) || (old.baths && baths === null)) notes.push('beds/baths text had no number');
  return {
    ...c,
    category,
    dealType,
    city,
    area: '',
    addressText: String(old.location || '').trim(),
    coords: null,
    beds,
    baths,
    size,
    floor: null,
    yearBuilt: null,
    parking: null,
    furnished: '',
    features: [],
    panoramas: [],
    floorPlan: ''
  };
}

function migrateTravel(old, notes) {
  const c = commonListing('travel', old, notes);
  const lang = c.lang;
  delete c.lang;
  const metaText = [old.badge, old.meta1, old.meta2].filter(Boolean).join(' | ');
  const nightsMatch = toAsciiDigits(metaText).match(/(\d+)\s*(nights?|شەو|ليال|ليلة)/i);
  const starsMatch = toAsciiDigits(metaText).match(/(\d)\s*-?\s*(stars?|ئەستێرە|نجوم)/i);
  const includes = [];
  const meta = [old.meta1, old.meta2].filter(Boolean).join(' ');
  if (/flight|طيران|فڕۆکە|✈/i.test(meta)) includes.push('flight');
  if (/hotel|فندق|هۆتێل/i.test(meta)) includes.push('hotel');
  if (/visa|فيزا|ڤیزا/i.test(meta)) includes.push('visa');
  if (/transfer|نقل|گواستنەوە/i.test(meta)) includes.push('transfer');
  if (/\btours?\b|جولات|گەشتی ناوخۆ/i.test(meta)) includes.push('tours');
  if (old.meta1 || old.meta2) {
    notes.push(`Meta 1/2 ("${[old.meta1, old.meta2].filter(Boolean).join('", "')}") read as: ` +
      `${nightsMatch ? `${nightsMatch[1]} nights, ` : ''}${starsMatch ? `${starsMatch[1]}-star hotel, ` : ''}` +
      `includes [${includes.join(', ') || 'nothing detected'}] — please check`);
  }
  notes.push('departure city not set — choose one');
  const category = ['beach', 'city', 'adventure', 'religious', 'honeymoon', 'family'].includes(old.category) ? old.category : 'city';
  return {
    ...c,
    category,
    departureCity: '',
    destination: i18n(old.location, detectLang(old.location) || lang),
    dateRanges: [],
    nights: nightsMatch ? Number(nightsMatch[1]) : null,
    hotelStars: starsMatch ? Math.min(5, Number(starsMatch[1])) : null,
    includes,
    priceUnit: 'person',
    panoramas: []
  };
}

function migrateCar(old, notes) {
  const c = commonListing('car', old, notes);
  delete c.lang;
  const category = CAR_CATEGORY_MAP[old.category] || 'sedan';
  if (category !== old.category) notes.push(`category "${old.category}" mapped to "${category}" (new options: economy, sedan, SUV, luxury)`);
  let transmission = '';
  if (/auto|ئۆتۆ|اوتو|أوتو/i.test(old.transmission || '')) transmission = 'automatic';
  else if (/manual|عادي|گێر|يدوي/i.test(old.transmission || '')) transmission = 'manual';
  else if (old.transmission) notes.push(`transmission "${old.transmission}" not recognized`);
  const yearMatch = toAsciiDigits(old.title).match(/\b(19[5-9]\d|20\d\d)\b/);
  if (yearMatch) notes.push(`model year ${yearMatch[1]} taken from the title`);
  return {
    ...c,
    category,
    brand: String(old.brand || '').trim(),
    modelYear: yearMatch ? Number(yearMatch[1]) : null,
    transmission,
    fuel: '',
    seats: firstInt(old.seats),
    accel: String(old.accel || '').trim(),
    city: '',
    priceWeekly: null,
    priceMonthly: null,
    driverOption: 'none',
    driverPrice: null,
    blockedDates: [],
    panoramas: []
  };
}

function migrateBlog(old, notes) {
  const lang = detectLang(`${old.title || ''} ${old.excerpt || ''}`) || 'en';
  if (lang !== 'en') notes.push(`text detected as ${lang === 'ku' ? 'Kurdish' : 'Arabic'}`);
  return {
    ...baseRecord('blog', old, notes),
    title: i18n(old.title, lang),
    excerpt: i18n(old.excerpt, lang),
    body: { ku: '', ar: '', en: '' },
    category: ['property', 'travel', 'cars'].includes(old.category) ? old.category : 'property',
    status: 'active',
    readTime: firstInt(old.readTime)
  };
}

const MIGRATORS = { property: migrateProperty, travel: migrateTravel, car: migrateCar, blog: migrateBlog };

function assignSlugs(type, list) {
  const taken = new Set();
  for (const item of list) {
    const base = slugify(item.title && item.title.en) || `${type}-${item.id.slice(0, 8)}`;
    let slug = base;
    for (let i = 2; taken.has(slug); i++) slug = `${base}-${i}`;
    taken.add(slug);
    item.slug = slug;
  }
}

function titleOf(old) {
  return String(old.title || '(untitled)').slice(0, 60);
}

module.exports = {
  version: 2,
  name: 'listings-v2',
  description: 'Adds price, currency, status, featured flag, 3-language text, slugs, cover images and structured fields to all listings; creates the city list.',
  detectLang,
  async up(ctx) {
    const db = ctx.read('db.json', { blog: [], property: [], travel: [], car: [] });
    const out = {};
    for (const type of ['blog', 'property', 'travel', 'car']) {
      const list = Array.isArray(db[type]) ? db[type] : [];
      out[type] = list.map((old) => {
        const notes = [];
        // Already-migrated records (e.g. a re-run after a partial failure) pass through.
        if (old && old.legacyV1) return old;
        const item = MIGRATORS[type](old || {}, notes);
        if (type !== 'blog') notes.unshift('no price yet');
        ctx.report(`${type.padEnd(8)} "${titleOf(old)}" (${String(item.id).slice(0, 8)}): ${notes.join('; ')}`);
        return item;
      });
      assignSlugs(type, out[type].filter((i) => !i.slug));
      ctx.count(type, out[type].length);
    }
    // Keep any unexpected top-level keys rather than dropping them.
    for (const [k, v] of Object.entries(db)) if (!(k in out)) out[k] = v;
    await ctx.write('db.json', out);

    if (!ctx.exists('locations.json')) {
      await ctx.write('locations.json', DEFAULT_LOCATIONS);
      ctx.report('Created locations.json with Erbil, Sulaymaniyah, Duhok and Halabja (add areas in the admin panel).');
    }
  }
};
