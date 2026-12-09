/* ===== TABLO — API helper =====
   Every state-changing request (POST/PUT/DELETE) must carry the session's
   CSRF token in an X-CSRF-Token header. This helper fetches the token once,
   attaches it automatically, picks up the fresh token the server returns
   after sign-in/sign-out, and retries once if the token has expired. */
(function () {
  let token = null;

  async function fetchToken() {
    const res = await fetch('/api/csrf', { credentials: 'same-origin' });
    const data = await res.json();
    token = data.token;
    return token;
  }

  async function request(url, opts, retried) {
    const o = opts || {};
    const method = (o.method || 'GET').toUpperCase();
    const headers = Object.assign({}, o.headers);
    let body = o.body;
    if (o.json !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(o.json);
    }
    if (method !== 'GET' && method !== 'HEAD') {
      if (!token) await fetchToken();
      headers['X-CSRF-Token'] = token;
    }
    const res = await fetch(url, { method, headers, body, credentials: 'same-origin' });
    let data = {};
    try {
      data = await res.json();
    } catch (e) {
      data = {};
    }
    if (data && data.csrf) token = data.csrf;
    if (res.status === 403 && data && data.code === 'csrf' && !retried) {
      await fetchToken();
      return request(url, o, true);
    }
    return { ok: res.ok, status: res.status, data: data || {} };
  }

  window.tabloApi = {
    request,
    setToken(t) { if (t) token = t; },
    get(url) { return request(url, { method: 'GET' }); },
    post(url, opts) { return request(url, Object.assign({}, opts, { method: 'POST' })); },
    put(url, opts) { return request(url, Object.assign({}, opts, { method: 'PUT' })); },
    del(url, opts) { return request(url, Object.assign({}, opts, { method: 'DELETE' })); }
  };
})();
