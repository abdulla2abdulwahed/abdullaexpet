// Versioned data migrations.
//
// server/data/meta.json records the schema version. `npm run migrate`:
//   1. backs up every data file to data/backups/pre-migration-v<N>-<time>/
//   2. runs each pending migration in order
//   3. writes a MIGRATION-REPORT.txt into that backup folder
// `npm run migrate -- --dry-run` shows the report without changing anything.
// The server refuses to start while a migration is pending (except on a
// brand-new install with no data, which is initialized automatically).
const fs = require('fs');
const path = require('path');
const config = require('../config');
const { readJSONFile, writeFileAtomic, backupDataFiles } = require('../lib/store');

const MIGRATIONS = [require('./002-listings-v2')];
const LATEST_VERSION = MIGRATIONS[MIGRATIONS.length - 1].version;

function dataPath(name) {
  return path.join(config.DATA_DIR, name);
}

function currentVersion() {
  const meta = readJSONFile(dataPath('meta.json'), null);
  if (meta && Number.isInteger(meta.schemaVersion)) return meta.schemaVersion;
  // No meta.json: an install from before versioning existed (v1) if there's
  // any data, otherwise a fresh install.
  return fs.existsSync(dataPath('db.json')) ? 1 : 0;
}

function pending(version = currentVersion()) {
  return MIGRATIONS.filter((m) => m.version > version);
}

async function run({ dryRun = false, log = console.log } = {}) {
  const from = currentVersion();
  const todo = pending(from);
  if (!todo.length) {
    log(`Data is already at schema version ${from}. Nothing to do.`);
    return { from, to: from, report: [], backupDir: null };
  }

  let backupDir = null;
  if (!dryRun && from > 0) {
    const b = backupDataFiles(config.DATA_DIR, `pre-migration-v${LATEST_VERSION}`);
    backupDir = b.dir;
    log(`Backed up ${b.files.length} data file(s) to ${backupDir}`);
  }

  const report = [];
  const counts = {};
  const written = {};
  const ctx = {
    read: (name, fallback) => (name in written ? JSON.parse(JSON.stringify(written[name])) : readJSONFile(dataPath(name), fallback)),
    exists: (name) => name in written || fs.existsSync(dataPath(name)),
    write: async (name, data) => {
      written[name] = data;
      if (!dryRun) await writeFileAtomic(dataPath(name), JSON.stringify(data, null, 2));
    },
    report: (line) => report.push(line),
    count: (type, n) => {
      counts[type] = n;
    }
  };

  for (const m of todo) {
    log(`${dryRun ? '[dry run] ' : ''}Running migration v${m.version} (${m.name}): ${m.description}`);
    await m.up(ctx);
  }

  if (!dryRun) {
    const prevMeta = readJSONFile(dataPath('meta.json'), null) || {};
    const history = Array.isArray(prevMeta.history) ? prevMeta.history : [];
    for (const m of todo) history.push({ version: m.version, name: m.name, at: new Date().toISOString() });
    await writeFileAtomic(dataPath('meta.json'), JSON.stringify({ schemaVersion: LATEST_VERSION, history }, null, 2));
  }

  const summary = [
    `TABLO data migration ${dryRun ? '(DRY RUN — nothing was changed)' : ''}`.trim(),
    `From schema v${from} to v${LATEST_VERSION} at ${new Date().toISOString()}`,
    `Items: ${Object.entries(counts).map(([t, n]) => `${t} ${n}`).join(', ') || 'none'}`,
    backupDir ? `Backup of the previous data: ${backupDir}` : '',
    '',
    'Items to review in the admin panel:',
    ...(report.length ? report.map((l) => `  - ${l}`) : ['  (none)'])
  ].filter((l, i) => l !== '' || i === 4);

  if (backupDir) fs.writeFileSync(path.join(backupDir, 'MIGRATION-REPORT.txt'), summary.join('\n') + '\n', 'utf8');
  return { from, to: dryRun ? from : LATEST_VERSION, report, summary, backupDir };
}

module.exports = { MIGRATIONS, LATEST_VERSION, currentVersion, pending, run };
