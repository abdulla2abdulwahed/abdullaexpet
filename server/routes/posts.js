// Listings API.
//   Public:  GET /api/posts/:type            active items only, private fields removed
//            GET /api/posts/:type/:key       one item by slug or id (sold/rented too, never hidden)
//   Admin:   GET /api/admin/posts/:type      everything, with ?q=&status=&featured=
//            POST /api/admin/posts/:type     create (multipart form)
//            PUT /api/admin/posts/:type/:id  update — only the fields sent are changed
//            DELETE /api/admin/posts/:type/:id  (admin role only)
const express = require('express');
const { TYPES, listings, files, locations } = require('../db');
const L = require('../lib/listings');
const { ValidationError, isUuid } = require('../lib/validate');
const { parseUploads, verifyAndStore, cleanupRequestFiles, unlinkUpload } = require('../lib/uploads');
const { requireStaff, requireAdminRole } = require('../lib/auth');

function validateType(req, res, next) {
  if (!TYPES.includes(req.params.type)) return res.status(404).json({ ok: false, error: 'Unknown listing type' });
  next();
}

function validateId(req, res, next) {
  if (!isUuid(req.params.id)) return res.status(404).json({ ok: false, error: 'Not found' });
  next();
}

function uploadsFor(req, res, next) {
  return parseUploads(L.uploadFieldsFor(req.params.type))(req, res, next);
}

function publicRouter() {
  const r = express.Router();
  r.get('/:type', validateType, (req, res) => {
    const type = req.params.type;
    const list = listings()[type]
      .filter((p) => L.isPubliclyListed(type, p))
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((p) => L.toPublic(type, p, locations));
    res.json({ ok: true, posts: list });
  });
  // One item for the detail page (listing.html), by slug or id. Sold and
  // rented items stay viewable so shared links keep working; hidden never.
  r.get('/:type/:key', validateType, (req, res) => {
    const type = req.params.type;
    const key = String(req.params.key || '').slice(0, 200);
    const item = listings()[type].find((p) => (p.slug === key || p.id === key) && L.isPubliclyViewable(type, p));
    if (!item) return res.status(404).json({ ok: false, error: 'Not found' });
    res.json({ ok: true, post: L.toPublic(type, item, locations) });
  });
  return r;
}

function adminRouter() {
  const r = express.Router();

  // Option lists for the admin forms (kept in one place: lib/listings.js).
  r.get('/options', requireStaff, (req, res) => {
    res.json({
      ok: true,
      options: {
        listingStatuses: L.LISTING_STATUSES,
        blogStatuses: L.BLOG_STATUSES,
        currencies: L.CURRENCIES,
        badges: L.BADGES,
        propertyTypes: L.PROPERTY_TYPES,
        dealTypes: L.DEAL_TYPES,
        propertyFeatures: L.PROPERTY_FEATURES,
        travelCategories: L.TRAVEL_CATEGORIES,
        travelIncludes: L.TRAVEL_INCLUDES,
        priceUnits: L.PRICE_UNITS,
        carCategories: L.CAR_CATEGORIES,
        transmissions: L.TRANSMISSIONS,
        fuels: L.FUELS,
        driverOptions: L.DRIVER_OPTIONS,
        blogCategories: L.BLOG_CATEGORIES,
        tourHosts: L.TOUR_HOSTS
      },
      locations: locations.all()
    });
  });

  r.get('/:type', requireStaff, validateType, (req, res) => {
    const type = req.params.type;
    const list = L.filterForAdmin(listings()[type], req.query).sort((a, b) => b.createdAt - a.createdAt);
    res.json({ ok: true, posts: list });
  });

  r.post('/:type', requireStaff, validateType, uploadsFor, async (req, res, next) => {
    const type = req.params.type;
    let stored = {};
    try {
      stored = verifyAndStore(req);
      const db = listings();
      const item = L.createListing(type, req.body || {}, stored, { list: db[type], locations, user: req.admin.username });
      db[type].push(item);
      await files.listings.save(db);
      res.status(201).json({ ok: true, post: item });
    } catch (err) {
      cleanupRequestFiles(req);
      Object.values(stored).flat().forEach(unlinkUpload);
      next(err);
    }
  });

  r.put('/:type/:id', requireStaff, validateType, validateId, uploadsFor, async (req, res, next) => {
    const type = req.params.type;
    let stored = {};
    try {
      const db = listings();
      const idx = db[type].findIndex((p) => p.id === req.params.id);
      if (idx === -1) {
        cleanupRequestFiles(req);
        return res.status(404).json({ ok: false, error: 'Not found' });
      }
      stored = verifyAndStore(req);
      const { item, removedFiles } = L.updateListing(type, db[type][idx], req.body || {}, stored, {
        list: db[type],
        locations,
        user: req.admin.username
      });
      db[type][idx] = item;
      await files.listings.save(db);
      // Only delete replaced files once the new data is safely on disk.
      L.deleteMediaFiles(removedFiles);
      res.json({ ok: true, post: item });
    } catch (err) {
      cleanupRequestFiles(req);
      Object.values(stored).flat().forEach(unlinkUpload);
      next(err);
    }
  });

  r.delete('/:type/:id', requireAdminRole, validateType, validateId, async (req, res, next) => {
    try {
      const type = req.params.type;
      const db = listings();
      const item = db[type].find((p) => p.id === req.params.id);
      if (!item) return res.status(404).json({ ok: false, error: 'Not found' });
      db[type] = db[type].filter((p) => p.id !== req.params.id);
      await files.listings.save(db);
      L.deleteMediaFiles(L.mediaFiles(item));
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  r.use((err, req, res, next) => {
    if (err instanceof ValidationError) return res.status(400).json({ ok: false, error: err.message, field: err.field });
    next(err);
  });

  return r;
}

module.exports = { publicRouter, adminRouter };
