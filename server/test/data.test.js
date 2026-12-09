// Storage safety and the v1 -> v2 data migration.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { setupEnv } = require('./helpers');

const root = setupEnv();
const DATA = process.env.TABLO_DATA_DIR;
const { JsonFile, CorruptDataError } = require('../lib/store');
const migrations = require('../migrations');

test('a corrupt or empty data file throws instead of reading as empty', async () => {
  const file = path.join(root, 'x.json');
  fs.writeFileSync(file, '{"property": [ {"id": 1}'); // truncated mid-write
  const jf = new JsonFile(file, { property: [] });
  assert.throws(() => jf.get(), CorruptDataError);
  await assert.rejects(() => jf.save(), /never loaded/);
  assert.equal(fs.readFileSync(file, 'utf8'), '{"property": [ {"id": 1}', 'file left untouched');

  fs.writeFileSync(file, '');
  assert.throws(() => new JsonFile(file, []).get(), CorruptDataError);
});

test('writes are atomic and leave no temp files', async () => {
  const dir = path.join(root, 'atomic');
  fs.mkdirSync(dir);
  const jf = new JsonFile(path.join(dir, 'a.json'), []);
  await Promise.all(Array.from({ length: 20 }, (_, i) => jf.update((list) => { list.push(i); })));
  assert.equal(jf.get().length, 20);
  assert.deepEqual(fs.readdirSync(dir), ['a.json']);
});

const V1_DB = {
  blog: [{ id: 'b0000000-0000-4000-8000-000000000001', createdAt: 1, title: 'Buying in Erbil', category: 'property', excerpt: 'Tips', readTime: '5 min read', images: [] }],
  property: [
    {
      id: 'f7463b4a-1ffd-48e5-88a9-3310358d9e5e',
      createdAt: 1788703757141,
      title: 'ڤێلای مۆدێرن لە دریم سیتی',
      category: 'villa',
      location: 'Dream City, Erbil',
      description: 'خانوویەکی جوان',
      badge: 'For Sale',
      beds: '4 Beds',
      baths: '3 Baths',
      sqft: '2,400 sqft',
      image: '/uploads/old.jpg',
      video: ''
    },
    { id: 'f7463b4a-1ffd-48e5-88a9-3310358d9e5f', createdAt: 2, title: 'Modern Villa', category: 'villa', location: 'Somewhere', description: 'x', badge: 'Exclusive', beds: '', baths: '', sqft: '300', images: ['/uploads/a.jpg', '/uploads/b.jpg'] }
  ],
  travel: [{ id: 't0000000-0000-4000-8000-000000000001', createdAt: 3, title: 'Istanbul Getaway', category: 'city', location: 'Istanbul', description: 'Trip', badge: '5 Nights', meta1: '✈ Flights incl.', meta2: '★ 5-Star Hotel', images: [] }],
  car: [{ id: 'c0000000-0000-4000-8000-000000000001', createdAt: 4, title: 'Toyota Yaris 2023', category: 'hatchback', brand: 'Toyota', description: 'Small car', accel: '0–100 in 10s', transmission: 'Automatic', seats: '5 Seats', images: [] }]
};

test('migration v1 -> v2: dry run changes nothing', async () => {
  fs.writeFileSync(path.join(DATA, 'db.json'), JSON.stringify(V1_DB, null, 2));
  assert.equal(migrations.currentVersion(), 1);
  const before = fs.readFileSync(path.join(DATA, 'db.json'), 'utf8');
  const res = await migrations.run({ dryRun: true, log: () => {} });
  assert.ok(res.report.length >= 5);
  assert.equal(fs.readFileSync(path.join(DATA, 'db.json'), 'utf8'), before);
  assert.equal(fs.existsSync(path.join(DATA, 'meta.json')), false);
  assert.equal(migrations.currentVersion(), 1);
});

test('the server refuses to start while a migration is pending', () => {
  const r = spawnSync(process.execPath, [path.join(__dirname, '..', 'server.js')], { env: process.env, encoding: 'utf8', timeout: 15000 });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /npm run migrate/);
});

test('migration v1 -> v2: backs up, converts, keeps the original data', async () => {
  const res = await migrations.run({ log: () => {} });
  assert.equal(res.to, 2);
  assert.ok(fs.existsSync(path.join(res.backupDir, 'db.json')), 'backup written');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(res.backupDir, 'db.json'), 'utf8')), V1_DB, 'backup is the untouched original');
  assert.ok(fs.existsSync(path.join(res.backupDir, 'MIGRATION-REPORT.txt')));

  const db = JSON.parse(fs.readFileSync(path.join(DATA, 'db.json'), 'utf8'));
  const [ku, en] = db.property;
  assert.equal(ku.title.ku, 'ڤێلای مۆدێرن لە دریم سیتی', 'Kurdish detected');
  assert.equal(ku.title.en, '');
  assert.equal(ku.price, null);
  assert.equal(ku.currency, 'USD');
  assert.equal(ku.status, 'active');
  assert.equal(ku.featured, false);
  assert.equal(ku.city, 'erbil');
  assert.equal(ku.addressText, 'Dream City, Erbil');
  assert.equal(ku.dealType, 'sale');
  assert.equal(ku.beds, 4);
  assert.equal(ku.size, 223, '2,400 sq ft converted to m²');
  assert.deepEqual(ku.images, ['/uploads/old.jpg']);
  assert.equal(ku.cover, '/uploads/old.jpg');
  assert.equal(ku.slug, 'property-f7463b4a');
  assert.deepEqual(ku.legacyV1, V1_DB.property[0], 'original record preserved');

  assert.equal(en.title.en, 'Modern Villa');
  assert.equal(en.slug, 'modern-villa');
  assert.equal(en.badge, 'exclusive');
  assert.equal(en.size, 300);

  const t = db.travel[0];
  assert.equal(t.nights, 5);
  assert.equal(t.hotelStars, 5);
  assert.deepEqual(t.includes, ['flight', 'hotel']);
  assert.equal(t.destination.en, 'Istanbul');
  assert.equal(t.legacyV1.meta1, '✈ Flights incl.');

  const car = db.car[0];
  assert.equal(car.category, 'economy');
  assert.equal(car.transmission, 'automatic');
  assert.equal(car.seats, 5);
  assert.equal(car.modelYear, 2023);
  assert.equal(car.legacyV1.category, 'hatchback');

  assert.equal(db.blog[0].readTime, 5);
  assert.ok(fs.existsSync(path.join(DATA, 'locations.json')));
  assert.equal(migrations.currentVersion(), 2);
});

test('running the migration again does nothing', async () => {
  const before = fs.readFileSync(path.join(DATA, 'db.json'), 'utf8');
  const res = await migrations.run({ log: () => {} });
  assert.equal(res.backupDir, null);
  assert.equal(fs.readFileSync(path.join(DATA, 'db.json'), 'utf8'), before);
});
