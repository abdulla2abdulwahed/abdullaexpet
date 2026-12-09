// Page-view and login-activity tracking for the admin dashboard.
// Visits are buffered in memory and flushed every few seconds (one write per
// burst instead of one per page view). Login entries are kept for 180 days.
const { files } = require('./db');

const MAX_VISITS = 20000;
const MAX_LOGINS = 2000;
const LOGIN_RETENTION_MS = 180 * 24 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const VISIT_FLUSH_MS = 3000;

let visitFlushTimer = null;
function scheduleVisitFlush() {
  if (visitFlushTimer) return;
  visitFlushTimer = setTimeout(() => {
    visitFlushTimer = null;
    files.visits.save().catch((err) => console.error('[analytics] could not save visits:', err.message));
  }, VISIT_FLUSH_MS);
  visitFlushTimer.unref();
}

function safeGet(file) {
  try {
    const v = file.get();
    return Array.isArray(v) ? v : [];
  } catch (err) {
    console.error(`[analytics] ${err.message}`);
    return null;
  }
}

function recordVisit(pagePath, ip) {
  const visits = safeGet(files.visits);
  if (!visits) return; // never overwrite a file we couldn't read
  visits.push({ path: pagePath, ip: ip || '', ts: Date.now() });
  if (visits.length > MAX_VISITS) visits.splice(0, visits.length - MAX_VISITS);
  scheduleVisitFlush();
}

// kind: 'admin_login' | 'customer_login' | 'customer_signup'
function recordLogin(kind, identifier, success, ip, phone, detail) {
  const logins = safeGet(files.logins);
  if (!logins) return Promise.resolve();
  const cutoff = Date.now() - LOGIN_RETENTION_MS;
  const kept = logins.filter((l) => l.ts >= cutoff);
  kept.push({
    kind,
    identifier: String(identifier || '').slice(0, 80),
    success: !!success,
    ip: ip || '',
    phone: phone || '',
    detail: detail ? String(detail).slice(0, 80) : '',
    ts: Date.now()
  });
  if (kept.length > MAX_LOGINS) kept.splice(0, kept.length - MAX_LOGINS);
  return files.logins.save(kept).catch((err) => console.error('[analytics] could not save logins:', err.message));
}

function clearLogins() {
  return files.logins.save([]);
}

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function getStats({ includeLogins = true } = {}) {
  const visits = safeGet(files.visits) || [];
  const logins = safeGet(files.logins) || [];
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
  visits.forEach((v) => {
    if (v.ts >= now - 7 * DAY_MS && v.ip) uniqueIps.add(v.ip);
  });

  const pageCounts = {};
  visits.forEach((v) => {
    if (v.ts >= now - 30 * DAY_MS) pageCounts[v.path] = (pageCounts[v.path] || 0) + 1;
  });
  const topPages = Object.entries(pageCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([p, count]) => ({ path: p, count }));

  const stats = {
    totalVisits: visits.length,
    visitsToday,
    uniqueVisitors7d: uniqueIps.size,
    days,
    topPages
  };
  if (includeLogins) {
    stats.loginsToday = logins.reduce((n, l) => (l.ts >= todayStart ? n + 1 : n), 0);
    stats.failedLoginsToday = logins.reduce((n, l) => (l.ts >= todayStart && !l.success ? n + 1 : n), 0);
    stats.recentLogins = logins.slice(-30).reverse();
  }
  return stats;
}

function flush() {
  if (visitFlushTimer) {
    clearTimeout(visitFlushTimer);
    visitFlushTimer = null;
  }
  return files.visits.data === undefined ? Promise.resolve() : files.visits.save().catch(() => {});
}

module.exports = { recordVisit, recordLogin, clearLogins, getStats, flush };
