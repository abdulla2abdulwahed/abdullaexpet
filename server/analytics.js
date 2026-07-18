const fs = require('fs');
const path = require('path');

const VISITS_PATH = path.join(__dirname, 'data', 'visits.json');
const LOGINS_PATH = path.join(__dirname, 'data', 'logins.json');
const MAX_VISITS = 20000;
const MAX_LOGINS = 2000;
const DAY_MS = 24 * 60 * 60 * 1000;

function readJSON(filePath, fallback) {
  if (!fs.existsSync(filePath)) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(fallback), 'utf8');
  }
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

// Serialize writes so concurrent requests can't clobber each other's appends.
let visitsChain = Promise.resolve();
function writeVisits(data) {
  visitsChain = visitsChain.then(() => fs.promises.writeFile(VISITS_PATH, JSON.stringify(data), 'utf8'));
  return visitsChain;
}
let loginsChain = Promise.resolve();
function writeLogins(data) {
  loginsChain = loginsChain.then(() => fs.promises.writeFile(LOGINS_PATH, JSON.stringify(data), 'utf8'));
  return loginsChain;
}

function recordVisit(pagePath, ip) {
  const visits = readJSON(VISITS_PATH, []);
  visits.push({ path: pagePath, ip: ip || '', ts: Date.now() });
  if (visits.length > MAX_VISITS) visits.splice(0, visits.length - MAX_VISITS);
  writeVisits(visits);
}

// kind: 'admin_login' | 'customer_login' | 'customer_signup'
function recordLogin(kind, identifier, success, ip, phone) {
  const logins = readJSON(LOGINS_PATH, []);
  logins.push({ kind, identifier: identifier || '', success: !!success, ip: ip || '', phone: phone || '', ts: Date.now() });
  if (logins.length > MAX_LOGINS) logins.splice(0, logins.length - MAX_LOGINS);
  writeLogins(logins);
}

function clearLogins() {
  return writeLogins([]);
}

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function getStats() {
  const visits = readJSON(VISITS_PATH, []);
  const logins = readJSON(LOGINS_PATH, []);
  const now = Date.now();
  const todayStart = startOfToday();

  const days = [];
  for (let i = 13; i >= 0; i--) {
    const dayStart = todayStart - i * DAY_MS;
    const dayEnd = dayStart + DAY_MS;
    const count = visits.reduce((n, v) => (v.ts >= dayStart && v.ts < dayEnd ? n + 1 : n), 0);
    days.push({ label: new Date(dayStart).toLocaleDateString('en-US', { month: 'numeric', day: 'numeric' }), count });
  }

  const visitsToday = visits.reduce((n, v) => (v.ts >= todayStart ? n + 1 : n), 0);

  const uniqueIps = new Set();
  visits.forEach((v) => { if (v.ts >= now - 7 * DAY_MS && v.ip) uniqueIps.add(v.ip); });

  const pageCounts = {};
  visits.forEach((v) => {
    if (v.ts >= now - 30 * DAY_MS) pageCounts[v.path] = (pageCounts[v.path] || 0) + 1;
  });
  const topPages = Object.entries(pageCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([p, count]) => ({ path: p, count }));

  const loginsToday = logins.reduce((n, l) => (l.ts >= todayStart ? n + 1 : n), 0);
  const failedLoginsToday = logins.reduce((n, l) => (l.ts >= todayStart && !l.success ? n + 1 : n), 0);
  const recentLogins = logins.slice(-30).reverse();

  return {
    totalVisits: visits.length,
    visitsToday,
    uniqueVisitors7d: uniqueIps.size,
    loginsToday,
    failedLoginsToday,
    days,
    topPages,
    recentLogins
  };
}

module.exports = { recordVisit, recordLogin, clearLogins, getStats };
