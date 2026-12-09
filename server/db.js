// Registry of every data file. All reads/writes go through lib/store.js
// (crash-safe writes, no silent "empty database" on a bad read).
const path = require('path');
const config = require('./config');
const { JsonFile } = require('./lib/store');
const { DEFAULT_LOCATIONS, createLocations } = require('./lib/locations');
const hero = require('./lib/hero');

const TYPES = ['blog', 'property', 'travel', 'car'];
const LISTING_TYPES = ['property', 'travel', 'car'];

function file(name) {
  return path.join(config.DATA_DIR, name);
}

const files = {
  listings: new JsonFile(file('db.json'), { blog: [], property: [], travel: [], car: [] }),
  meta: new JsonFile(file('meta.json'), null),
  admins: new JsonFile(file('admins.json'), []),
  locations: new JsonFile(file('locations.json'), DEFAULT_LOCATIONS),
  hero: new JsonFile(file('hero.json'), hero.emptyData()), // homepage slider; created on first save
  users: new JsonFile(file('users.json'), []),
  logins: new JsonFile(file('logins.json'), [], { pretty: false }),
  visits: new JsonFile(file('visits.json'), [], { pretty: false })
};

function listings() {
  const db = files.listings.get();
  for (const t of TYPES) if (!Array.isArray(db[t])) db[t] = [];
  return db;
}

const locations = createLocations(files.locations);

module.exports = { TYPES, LISTING_TYPES, files, listings, locations, file };
