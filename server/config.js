// Central configuration: loads server/.env (creating it with fresh secrets on
// first run) and exposes every filesystem path the server uses. Paths can be
// overridden with environment variables so tests never touch real data.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ENV_PATH = process.env.TABLO_ENV_FILE || path.join(__dirname, '.env');

function ensureEnvFile() {
  if (!fs.existsSync(ENV_PATH)) {
    const lines = [
      `SESSION_SECRET=${crypto.randomBytes(32).toString('hex')}`,
      `DATA_ENCRYPTION_KEY=${crypto.randomBytes(32).toString('hex')}`,
      'PORT=4000',
      ''
    ];
    fs.writeFileSync(ENV_PATH, lines.join('\n'), { encoding: 'utf8', mode: 0o600 });
    console.log('Created server/.env with fresh secrets.');
    return;
  }
  // Older installs predate DATA_ENCRYPTION_KEY (used to encrypt 2FA secrets at
  // rest). Append one rather than touching any existing line.
  const current = fs.readFileSync(ENV_PATH, 'utf8');
  if (!/^DATA_ENCRYPTION_KEY=/m.test(current)) {
    const sep = current.endsWith('\n') || current === '' ? '' : '\n';
    fs.appendFileSync(ENV_PATH, `${sep}DATA_ENCRYPTION_KEY=${crypto.randomBytes(32).toString('hex')}\n`, 'utf8');
    console.log('Added DATA_ENCRYPTION_KEY to server/.env.');
  }
}

ensureEnvFile();
require('dotenv').config({ path: ENV_PATH, quiet: true });

const DATA_DIR = process.env.TABLO_DATA_DIR || path.join(__dirname, 'data');
const UPLOADS_DIR = process.env.TABLO_UPLOADS_DIR || path.join(__dirname, 'uploads');

module.exports = {
  ENV_PATH,
  DATA_DIR,
  UPLOADS_DIR,
  // Uploads land here first and only move into UPLOADS_DIR after their real
  // file type has been verified, so an unchecked file is never web-reachable.
  UPLOAD_TMP_DIR: process.env.TABLO_UPLOAD_TMP_DIR || path.join(DATA_DIR, 'tmp-uploads'),
  BACKUP_DIR: path.join(DATA_DIR, 'backups'),
  SITE_ROOT: path.join(__dirname, '..', 'public'),
  PORT: Number(process.env.PORT) || 4000,
  // Listen on this machine only: nginx is the public entrance, so Node must
  // not be reachable from outside (that would skip HTTPS and let a visitor
  // fake the X-Forwarded-For address the login limiter counts). Set
  // HOST=0.0.0.0 in server/.env only if something else must reach Node directly.
  HOST: process.env.HOST || '127.0.0.1',
  SESSION_SECRET: process.env.SESSION_SECRET,
  DATA_ENCRYPTION_KEY: process.env.DATA_ENCRYPTION_KEY,
  IS_PRODUCTION: process.env.NODE_ENV === 'production',
  // Opt-in, because redirecting to HTTPS behind a proxy that doesn't send
  // X-Forwarded-Proto causes an infinite redirect loop.
  FORCE_HTTPS: process.env.FORCE_HTTPS === '1' || process.env.FORCE_HTTPS === 'true',
  // Extra origins allowed to POST to the API (comma-separated), e.g.
  // "https://tablorealestate.com,https://www.tablorealestate.com".
  PUBLIC_ORIGINS: (process.env.PUBLIC_ORIGIN || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean)
};
