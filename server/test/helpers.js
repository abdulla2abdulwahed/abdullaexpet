// Test helpers: an isolated temp data folder per test file, and a tiny HTTP
// client that keeps cookies and the CSRF token like a browser would.
const fs = require('fs');
const os = require('os');
const path = require('path');

function setupEnv() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tablo-test-'));
  const envFile = path.join(root, '.env');
  fs.writeFileSync(envFile, `SESSION_SECRET=${'s'.repeat(64)}\nDATA_ENCRYPTION_KEY=${'ab'.repeat(32)}\n`);
  process.env.TABLO_ENV_FILE = envFile;
  process.env.TABLO_DATA_DIR = path.join(root, 'data');
  process.env.TABLO_UPLOADS_DIR = path.join(root, 'uploads');
  fs.mkdirSync(process.env.TABLO_DATA_DIR, { recursive: true });
  fs.mkdirSync(process.env.TABLO_UPLOADS_DIR, { recursive: true });
  return root;
}

class Client {
  constructor(base) {
    this.base = base;
    this.cookies = {};
    this.csrf = null;
  }

  async req(method, url, { json, form, headers = {}, csrf = true } = {}) {
    const h = { ...headers };
    const jar = Object.entries(this.cookies);
    if (jar.length) h.cookie = jar.map(([k, v]) => `${k}=${v}`).join('; ');
    if (csrf && this.csrf && !['GET', 'HEAD'].includes(method)) h['x-csrf-token'] = this.csrf;
    let body;
    if (json !== undefined) {
      h['content-type'] = 'application/json';
      body = JSON.stringify(json);
    } else if (form) {
      body = form;
    }
    const res = await fetch(this.base + url, { method, headers: h, body, redirect: 'manual' });
    for (const c of res.headers.getSetCookie()) {
      const [kv] = c.split(';');
      const i = kv.indexOf('=');
      this.cookies[kv.slice(0, i)] = kv.slice(i + 1);
    }
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('json') ? await res.json() : await res.text();
    if (data && typeof data === 'object' && data.csrf) this.csrf = data.csrf;
    return { status: res.status, data, headers: res.headers };
  }

  async init() {
    const r = await this.req('GET', '/api/csrf');
    this.csrf = r.data.token;
    return this;
  }

  get(url, opts) {
    return this.req('GET', url, opts);
  }
  post(url, opts) {
    return this.req('POST', url, opts);
  }
  put(url, opts) {
    return this.req('PUT', url, opts);
  }
  del(url, opts) {
    return this.req('DELETE', url, opts);
  }
}

// Smallest valid-looking files for upload tests.
const PNG_BYTES = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082',
  'hex'
);
const JPEG_HEADER = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);

module.exports = { setupEnv, Client, PNG_BYTES, JPEG_HEADER };
