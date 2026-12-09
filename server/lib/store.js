// Crash-safe JSON file storage.
//
// The old db.js silently returned an EMPTY database whenever db.json failed to
// parse (e.g. after a crash mid-save), and the next admin save then overwrote
// every listing. This module fixes that in three ways:
//   1. Writes go to a temp file that is fsync'd and then renamed over the
//      original, so the file on disk is always either the old or the new
//      version — never half-written.
//   2. A file that exists but can't be parsed THROWS instead of reading as
//      empty, and a collection that failed to load refuses to save.
//   3. Writes to the same file are serialized so concurrent requests can't
//      interleave.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

class CorruptDataError extends Error {
  constructor(file, cause) {
    super(
      `Data file ${file} exists but could not be parsed (${cause.message}). ` +
      'Refusing to continue so nothing gets overwritten. Restore it from server/data/backups/.'
    );
    this.name = 'CorruptDataError';
    this.file = file;
  }
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
}

function readJSONFile(file, fallback) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return clone(fallback);
    throw err;
  }
  // A zero-byte file is what a crash during a non-atomic write leaves behind;
  // treat it as corrupt rather than empty for the same reason as bad JSON.
  try {
    if (!raw.trim()) throw new Error('file is empty');
    return JSON.parse(raw);
  } catch (err) {
    throw new CorruptDataError(file, err);
  }
}

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

async function writeFileAtomic(file, contents) {
  ensureDir(path.dirname(file));
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  const handle = await fs.promises.open(tmp, 'w', 0o600);
  try {
    await handle.writeFile(contents, 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
  // On Windows, antivirus/OneDrive can briefly lock the target; retry a few times.
  for (let attempt = 0; ; attempt++) {
    try {
      await fs.promises.rename(tmp, file);
      return;
    } catch (err) {
      if (attempt >= 5 || !['EPERM', 'EACCES', 'EBUSY'].includes(err.code)) {
        await fs.promises.unlink(tmp).catch(() => {});
        throw err;
      }
      await new Promise((r) => setTimeout(r, 50 * (attempt + 1)));
    }
  }
}

const writeChains = new Map();
function queueWrite(file, contents) {
  const prev = writeChains.get(file) || Promise.resolve();
  const next = prev.catch(() => {}).then(() => writeFileAtomic(file, contents));
  writeChains.set(file, next);
  return next;
}

// A JSON document kept in memory and written through to disk. The cache is
// re-read if the file's mtime changes, so a manual edit/restore on the server
// is picked up without a restart.
class JsonFile {
  constructor(file, fallback, { pretty = true } = {}) {
    this.file = file;
    this.fallback = fallback;
    this.pretty = pretty;
    this.data = undefined;
    this.mtimeMs = -1;
  }

  _statMtime() {
    try {
      return fs.statSync(this.file).mtimeMs;
    } catch (err) {
      if (err.code === 'ENOENT') return 0;
      throw err;
    }
  }

  // Returns the live object. Callers that mutate it must call save().
  get() {
    const mtime = this._statMtime();
    if (this.data === undefined || mtime !== this.mtimeMs) {
      this.data = readJSONFile(this.file, this.fallback);
      this.mtimeMs = mtime;
    }
    return this.data;
  }

  async save(data = this.data) {
    if (data === undefined) throw new Error(`Refusing to save ${this.file}: it was never loaded`);
    this.data = data;
    const text = this.pretty ? JSON.stringify(data, null, 2) : JSON.stringify(data);
    await queueWrite(this.file, text);
    this.mtimeMs = this._statMtime();
  }

  // Read-modify-write helper: fn receives the live data and may mutate it or
  // return a replacement.
  async update(fn) {
    const current = this.get();
    const result = await fn(current);
    await this.save(result === undefined ? current : result);
    return this.data;
  }
}

// Copies every top-level *.json in dataDir into backups/<label>-<timestamp>/.
function backupDataFiles(dataDir, label) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');
  const dest = path.join(dataDir, 'backups', `${label}-${stamp}`);
  ensureDir(dest);
  const copied = [];
  if (fs.existsSync(dataDir)) {
    for (const name of fs.readdirSync(dataDir)) {
      if (!name.endsWith('.json')) continue;
      const src = path.join(dataDir, name);
      if (!fs.statSync(src).isFile()) continue;
      fs.copyFileSync(src, path.join(dest, name));
      copied.push(name);
    }
  }
  return { dir: dest, files: copied };
}

module.exports = { JsonFile, CorruptDataError, readJSONFile, writeFileAtomic, backupDataFiles, ensureDir, clone };
