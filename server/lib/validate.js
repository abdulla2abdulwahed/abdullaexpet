// Input sanitizers. Every value that reaches storage passes through one of
// these. The rule is: store clean plain text, escape on output. HTML is never
// stored or rendered from user input.

const LANGS = ['ku', 'ar', 'en'];

class ValidationError extends Error {
  constructor(message, field) {
    super(message);
    this.name = 'ValidationError';
    this.field = field;
    this.status = 400;
  }
}

// Control characters (except tab/newline) have no business in user text and
// can break JSON consumers or terminal log viewers.
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

function cleanText(value, max = 500) {
  if (value === undefined || value === null) return '';
  if (Array.isArray(value)) value = value[0];
  return String(value).replace(CONTROL_CHARS, '').replace(/\r\n?/g, '\n').trim().slice(0, max);
}

function cleanLine(value, max = 200) {
  return cleanText(value, max).replace(/\s*\n\s*/g, ' ');
}

// Kurdish/Arabic keyboards often produce Eastern Arabic (٠-٩) or Persian (۰-۹)
// digits, and people type "1,250,000" or "1 250 000".
function normalizeDigits(str) {
  return String(str)
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06F0))
    .replace(/٫/g, '.') // Arabic decimal separator
    .replace(/[٬,\s]/g, ''); // Arabic thousands separator, commas, spaces
}

function toNumber(value, { min = -Infinity, max = Infinity, integer = false, field = 'value' } = {}) {
  if (value === undefined || value === null) return null;
  if (Array.isArray(value)) value = value[0];
  const str = normalizeDigits(value);
  if (str === '') return null;
  const n = Number(str);
  if (!Number.isFinite(n)) throw new ValidationError(`"${field}" must be a number`, field);
  if (integer && !Number.isInteger(n)) throw new ValidationError(`"${field}" must be a whole number`, field);
  if (n < min || n > max) throw new ValidationError(`"${field}" must be between ${min} and ${max}`, field);
  return n;
}

function toBool(value) {
  if (Array.isArray(value)) value = value[value.length - 1]; // checkbox after hidden fallback
  return value === true || value === 'true' || value === 'on' || value === '1' || value === 1;
}

function toEnum(value, allowed, { field = 'value', fallback } = {}) {
  if (Array.isArray(value)) value = value[0];
  const v = value === undefined || value === null ? '' : String(value).trim();
  if (v === '' && fallback !== undefined) return fallback;
  if (!allowed.includes(v)) throw new ValidationError(`Invalid value for "${field}"`, field);
  return v;
}

function toEnumList(value, allowed, { field = 'value' } = {}) {
  if (value === undefined || value === null || value === '') return [];
  let list = Array.isArray(value) ? value : String(value).split(',');
  list = list.map((v) => String(v).trim()).filter(Boolean);
  for (const v of list) {
    if (!allowed.includes(v)) throw new ValidationError(`Invalid value "${v}" for "${field}"`, field);
  }
  return [...new Set(list)];
}

function toUrl(value, { field = 'url', httpsOnly = true, allowedHosts = null } = {}) {
  const raw = cleanLine(value, 1000);
  if (!raw) return '';
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new ValidationError(`"${field}" must be a full link starting with https://`, field);
  }
  const okProtocol = httpsOnly ? u.protocol === 'https:' : ['https:', 'http:'].includes(u.protocol);
  if (!okProtocol) throw new ValidationError(`"${field}" must start with https://`, field);
  if (u.username || u.password) throw new ValidationError(`"${field}" must not contain a username or password`, field);
  if (allowedHosts) {
    const host = u.hostname.toLowerCase();
    const ok = allowedHosts.some((h) => host === h || host.endsWith(`.${h}`));
    if (!ok) throw new ValidationError(`"${field}": links from ${host} are not supported. Allowed: ${allowedHosts.join(', ')}`, field);
  }
  return u.toString();
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function toDate(value, { field = 'date' } = {}) {
  const v = cleanLine(normalizeDigitsKeepDash(value), 10);
  if (!v) return '';
  if (!DATE_RE.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00Z`))) {
    throw new ValidationError(`"${field}" must be a date (YYYY-MM-DD)`, field);
  }
  return v;
}
function normalizeDigitsKeepDash(value) {
  if (value === undefined || value === null) return '';
  return String(value)
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06F0));
}

// [{from, to}] — accepts an array or a JSON string (multipart forms send strings).
function toDateRanges(value, { field = 'dates', max = 100 } = {}) {
  if (value === undefined || value === null || value === '') return [];
  let list = value;
  if (typeof value === 'string') {
    try {
      list = JSON.parse(value);
    } catch {
      throw new ValidationError(`"${field}" is malformed`, field);
    }
  }
  if (!Array.isArray(list)) throw new ValidationError(`"${field}" is malformed`, field);
  if (list.length > max) throw new ValidationError(`"${field}" has too many entries (max ${max})`, field);
  return list.map((r) => {
    const from = toDate(r && r.from, { field });
    const to = toDate((r && r.to) || from, { field });
    if (!from) throw new ValidationError(`"${field}" has an entry without a start date`, field);
    if (to < from) throw new ValidationError(`"${field}" has an entry that ends before it starts`, field);
    return { from, to };
  });
}

function toCoords(lat, lng) {
  const la = toNumber(lat, { min: -90, max: 90, field: 'latitude' });
  const ln = toNumber(lng, { min: -180, max: 180, field: 'longitude' });
  if (la === null && ln === null) return null;
  if (la === null || ln === null) throw new ValidationError('Both latitude and longitude are needed for the map pin', 'coords');
  return { lat: Math.round(la * 1e6) / 1e6, lng: Math.round(ln * 1e6) / 1e6 };
}

const SLUG_MAX = 80;
function slugify(input) {
  return String(input || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX)
    .replace(/-+$/g, '');
}
function toSlug(value, { field = 'slug' } = {}) {
  const raw = cleanLine(value, 200);
  if (!raw) return '';
  const s = slugify(raw);
  if (!s) throw new ValidationError(`"${field}" must contain English letters or numbers (a-z, 0-9)`, field);
  return s;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function isUuid(v) {
  return typeof v === 'string' && UUID_RE.test(v);
}

// Reads `${base}_ku`, `${base}_ar`, `${base}_en` (multipart forms) or a
// `${base}` object (JSON bodies). Returns undefined when none were sent, so
// partial updates can tell "not provided" from "cleared".
function readI18n(body, base, max) {
  const out = {};
  let provided = false;
  const obj = body[base] && typeof body[base] === 'object' && !Array.isArray(body[base]) ? body[base] : null;
  for (const lang of LANGS) {
    const key = `${base}_${lang}`;
    if (Object.prototype.hasOwnProperty.call(body, key)) {
      provided = true;
      out[lang] = cleanText(body[key], max);
    } else if (obj && Object.prototype.hasOwnProperty.call(obj, lang)) {
      provided = true;
      out[lang] = cleanText(obj[lang], max);
    }
  }
  return provided ? out : undefined;
}

function i18nHasAny(obj) {
  return !!obj && LANGS.some((l) => obj[l] && String(obj[l]).trim());
}

module.exports = {
  LANGS,
  ValidationError,
  cleanText,
  cleanLine,
  normalizeDigits,
  toNumber,
  toBool,
  toEnum,
  toEnumList,
  toUrl,
  toDate,
  toDateRanges,
  toCoords,
  slugify,
  toSlug,
  isUuid,
  readI18n,
  i18nHasAny
};
