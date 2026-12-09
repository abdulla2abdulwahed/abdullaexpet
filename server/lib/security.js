// HTTP security: response headers (CSP, HSTS, frame blocking, ...), optional
// HTTPS redirect, noindex for private areas, and CSRF protection.
const crypto = require('crypto');
const helmet = require('helmet');
const config = require('../config');

// Third-party hosts the pages are allowed to load from. Later phases add map
// tiles and 3D-tour embeds here, in one place.
const CSP_SOURCES = {
  img: ['https://images.unsplash.com'],
  // Google Maps embeds, plus the 3D-tour / video hosts listings may link
  // (lib/listings.js TOUR_HOSTS); listing.js turns watch links into embeds.
  frame: [
    'https://www.google.com',
    'https://my.matterport.com',
    'https://kuula.co',
    'https://*.kuula.co',
    'https://momento360.com',
    'https://*.momento360.com',
    'https://*.cloudpano.com',
    'https://www.youtube-nocookie.com',
    'https://player.vimeo.com'
  ]
};

function contentSecurityPolicy() {
  const directives = {
    defaultSrc: ["'self'"],
    scriptSrc: ["'self'"],
    // Existing pages use inline style="" attributes; scripts stay strict.
    styleSrc: ["'self'", "'unsafe-inline'"],
    imgSrc: ["'self'", 'data:', 'blob:', ...CSP_SOURCES.img],
    mediaSrc: ["'self'", 'blob:'],
    fontSrc: ["'self'"],
    connectSrc: ["'self'"],
    frameSrc: [...CSP_SOURCES.frame],
    objectSrc: ["'none'"],
    baseUri: ["'self'"],
    formAction: ["'self'"],
    frameAncestors: ["'none'"]
  };
  if (config.IS_PRODUCTION) directives.upgradeInsecureRequests = [];
  return { useDefaults: false, directives };
}

function securityHeaders() {
  const h = helmet({
    contentSecurityPolicy: contentSecurityPolicy(),
    crossOriginEmbedderPolicy: false,
    frameguard: { action: 'deny' },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    // 180 days, no includeSubDomains/preload: safe even if a subdomain is
    // still on plain HTTP.
    strictTransportSecurity: { maxAge: 15552000, includeSubDomains: false, preload: false }
  });
  return (req, res, next) => {
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), payment=(), usb=(), geolocation=(self)');
    h(req, res, next);
  };
}

function forceHttps() {
  return (req, res, next) => {
    if (!config.FORCE_HTTPS || req.secure) return next();
    const host = req.get('host');
    if (!host) return res.status(400).send('Bad request');
    res.redirect(301, `https://${host}${req.originalUrl}`);
  };
}

// Admin pages and the API should never be indexed or cached by browsers/proxies.
function privateAreas() {
  return (req, res, next) => {
    const p = req.path;
    if (p === '/tabloadmin' || p === '/tabloadmin.html' || p.startsWith('/api/')) {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
      res.setHeader('Cache-Control', 'no-store');
    }
    next();
  };
}

// ---------- CSRF ----------
// Synchronizer-token pattern: the token lives in the session and must come
// back in the X-CSRF-Token header on every state-changing API request. A
// cross-site page can't read the token, and can't set custom headers on a
// cross-origin request without a CORS preflight (which we never approve).
// Fetch-metadata and Origin checks run first as a second layer.

function issueCsrfToken(req) {
  if (!req.session.csrf) req.session.csrf = crypto.randomBytes(32).toString('base64url');
  return req.session.csrf;
}

function rotateCsrfToken(req) {
  req.session.csrf = crypto.randomBytes(32).toString('base64url');
  return req.session.csrf;
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

function originAllowed(origin, req) {
  let host;
  try {
    host = new URL(origin).host.toLowerCase();
  } catch {
    return false;
  }
  const candidates = [req.get('host'), req.get('x-forwarded-host')]
    .filter(Boolean)
    .map((h) => h.split(',')[0].trim().toLowerCase());
  if (candidates.includes(host)) return true;
  return config.PUBLIC_ORIGINS.some((o) => {
    try {
      return new URL(o).host.toLowerCase() === host;
    } catch {
      return false;
    }
  });
}

function csrfFailure(res, reason) {
  return res.status(403).json({
    ok: false,
    code: 'csrf',
    error: 'Security check failed. Please refresh the page and try again.',
    reason
  });
}

function csrfProtection() {
  return (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();

    const site = req.get('sec-fetch-site');
    if (site && site !== 'same-origin' && site !== 'none') return csrfFailure(res, 'cross-site request');

    const origin = req.get('origin');
    if (origin && origin !== 'null' && !originAllowed(origin, req)) return csrfFailure(res, 'origin mismatch');
    if (origin === 'null') return csrfFailure(res, 'opaque origin');

    const token = req.get('x-csrf-token');
    const expected = req.session && req.session.csrf;
    if (!token || !expected || !safeEqual(token, expected)) return csrfFailure(res, 'missing or invalid token');
    next();
  };
}

module.exports = {
  CSP_SOURCES,
  securityHeaders,
  forceHttps,
  privateAreas,
  csrfProtection,
  issueCsrfToken,
  rotateCsrfToken,
  safeEqual
};
