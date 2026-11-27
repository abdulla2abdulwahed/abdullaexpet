(function () {
  const TYPES = ['blog', 'property', 'travel', 'car'];
  const TYPE_LABEL = { blog: 'Blog Post', property: 'Property', travel: 'Travel Package', car: 'Car' };
  const KIND_LABEL = { admin_login: 'Admin', customer_login: 'Customer', customer_signup: 'Sign Up' };
  const LANGS = [
    { code: 'ku', label: 'کوردی', dir: 'rtl' },
    { code: 'ar', label: 'العربية', dir: 'rtl' },
    { code: 'en', label: 'English', dir: 'ltr' }
  ];
  const STATUS_LABEL = { active: 'Active', hidden: 'Hidden', sold: 'Sold', rented: 'Rented' };
  const PAGE_LABEL = {
    '/': 'Home',
    '/index.html': 'Home',
    '/properties.html': 'Properties',
    '/travel.html': 'Travel',
    '/cars.html': 'Cars',
    '/blog.html': 'Blog',
    '/about.html': 'About Us',
    '/contact.html': 'Contact',
    '/login.html': 'Log In',
    '/signup.html': 'Sign Up',
    '/profile.html': 'My Profile'
  };

  const api = window.tabloApi;
  const $ = (id) => document.getElementById(id);
  const loginView = $('loginView');
  const appShell = $('appShell');
  const loginForm = $('loginForm');
  const totpForm = $('totpForm');
  const sidebar = $('sidebar');
  const pageTitle = $('pageTitle');
  const newBtn = $('newBtn');
  const newBtnLabel = $('newBtnLabel');
  const navItems = document.querySelectorAll('.nav-item[data-section]');
  const views = document.querySelectorAll('.view');
  const toastStack = $('toastStack');

  let me = null;
  let locations = [];
  let currentSection = 'dashboard';
  const cache = { blog: null, property: null, travel: null, car: null };

  // ---------- Utilities ----------
  function t(str) {
    const lang = localStorage.getItem('tablo_lang');
    const dict = window.TABLO_I18N && window.TABLO_I18N[lang];
    return (dict && dict[str]) || str;
  }
  function retranslate() {
    if (window.tabloTranslate) window.tabloTranslate();
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  // Shows a multi-language value in the admin's UI language, falling back
  // to whichever language has text.
  function pick(obj) {
    if (!obj || typeof obj !== 'object') return obj || '';
    const pref = localStorage.getItem('tablo_lang') || 'ku';
    return obj[pref] || obj.ku || obj.en || obj.ar || '';
  }

  function timeAgo(ts) {
    const diff = Math.max(0, Date.now() - ts);
    const min = Math.floor(diff / 60000);
    if (min < 1) return 'just now';
    if (min < 60) return `${min}m ago`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr}h ago`;
    const day = Math.floor(hr / 24);
    if (day < 30) return `${day}d ago`;
    return new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }

  function formatPrice(type, post) {
    if (type === 'blog') return '';
    if (post.price === null || post.price === undefined || post.price === '') return null;
    const n = Number(post.price).toLocaleString('en-US', { maximumFractionDigits: 2 });
    const base = post.currency === 'IQD' ? `${n} IQD` : `$${n}`;
    if (type === 'property' && post.dealType === 'rent') return `${base} / month`;
    if (type === 'car') return `${base} / day`;
    if (type === 'travel' && post.priceUnit === 'person') return `${base} / person`;
    return base;
  }

  function toast(message, type = 'success') {
    const el = document.createElement('div');
    el.className = `toast${type === 'error' ? ' error' : ''}`;
    el.setAttribute('role', 'status');
    el.textContent = t(message);
    toastStack.appendChild(el);
    setTimeout(() => {
      el.style.transition = 'opacity 0.3s ease';
      el.style.opacity = '0';
      setTimeout(() => el.remove(), 300);
    }, 3600);
  }

  function openModal(el) { el.classList.add('open'); }
  function closeModal(el) { el.classList.remove('open'); }

  document.querySelectorAll('.modal-overlay').forEach((overlay) => {
    overlay.addEventListener('click', (e) => { if (e.target === overlay) closeModal(overlay); });
    overlay.querySelectorAll('[data-close]').forEach((btn) => btn.addEventListener('click', () => closeModal(overlay)));
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') document.querySelectorAll('.modal-overlay.open').forEach(closeModal);
  });

  function confirmDialog(message) {
    const modal = $('confirmModal');
    $('confirmMessage').textContent = t(message);
    openModal(modal);
    return new Promise((resolve) => {
      const okBtn = $('confirmOk');
      const cleanup = (result) => {
        closeModal(modal);
        okBtn.removeEventListener('click', onOk);
        resolve(result);
      };
      const onOk = () => cleanup(true);
      okBtn.addEventListener('click', onOk);
      modal.querySelectorAll('[data-close]').forEach((btn) =>
        btn.addEventListener('click', () => cleanup(false), { once: true })
      );
    });
  }

  function busy(form, on) {
    const btn = form.querySelector('button[type=submit]');
    const spin = form.querySelector('.spinner');
    if (btn) btn.disabled = on;
    if (spin) spin.classList.toggle('on', on);
  }

  // Central API call: handles expired sessions in one place.
  async function call(method, url, opts) {
    const res = await api.request(url, Object.assign({ method }, opts));
    if (res.status === 401 && me) {
      me = null;
      showLogin('Session expired, please sign in again.');
      return null;
    }
    return res;
  }

  // ---------- Sign in ----------
  function showApp(user) {
    me = user;
    loginView.style.display = 'none';
    appShell.style.display = 'flex';
    $('whoName').textContent = user.username;
    $('whoRole').textContent = user.role === 'admin' ? 'Admin' : 'Editor';
    document.body.classList.toggle('role-editor', user.role !== 'admin');
    loadOptions().then(() => {
      refreshCounts();
      setSection('dashboard');
    });
  }

  function showLogin(message) {
    appShell.style.display = 'none';
    loginView.style.display = 'flex';
    totpForm.style.display = 'none';
    loginForm.style.display = '';
    $('loginError').textContent = message ? t(message) : '';
    Object.keys(cache).forEach((k) => { cache[k] = null; });
  }

  async function checkSession() {
    const res = await api.get('/api/admin/session');
    if (res.data.csrf) api.setToken(res.data.csrf);
    if (res.data.loggedIn) showApp(res.data.user);
    else showLogin(res.data.setupNeeded ? 'No admin accounts exist yet. Create one on the server: npm run admin -- create <username> --role admin' : '');
  }

  $('pwToggle').addEventListener('click', () => {
    const input = $('loginPassword');
    input.type = input.type === 'password' ? 'text' : 'password';
  });

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    $('loginError').textContent = '';
    $('loginSubmit').disabled = true;
    $('loginSpinner').classList.add('on');
    try {
      const { data } = await api.post('/api/admin/login', {
        json: { username: $('loginUsername').value, password: $('loginPassword').value }
      });
      if (data.ok && data.needs2fa) {
        loginForm.style.display = 'none';
        totpForm.style.display = '';
        $('totpError').textContent = '';
        $('totpCode').value = '';
        $('totpCode').focus();
      } else if (data.ok) {
        loginForm.reset();
        showApp(data.user);
      } else {
        $('loginError').textContent = t(data.error || 'Sign in failed');
      }
    } catch {
      $('loginError').textContent = t('Could not reach the server. Check your connection.');
    } finally {
      $('loginSubmit').disabled = false;
      $('loginSpinner').classList.remove('on');
    }
  });

  totpForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    $('totpError').textContent = '';
    $('totpSubmit').disabled = true;
    $('totpSpinner').classList.add('on');
    try {
      const { data } = await api.post('/api/admin/login/2fa', { json: { code: $('totpCode').value } });
      if (data.ok) {
        loginForm.reset();
        totpForm.reset();
        showApp(data.user);
      } else if (data.restart) {
        showLogin(data.error);
      } else {
        $('totpError').textContent = t(data.error || 'Incorrect code');
        $('totpCode').select();
      }
    } finally {
      $('totpSubmit').disabled = false;
      $('totpSpinner').classList.remove('on');
    }
  });
  $('totpBack').addEventListener('click', () => showLogin());

  $('logoutBtn').addEventListener('click', async () => {
    await api.post('/api/admin/logout');
    me = null;
    showLogin();
  });

  // ---------- Form building blocks ----------
  // Title/description (etc.) in 3 languages, as tabs.
  function buildI18nBlock(block) {
    const fields = block.dataset.fields.split('|').map((f) => {
      const [name, label, kind, req] = f.split(':');
      return { name, label, kind, required: req === 'required' };
    });
    const tabs = document.createElement('div');
    tabs.className = 'lang-tabs';
    tabs.setAttribute('role', 'tablist');
    const panes = [];
    LANGS.forEach((lang, i) => {
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.className = 'lang-tab' + (i === 0 ? ' active' : '');
      tab.dataset.lang = lang.code;
      tab.setAttribute('role', 'tab');
      tab.innerHTML = `<span class="dot"></span>${lang.label}`;
      tabs.appendChild(tab);

      const pane = document.createElement('div');
      pane.className = 'lang-pane' + (i === 0 ? ' active' : '');
      pane.dataset.lang = lang.code;
      pane.dir = lang.dir;
      pane.lang = lang.code;
      fields.forEach((f) => {
        const wrap = document.createElement('div');
        wrap.className = 'field';
        const label = document.createElement('label');
        label.textContent = `${f.label}${f.required ? ' *' : ''}`;
        const input = document.createElement(f.kind === 'textarea' ? 'textarea' : 'input');
        input.name = `${f.name}_${lang.code}`;
        input.maxLength = f.kind === 'textarea' ? 8000 : 160;
        if (f.required) input.dataset.titleField = '1';
        wrap.append(label, input);
        pane.appendChild(wrap);
      });
      panes.push(pane);
      tab.addEventListener('click', () => {
        tabs.querySelectorAll('.lang-tab').forEach((x) => x.classList.toggle('active', x === tab));
        panes.forEach((p) => p.classList.toggle('active', p === pane));
      });
    });
    block.append(tabs, ...panes);
    const hint = document.createElement('span');
    hint.className = 'hint';
    hint.style.marginTop = '-6px';
    hint.style.marginBottom = '14px';
    hint.textContent = 'Fill in at least one language. Visitors see their own language, or another one if it is empty.';
    block.appendChild(hint);
    block.addEventListener('input', () => updateLangDots(block));
  }

  function updateLangDots(block) {
    block.querySelectorAll('.lang-tab').forEach((tab) => {
      const pane = block.querySelector(`.lang-pane[data-lang="${tab.dataset.lang}"]`);
      const filled = Array.from(pane.querySelectorAll('input, textarea')).some((i) => i.value.trim());
      tab.querySelector('.dot').classList.toggle('filled', filled);
    });
  }

  function buildPriceBlock(block) {
    const unit = block.dataset.priceUnit
      ? `<div class="field"><label>Price is</label><select name="priceUnit"><option value="person">Per person</option><option value="package">For the whole package</option></select></div>`
      : '';
    block.innerHTML = `
      <div class="${unit ? 'row3' : 'row2'}">
        <div class="field"><label class="price-label">${escapeHtml(block.dataset.priceLabel)}</label>
          <input name="price" type="text" inputmode="decimal" autocomplete="off" placeholder="Leave empty if not decided yet" />
        </div>
        <div class="field"><label>Currency</label><select name="currency"><option value="USD">USD ($)</option><option value="IQD">IQD (Iraqi dinar)</option></select></div>
        ${unit}
      </div>`;
  }

  function buildStatusBlock(block) {
    const statuses = block.dataset.statuses.split('|').map((s) => s.split(':'));
    block.innerHTML = `
      <div class="row3">
        <div class="field"><label>Status</label><select name="status">${statuses.map(([v, l]) => `<option value="${v}">${escapeHtml(l)}</option>`).join('')}</select></div>
        <div class="field"><label>Badge</label>
          <select name="badge">
            <option value="">None</option>
            <option value="new">New</option>
            <option value="exclusive">Exclusive</option>
            <option value="price_reduced">Price reduced</option>
            <option value="hot_deal">Hot deal</option>
            <option value="limited_offer">Limited offer</option>
          </select>
        </div>
        <div class="field"><label>Homepage</label>
          <input type="hidden" name="featured" value="0" />
          <label class="check"><input type="checkbox" name="featured" value="1" /> Featured on homepage</label>
        </div>
      </div>`;
  }

  document.querySelectorAll('.i18n-block').forEach(buildI18nBlock);
  document.querySelectorAll('.price-block').forEach(buildPriceBlock);
  document.querySelectorAll('.status-block').forEach(buildStatusBlock);

  // Property: the price label follows Sale/Rent.
  document.querySelectorAll('[data-deal-type]').forEach((sel) => {
    const form = sel.closest('form');
    const update = () => {
      const block = form.querySelector('.price-block');
      const label = form.querySelector('.price-label');
      label.textContent = t(sel.value === 'rent' ? block.dataset.rentLabel : block.dataset.priceLabel);
      const rented = form.querySelector('select[name=status] option[value=rented]');
      const sold = form.querySelector('select[name=status] option[value=sold]');
      if (rented) rented.hidden = sel.value === 'sale';
      if (sold) sold.hidden = sel.value === 'rent';
    };
    sel.addEventListener('change', update);
    form.addEventListener('reset', () => setTimeout(update, 0));
    update();
  });

  async function loadOptions() {
    const res = await call('GET', '/api/admin/posts/options');
    if (!res || !res.ok) return;
    locations = res.data.locations || [];
    document.querySelectorAll('select[data-locations]').forEach((sel) => {
      const keep = sel.value;
      sel.innerHTML = '<option value="">Not set</option>' +
        locations.map((c) => `<option value="${escapeHtml(c.id)}">${escapeHtml(pick(c.name))}</option>`).join('');
      sel.value = keep;
    });
  }

  // ---------- Navigation ----------
  function setSection(key) {
    currentSection = key;
    navItems.forEach((item) => item.classList.toggle('active', item.dataset.section === key));
    views.forEach((view) => view.classList.toggle('active', view.dataset.view === key));
    sidebar.classList.remove('open');

    if (key === 'dashboard') {
      pageTitle.textContent = 'Dashboard';
      newBtn.style.display = 'none';
      loadRecent();
      loadAnalytics();
    } else {
      pageTitle.textContent = document.querySelector(`.view[data-view="${key}"] h2`).textContent;
      newBtn.style.display = '';
      newBtnLabel.textContent = `New ${TYPE_LABEL[key]}`;
      newBtn.setAttribute('aria-label', `New ${TYPE_LABEL[key]}`);
      loadList(key);
    }
    retranslate();
  }

  navItems.forEach((item) => item.addEventListener('click', () => setSection(item.dataset.section)));
  $('sidebarToggle').addEventListener('click', () => sidebar.classList.toggle('open'));

  // ---------- Data loading ----------
  async function fetchType(type) {
    const res = await call('GET', `/api/admin/posts/${type}`);
    if (!res || !res.ok) return null;
    cache[type] = res.data.posts;
    return res.data.posts;
  }

  async function refreshCounts() {
    await Promise.all(TYPES.map(async (type) => {
      const posts = cache[type] || await fetchType(type);
      const n = posts ? posts.length : 0;
      document.querySelectorAll(`[data-count="${type}"], [data-count-pill="${type}"]`).forEach((el) => (el.textContent = n));
      const statEl = document.querySelector(`[data-stat="${type}"]`);
      if (statEl) statEl.textContent = n;
    }));
  }

  function locationName(id) {
    const c = locations.find((x) => x.id === id);
    return c ? pick(c.name) : '';
  }

  function subtitleFor(type, post) {
    const cat = post.category ? post.category.charAt(0).toUpperCase() + post.category.slice(1) : '';
    switch (type) {
      case 'blog': return [cat, post.readTime ? `${post.readTime} min read` : ''].filter(Boolean).join(' · ');
      case 'property': return [cat, post.dealType === 'rent' ? 'For rent' : 'For sale', locationName(post.city) || post.addressText].filter(Boolean).join(' · ');
      case 'travel': return [cat, pick(post.destination), post.nights ? `${post.nights} nights` : ''].filter(Boolean).join(' · ');
      case 'car': return [cat, post.brand].filter(Boolean).join(' · ');
      default: return '';
    }
  }

  function emptyStateHtml(label) {
    return `<div class="empty-state">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="3" y="7" width="18" height="14" rx="2"/><path d="M3 7l3-4h12l3 4"/><path d="M9 12h6"/></svg>
      <p>No ${escapeHtml(label)} yet. Click "New" to add the first one.</p>
    </div>`;
  }

  function thumbFor(post) {
    const src = post.cover || (post.images && post.images[0]) || post.image;
    return src ? `<img class="thumb-sm" src="${escapeHtml(src)}" alt="" loading="lazy">` : '<div class="thumb-sm"></div>';
  }

  function rowHtml(type, post) {
    const price = formatPrice(type, post);
    const priceCell = type === 'blog'
      ? '<div class="t-price"></div>'
      : price === null
        ? '<div class="t-price missing">No price yet</div>'
        : `<div class="t-price">${escapeHtml(price)}</div>`;
    const status = post.status || 'active';
    return `
      <div class="t-row" data-id="${escapeHtml(post.id)}">
        ${thumbFor(post)}
        <div>
          <div class="t-title">${escapeHtml(pick(post.title) || '(untitled)')}${post.featured ? '<span class="star-flag" title="Featured on homepage">★</span>' : ''}</div>
          <div class="t-sub">${escapeHtml(subtitleFor(type, post))}</div>
        </div>
        ${priceCell}
        <div><span class="st ${escapeHtml(status)}">${escapeHtml(STATUS_LABEL[status] || status)}</span></div>
        <div class="row-actions">
          <button class="row-edit" type="button" aria-label="Edit">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z"/></svg>
          </button>
          <button class="row-del admin-only" type="button" aria-label="Delete">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>
          </button>
        </div>
      </div>`;
  }

  const HEAD_ROW = `
    <div class="t-row t-head">
      <div></div><div>Title</div><div>Price</div><div>Status</div><div></div>
    </div>`;

  function bindRows(container, items) {
    container.querySelectorAll('.t-row[data-id]').forEach((row, i) => {
      const { type, post } = items[i];
      row.querySelector('.row-del').addEventListener('click', () => handleDelete(type, post));
      row.querySelector('.row-edit').addEventListener('click', () => openEditModal(type, post));
    });
  }

  async function loadList(type) {
    const container = $(`list-${type}`);
    container.innerHTML = '<div class="loading-row">Loading…</div>';
    const posts = await fetchType(type);
    if (posts === null) return;
    document.querySelectorAll(`[data-count-pill="${type}"], [data-count="${type}"]`).forEach((el) => (el.textContent = posts.length));
    if (!posts.length) {
      container.innerHTML = emptyStateHtml(type === 'blog' ? 'blog posts' : type === 'car' ? 'cars' : `${type} listings`);
      retranslate();
      return;
    }
    container.innerHTML = HEAD_ROW + posts.map((p) => rowHtml(type, p)).join('');
    bindRows(container, posts.map((post) => ({ type, post })));
    retranslate();
  }

  async function loadRecent() {
    const container = $('recentTable');
    container.innerHTML = '<div class="loading-row">Loading…</div>';
    const all = [];
    for (const type of TYPES) {
      const posts = cache[type] || await fetchType(type);
      (posts || []).forEach((post) => all.push({ type, post }));
    }
    all.sort((a, b) => b.post.createdAt - a.post.createdAt);
    const recent = all.slice(0, 8);
    if (!recent.length) {
      container.innerHTML = emptyStateHtml('posts');
      retranslate();
      return;
    }
    container.innerHTML = HEAD_ROW + recent.map((x) => rowHtml(x.type, x.post)).join('');
    bindRows(container, recent);
    retranslate();
  }

  async function loadAnalytics() {
    const res = await call('GET', '/api/admin/analytics');
    if (!res || !res.data.ok) return;
    const s = res.data.stats;

    $('statVisitsToday').textContent = s.visitsToday;
    $('statTotalVisits').textContent = s.totalVisits;
    $('statUniqueVisitors').textContent = s.uniqueVisitors7d;
    if (s.loginsToday !== undefined) $('statLoginsToday').textContent = s.loginsToday;

    const chart = $('visitsChart');
    const max = Math.max(1, ...s.days.map((d) => d.count));
    chart.innerHTML = s.days.map((d) => `
      <div class="chart-bar" title="${escapeHtml(d.label)}: ${d.count} visit${d.count === 1 ? '' : 's'}">
        <div class="fill" style="height:${Math.round((d.count / max) * 100)}%"></div>
        <div class="lbl">${escapeHtml(d.label)}</div>
      </div>`).join('');

    const topPages = $('topPagesList');
    if (!s.topPages.length) {
      topPages.innerHTML = '<p style="color:var(--muted);font-size:13px;">No visits recorded yet.</p>';
    } else {
      const byLabel = {};
      s.topPages.forEach((p) => {
        const label = PAGE_LABEL[p.path] || p.path;
        byLabel[label] = (byLabel[label] || 0) + p.count;
      });
      const merged = Object.entries(byLabel).sort((a, b) => b[1] - a[1]);
      const pmax = Math.max(1, ...merged.map(([, count]) => count));
      topPages.innerHTML = merged.map(([label, count]) => `
        <div class="tp-row">
          <div class="tp-path">${escapeHtml(label)}</div>
          <div class="tp-bar-wrap"><div class="tp-bar" style="width:${Math.round((count / pmax) * 100)}%"></div></div>
          <div class="tp-count">${count}</div>
        </div>`).join('');
    }

    if (s.recentLogins) {
      const loginsTable = $('loginsTable');
      const headRow = `<div class="login-row t-head">
        <div class="lr-time">Time</div><div class="lr-kind">Type</div><div class="lr-id">Account</div><div class="lr-phone">Phone</div><div class="lr-ip">IP</div><div>Status</div>
      </div>`;
      if (!s.recentLogins.length) {
        loginsTable.innerHTML = headRow + '<div class="login-row"><div style="color:var(--muted);font-size:13px;">No login activity yet.</div></div>';
      } else {
        loginsTable.innerHTML = headRow + s.recentLogins.map((l) => `
          <div class="login-row">
            <div class="lr-time">${escapeHtml(timeAgo(l.ts))}</div>
            <div class="lr-kind">${escapeHtml(KIND_LABEL[l.kind] || l.kind)}</div>
            <div class="lr-id">${escapeHtml(l.identifier || '—')}${l.detail ? `<div class="t-sub">${escapeHtml(l.detail)}</div>` : ''}</div>
            <div class="lr-phone">${escapeHtml(l.phone || '—')}</div>
            <div class="lr-ip">${escapeHtml(l.ip || '—')}</div>
            <span class="status-badge ${l.success ? 'ok' : 'fail'}">${l.success ? 'Success' : 'Failed'}</span>
          </div>`).join('');
      }
    }
    retranslate();
  }

  $('clearLoginsBtn').addEventListener('click', async () => {
    const ok = await confirmDialog('Delete all login history? This cannot be undone.');
    if (!ok) return;
    const res = await call('DELETE', '/api/admin/analytics/logins');
    if (!res) return;
    if (res.data.ok) {
      toast('Login history cleared');
      loadAnalytics();
    } else {
      toast(res.data.error || 'Could not clear login history', 'error');
    }
  });

  async function handleDelete(type, post) {
    const ok = await confirmDialog(`Delete "${pick(post.title) || 'this item'}"? Its photos and video are deleted too. This cannot be undone.`);
    if (!ok) return;
    const res = await call('DELETE', `/api/admin/posts/${type}/${post.id}`);
    if (!res) return;
    if (res.data.ok) {
      toast('Deleted');
      cache[type] = null;
      if (currentSection === 'dashboard') loadRecent(); else loadList(type);
      refreshCounts();
    } else {
      toast(res.data.error || 'Could not delete', 'error');
    }
  }

  // ---------- Image / video previews ----------
  document.querySelectorAll('.img-drop.multi input[type=file]').forEach((input) => {
    const prevMulti = input.previousElementSibling;
    input.addEventListener('change', () => {
      prevMulti.innerHTML = '';
      Array.from(input.files).forEach((file) => {
        const img = document.createElement('img');
        img.src = URL.createObjectURL(file);
        img.onload = () => URL.revokeObjectURL(img.src);
        prevMulti.appendChild(img);
      });
    });
  });

  document.querySelectorAll('.vid-drop input[type=file]').forEach((input) => {
    const prev = input.previousElementSibling;
    input.addEventListener('change', () => {
      const file = input.files[0];
      if (prev.dataset.blobUrl) URL.revokeObjectURL(prev.dataset.blobUrl);
      if (!file) { prev.removeAttribute('src'); prev.style.display = 'none'; return; }
      const url = URL.createObjectURL(file);
      prev.dataset.blobUrl = url;
      prev.src = url;
      prev.style.display = 'block';
    });
  });

  // ---------- Add / edit forms ----------
  function resetForm(type) {
    const form = $(`form-${type}`);
    form.reset();
    delete form.dataset.editId;
    const prevMulti = form.querySelector('.prev-multi');
    if (prevMulti) prevMulti.innerHTML = '';
    const vidPrev = form.querySelector('.vid-drop .prev');
    if (vidPrev) {
      if (vidPrev.dataset.blobUrl) URL.revokeObjectURL(vidPrev.dataset.blobUrl);
      vidPrev.removeAttribute('src');
      delete vidPrev.dataset.blobUrl;
      vidPrev.style.display = 'none';
    }
    form.querySelector('.error-msg').textContent = '';
    const block = form.querySelector('.i18n-block');
    if (block) {
      block.querySelector('.lang-tab').click();
      updateLangDots(block);
    }
    const h3 = document.querySelector(`#modal-${type} .modal-head h3`);
    h3.textContent = h3.dataset.addLabel;
    const submitSpan = form.querySelector('button[type=submit] span');
    submitSpan.textContent = submitSpan.dataset.addLabel;
  }

  function setField(form, name, value) {
    const els = form.querySelectorAll(`[name="${name}"]`);
    if (!els.length) return;
    els.forEach((el) => {
      if (el.type === 'file' || el.type === 'hidden') return;
      if (el.type === 'checkbox') {
        el.checked = Array.isArray(value) ? value.includes(el.value) : !!value;
      } else {
        el.value = value === null || value === undefined ? '' : value;
      }
    });
  }

  function openEditModal(type, post) {
    const form = $(`form-${type}`);
    resetForm(type);
    form.dataset.editId = post.id;
    Object.entries(post).forEach(([key, value]) => {
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        LANGS.forEach((l) => setField(form, `${key}_${l.code}`, value[l.code]));
      } else {
        setField(form, key, value);
      }
    });
    const dealSel = form.querySelector('[data-deal-type]');
    if (dealSel) dealSel.dispatchEvent(new Event('change'));
    const block = form.querySelector('.i18n-block');
    if (block) updateLangDots(block);

    const prevMulti = form.querySelector('.prev-multi');
    const images = post.images && post.images.length ? post.images : post.image ? [post.image] : [];
    images.forEach((src) => {
      const img = document.createElement('img');
      img.src = src;
      prevMulti.appendChild(img);
    });
    if (post.video) {
      const vidPrev = form.querySelector('.vid-drop .prev');
      vidPrev.src = post.video;
      vidPrev.style.display = 'block';
    }
    document.querySelector(`#modal-${type} .modal-head h3`).textContent = `Edit ${TYPE_LABEL[type]}`;
    form.querySelector('button[type=submit] span').textContent = 'Save Changes';
    retranslate();
    openModal($(`modal-${type}`));
  }

  newBtn.addEventListener('click', () => {
    resetForm(currentSection);
    retranslate();
    openModal($(`modal-${currentSection}`));
  });

  TYPES.forEach((type) => {
    const form = $(`form-${type}`);
    const submitSpan = form.querySelector('button[type=submit] span');
    submitSpan.dataset.addLabel = submitSpan.textContent;
    const h3 = document.querySelector(`#modal-${type} .modal-head h3`);
    h3.dataset.addLabel = h3.textContent;
    const errorEl = form.querySelector('.error-msg');

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errorEl.textContent = '';
      const hasTitle = Array.from(form.querySelectorAll('[data-title-field]')).some((i) => i.value.trim());
      if (!hasTitle) {
        errorEl.textContent = t('Add a title in at least one language.');
        return;
      }
      busy(form, true);
      try {
        const editId = form.dataset.editId;
        const fd = new FormData(form);
        // An empty file input still submits an empty part; drop it.
        ['images', 'video'].forEach((name) => {
          const files = fd.getAll(name).filter((f) => f && f.size > 0);
          fd.delete(name);
          files.forEach((f) => fd.append(name, f));
        });
        const url = editId ? `/api/admin/posts/${type}/${editId}` : `/api/admin/posts/${type}`;
        const res = await call(editId ? 'PUT' : 'POST', url, { body: fd });
        if (!res) return;
        if (res.data.ok) {
          resetForm(type);
          closeModal($(`modal-${type}`));
          toast(editId ? `${TYPE_LABEL[type]} updated` : `${TYPE_LABEL[type]} published`);
          cache[type] = null;
          if (currentSection === 'dashboard') loadRecent(); else if (currentSection === type) loadList(type);
          refreshCounts();
        } else {
          errorEl.textContent = t(res.data.error || (res.status === 413 ? 'The upload is too large.' : 'Could not save'));
        }
      } catch {
        errorEl.textContent = t('Could not reach the server. Check your connection and try again.');
      } finally {
        busy(form, false);
      }
    });
  });

  // ---------- Account security ----------
  const accountModal = $('accountModal');
  function showTfaState() {
    $('tfaOff').style.display = me && !me.totpEnabled ? '' : 'none';
    $('tfaOn').style.display = me && me.totpEnabled ? '' : 'none';
    $('tfaSetup').style.display = 'none';
  }
  $('accountBtn').addEventListener('click', () => {
    ['passwordForm', 'tfaEnableForm', 'tfaDisableForm'].forEach((id) => {
      $(id).reset();
      $(id).querySelector('.error-msg').textContent = '';
    });
    showTfaState();
    sidebar.classList.remove('open');
    retranslate();
    openModal(accountModal);
  });

  $('passwordForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const err = form.querySelector('.error-msg');
    err.textContent = '';
    if (form.newPassword.value !== form.confirmPassword.value) {
      err.textContent = t('The new passwords do not match.');
      return;
    }
    busy(form, true);
    try {
      const res = await call('POST', '/api/admin/account/password', {
        json: { currentPassword: form.currentPassword.value, newPassword: form.newPassword.value }
      });
      if (!res) return;
      if (res.data.ok) {
        form.reset();
        toast('Password changed. Other devices have been signed out.');
      } else {
        err.textContent = t(res.data.error || 'Could not change password');
      }
    } finally {
      busy(form, false);
    }
  });

  $('tfaStart').addEventListener('click', async () => {
    const res = await call('POST', '/api/admin/account/2fa/setup');
    if (!res) return;
    if (!res.data.ok) return toast(res.data.error || 'Could not start setup', 'error');
    // The QR code is SVG generated by our own server from the setup link.
    $('tfaQr').innerHTML = res.data.qrSvg;
    $('tfaSecret').textContent = res.data.secret.replace(/(.{4})/g, '$1 ').trim();
    $('tfaLink').href = res.data.otpauthUrl;
    $('tfaOff').style.display = 'none';
    $('tfaSetup').style.display = '';
  });

  $('tfaEnableForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const err = form.querySelector('.error-msg');
    err.textContent = '';
    busy(form, true);
    try {
      const res = await call('POST', '/api/admin/account/2fa/enable', { json: { code: form.code.value } });
      if (!res) return;
      if (res.data.ok) {
        me.totpEnabled = true;
        showTfaState();
        toast('Two-factor sign-in is on');
      } else {
        err.textContent = t(res.data.error || 'Could not turn it on');
      }
    } finally {
      busy(form, false);
    }
  });

  $('tfaDisableForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const err = form.querySelector('.error-msg');
    err.textContent = '';
    busy(form, true);
    try {
      const res = await call('POST', '/api/admin/account/2fa/disable', { json: { password: form.password.value } });
      if (!res) return;
      if (res.data.ok) {
        me.totpEnabled = false;
        form.reset();
        showTfaState();
        toast('Two-factor sign-in is off');
      } else {
        err.textContent = t(res.data.error || 'Could not turn it off');
      }
    } finally {
      busy(form, false);
    }
  });

  checkSession().catch(() => showLogin('Could not reach the server.'));
})();
