(function () {
  const TYPES = ['blog', 'property', 'travel', 'car'];
  const TYPE_LABEL = { blog: 'Blog Post', property: 'Property', travel: 'Travel Package', car: 'Car' };
  const KIND_LABEL = { admin_login: 'Admin', customer_login: 'Customer', customer_signup: 'Sign Up' };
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

  const loginView = document.getElementById('loginView');
  const appShell = document.getElementById('appShell');
  const loginForm = document.getElementById('loginForm');
  const loginError = document.getElementById('loginError');
  const loginSubmit = document.getElementById('loginSubmit');
  const loginSpinner = document.getElementById('loginSpinner');
  const logoutBtn = document.getElementById('logoutBtn');
  const sidebar = document.getElementById('sidebar');
  const sidebarToggle = document.getElementById('sidebarToggle');
  const pageTitle = document.getElementById('pageTitle');
  const newBtn = document.getElementById('newBtn');
  const newBtnLabel = document.getElementById('newBtnLabel');
  const navItems = document.querySelectorAll('.nav-item[data-section]');
  const views = document.querySelectorAll('.view');
  const toastStack = document.getElementById('toastStack');

  let currentSection = 'dashboard';
  const cache = { blog: null, property: null, travel: null, car: null };

  // ---------- Utilities ----------
  function t(str) {
    const lang = localStorage.getItem('tablo_lang');
    const dict = window.TABLO_I18N && window.TABLO_I18N[lang];
    return (dict && dict[str]) || str;
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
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

  function toast(message, type = 'success') {
    const el = document.createElement('div');
    el.className = `toast${type === 'error' ? ' error' : ''}`;
    el.textContent = t(message);
    toastStack.appendChild(el);
    setTimeout(() => {
      el.style.transition = 'opacity 0.3s ease';
      el.style.opacity = '0';
      setTimeout(() => el.remove(), 300);
    }, 3200);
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
    const modal = document.getElementById('confirmModal');
    document.getElementById('confirmMessage').textContent = t(message);
    openModal(modal);
    return new Promise((resolve) => {
      const okBtn = document.getElementById('confirmOk');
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

  // ---------- Auth ----------
  function showApp() {
    loginView.style.display = 'none';
    appShell.style.display = 'flex';
    refreshCounts();
    setSection('dashboard');
  }
  function showLogin(message) {
    appShell.style.display = 'none';
    loginView.style.display = 'flex';
    loginError.textContent = message ? t(message) : '';
  }

  async function checkSession() {
    const res = await fetch('/api/admin/session');
    const data = await res.json();
    if (data.loggedIn) showApp(); else showLogin();
  }

  const pwToggle = document.getElementById('pwToggle');
  const pwInput = document.getElementById('loginPassword');
  pwToggle.addEventListener('click', () => {
    pwInput.type = pwInput.type === 'password' ? 'text' : 'password';
  });

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    loginError.textContent = '';
    loginSubmit.disabled = true;
    loginSpinner.classList.add('on');
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: pwInput.value })
      });
      const data = await res.json();
      if (data.ok) {
        loginForm.reset();
        showApp();
      } else {
        loginError.textContent = t(data.error || 'Login failed');
      }
    } finally {
      loginSubmit.disabled = false;
      loginSpinner.classList.remove('on');
    }
  });

  logoutBtn.addEventListener('click', async () => {
    await fetch('/api/admin/logout', { method: 'POST' });
    showLogin();
  });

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
    if (window.tabloTranslate) window.tabloTranslate();
  }

  navItems.forEach((item) => item.addEventListener('click', () => setSection(item.dataset.section)));
  sidebarToggle.addEventListener('click', () => sidebar.classList.toggle('open'));
  // ---------- Data loading ----------
  async function fetchType(type) {
    const res = await fetch(`/api/posts/${type}`);
    if (res.status === 401) { showLogin('Session expired, please log in again.'); return null; }
    const data = await res.json();
    cache[type] = data.posts;
    return data.posts;
  }

  async function refreshCounts() {
    await Promise.all(TYPES.map(async (type) => {
      const posts = cache[type] || await fetchType(type);
      const n = posts ? posts.length : 0;
      document.querySelectorAll(`[data-count="${type}"]`).forEach((el) => (el.textContent = n));
      document.querySelectorAll(`[data-count-pill="${type}"]`).forEach((el) => (el.textContent = n));
      const statEl = document.querySelector(`[data-stat="${type}"]`);
      if (statEl) statEl.textContent = n;
    }));
  }

  function subtitleFor(type, post) {
    switch (type) {
      case 'blog': return post.readTime || '';
      case 'property': return post.location;
      case 'travel': return post.location;
      case 'car': return post.brand;
      default: return '';
    }
  }

  function categoryFor(type, post) {
    if (type === 'car') return post.category ? post.category.toUpperCase() : '';
    return post.category ? post.category.charAt(0).toUpperCase() + post.category.slice(1) : '';
  }

  function emptyStateHtml(label) {
    return `<div class="empty-state">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="3" y="7" width="18" height="14" rx="2"/><path d="M3 7l3-4h12l3 4"/><path d="M9 12h6"/></svg>
      <p>No ${label} yet — click "New" to add the first one.</p>
    </div>`;
  }

  function thumbFor(type, post) {
    const src = (post.images && post.images[0]) || post.image;
    return src ? `<img class="thumb-sm" src="${src}" alt="">` : `<div class="thumb-sm"></div>`;
  }

  function rowHtml(type, post) {
    return `
      <div class="t-row" data-id="${post.id}">
        ${thumbFor(type, post)}
        <div>
          <div class="t-title">${escapeHtml(post.title)}</div>
          <div class="t-sub">${escapeHtml(subtitleFor(type, post))}</div>
        </div>
        <div><span class="t-badge">${escapeHtml(categoryFor(type, post))}</span></div>
        <div class="t-time">${timeAgo(post.createdAt)}</div>
        <div class="row-actions">
          <button class="row-edit" type="button" aria-label="Edit">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z"/></svg>
          </button>
          <button class="row-del" type="button" aria-label="Delete">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>
          </button>
        </div>
      </div>`;
  }

  const HEAD_ROW = `
    <div class="t-row t-head">
      <div></div><div>Title</div><div>Category</div><div class="t-time">Added</div><div></div>
    </div>`;

  async function loadList(type) {
    const container = document.getElementById(`list-${type}`);
    container.innerHTML = `<div class="loading-row">Loading…</div>`;
    const posts = await fetchType(type);
    if (posts === null) return;
    document.querySelectorAll(`[data-count-pill="${type}"]`).forEach((el) => (el.textContent = posts.length));
    document.querySelectorAll(`[data-count="${type}"]`).forEach((el) => (el.textContent = posts.length));

    if (!posts.length) {
      container.innerHTML = emptyStateHtml(type === 'blog' ? 'blog posts' : type === 'car' ? 'cars' : type + ' listings');
      if (window.tabloTranslate) window.tabloTranslate();
      return;
    }
    container.innerHTML = HEAD_ROW + posts.map((p) => rowHtml(type, p)).join('');
    container.querySelectorAll('.t-row[data-id]').forEach((row, i) => {
      row.querySelector('.row-del').addEventListener('click', () => handleDelete(type, row.dataset.id));
      row.querySelector('.row-edit').addEventListener('click', () => openEditModal(type, posts[i]));
    });
    if (window.tabloTranslate) window.tabloTranslate();
  }

  async function loadRecent() {
    const container = document.getElementById('recentTable');
    container.innerHTML = `<div class="loading-row">Loading…</div>`;
    const all = [];
    for (const type of TYPES) {
      const posts = cache[type] || await fetchType(type);
      (posts || []).forEach((p) => all.push({ ...p, __type: type }));
    }
    all.sort((a, b) => b.createdAt - a.createdAt);
    const recent = all.slice(0, 8);
    if (!recent.length) {
      container.innerHTML = emptyStateHtml('posts');
      if (window.tabloTranslate) window.tabloTranslate();
      return;
    }
    container.innerHTML = HEAD_ROW + recent.map((p) => rowHtml(p.__type, p)).join('');
    container.querySelectorAll('.t-row[data-id]').forEach((row, i) => {
      row.querySelector('.row-del').addEventListener('click', () => handleDelete(recent[i].__type, row.dataset.id));
      row.querySelector('.row-edit').addEventListener('click', () => openEditModal(recent[i].__type, recent[i]));
    });
    if (window.tabloTranslate) window.tabloTranslate();
  }

  async function loadAnalytics() {
    const res = await fetch('/api/admin/analytics');
    if (res.status === 401) { showLogin('Session expired, please log in again.'); return; }
    const data = await res.json();
    if (!data.ok) return;
    const s = data.stats;

    document.getElementById('statVisitsToday').textContent = s.visitsToday;
    document.getElementById('statTotalVisits').textContent = s.totalVisits;
    document.getElementById('statUniqueVisitors').textContent = s.uniqueVisitors7d;
    document.getElementById('statLoginsToday').textContent = s.loginsToday;

    const chart = document.getElementById('visitsChart');
    const max = Math.max(1, ...s.days.map((d) => d.count));
    chart.innerHTML = s.days.map((d) => `
      <div class="chart-bar" title="${d.label}: ${d.count} visit${d.count === 1 ? '' : 's'}">
        <div class="fill" style="height:${Math.round((d.count / max) * 100)}%"></div>
        <div class="lbl">${d.label}</div>
      </div>`).join('');

    const topPages = document.getElementById('topPagesList');
    if (!s.topPages.length) {
      topPages.innerHTML = `<p style="color:var(--muted);font-size:13px;">No visits recorded yet.</p>`;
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

    const loginsTable = document.getElementById('loginsTable');
    const headRow = `<div class="login-row t-head">
      <div class="lr-time">Time</div><div class="lr-kind">Type</div><div class="lr-id">Account</div><div class="lr-phone">Phone</div><div class="lr-ip">IP</div><div>Status</div>
    </div>`;
    if (!s.recentLogins.length) {
      loginsTable.innerHTML = headRow + `<div class="login-row"><div style="color:var(--muted);font-size:13px;">No login activity yet.</div></div>`;
    } else {
      loginsTable.innerHTML = headRow + s.recentLogins.map((l) => `
        <div class="login-row">
          <div class="lr-time">${timeAgo(l.ts)}</div>
          <div class="lr-kind">${KIND_LABEL[l.kind] || l.kind}</div>
          <div class="lr-id">${escapeHtml(l.identifier || '—')}</div>
          <div class="lr-phone">${escapeHtml(l.phone || '—')}</div>
          <div class="lr-ip">${escapeHtml(l.ip || '—')}</div>
          <span class="status-badge ${l.success ? 'ok' : 'fail'}">${l.success ? 'Success' : 'Failed'}</span>
        </div>`).join('');
    }
    if (window.tabloTranslate) window.tabloTranslate();
  }

  const clearLoginsBtn = document.getElementById('clearLoginsBtn');
  clearLoginsBtn.addEventListener('click', async () => {
    const ok = await confirmDialog('Delete all login history? This cannot be undone.');
    if (!ok) return;
    const res = await fetch('/api/admin/analytics/logins', { method: 'DELETE' });
    if (res.status === 401) return showLogin('Session expired, please log in again.');
    const data = await res.json();
    if (data.ok) {
      toast('Login history cleared');
      loadAnalytics();
    } else {
      toast(data.error || 'Could not clear login history', 'error');
    }
  });

  async function handleDelete(type, id) {
    const ok = await confirmDialog('Delete this post? This cannot be undone.');
    if (!ok) return;
    const res = await fetch(`/api/posts/${type}/${id}`, { method: 'DELETE' });
    if (res.status === 401) return showLogin('Session expired, please log in again.');
    const data = await res.json();
    if (data.ok) {
      toast('Post deleted');
      cache[type] = null;
      if (currentSection === 'dashboard') loadRecent(); else loadList(type);
      refreshCounts();
    } else {
      toast(data.error || 'Could not delete post', 'error');
    }
  }

  // ---------- Image preview (multi — photo gallery) ----------
  document.querySelectorAll('.img-drop.multi input[type=file]').forEach((input) => {
    const prevMulti = input.previousElementSibling;
    input.addEventListener('change', () => {
      prevMulti.innerHTML = '';
      Array.from(input.files).forEach((file) => {
        const img = document.createElement('img');
        const reader = new FileReader();
        reader.onload = () => { img.src = reader.result; };
        reader.readAsDataURL(file);
        prevMulti.appendChild(img);
      });
    });
  });

  // ---------- Video preview ----------
  document.querySelectorAll('.vid-drop input[type=file]').forEach((input) => {
    const prev = input.previousElementSibling;
    input.addEventListener('change', () => {
      const file = input.files[0];
      if (!file) { prev.removeAttribute('src'); prev.style.display = 'none'; return; }
      if (prev.dataset.blobUrl) URL.revokeObjectURL(prev.dataset.blobUrl);
      const url = URL.createObjectURL(file);
      prev.dataset.blobUrl = url;
      prev.src = url;
      prev.style.display = 'block';
    });
  });

  // ---------- Forms (Add / Edit) ----------
  function resetForm(type) {
    const form = document.getElementById(`form-${type}`);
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
    const h3 = document.querySelector(`#modal-${type} .modal-head h3`);
    if (h3) h3.textContent = h3.dataset.addLabel;
    const submitSpan = form.querySelector('button[type=submit] span');
    if (submitSpan) submitSpan.textContent = submitSpan.dataset.addLabel;
  }

  function openEditModal(type, post) {
    const form = document.getElementById(`form-${type}`);
    resetForm(type);
    form.dataset.editId = post.id;
    Array.from(form.elements).forEach((elm) => {
      if (!elm.name || elm.type === 'file') return;
      if (Object.prototype.hasOwnProperty.call(post, elm.name)) elm.value = post[elm.name] || '';
    });

    const prevMulti = form.querySelector('.prev-multi');
    const images = post.images && post.images.length ? post.images : (post.image ? [post.image] : []);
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
    openModal(document.getElementById(`modal-${type}`));
  }

  newBtn.addEventListener('click', () => {
    resetForm(currentSection);
    openModal(document.getElementById(`modal-${currentSection}`));
  });

  TYPES.forEach((type) => {
    const form = document.getElementById(`form-${type}`);
    const submitBtn = form.querySelector('button[type=submit]');
    const submitSpan = submitBtn.querySelector('span');
    submitSpan.dataset.addLabel = submitSpan.textContent;
    const h3 = document.querySelector(`#modal-${type} .modal-head h3`);
    h3.dataset.addLabel = h3.textContent;
    const spinner = form.querySelector('.spinner');
    const errorEl = form.querySelector('.error-msg');

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errorEl.textContent = '';
      submitBtn.disabled = true;
      spinner.classList.add('on');
      try {
        const editId = form.dataset.editId;
        const fd = new FormData(form);
        const url = editId ? `/api/posts/${type}/${editId}` : `/api/posts/${type}`;
        const res = await fetch(url, { method: editId ? 'PUT' : 'POST', body: fd });
        if (res.status === 401) return showLogin('Session expired, please log in again.');
        const data = await res.json();
        if (data.ok) {
          const wasEdit = !!editId;
          resetForm(type);
          closeModal(document.getElementById(`modal-${type}`));
          toast(wasEdit ? `${TYPE_LABEL[type]} updated` : `${TYPE_LABEL[type]} published`);
          cache[type] = null;
          if (currentSection === 'dashboard') loadRecent(); else if (currentSection === type) loadList(type);
          refreshCounts();
        } else {
          errorEl.textContent = t(data.error || 'Could not save post');
        }
      } finally {
        submitBtn.disabled = false;
        spinner.classList.remove('on');
      }
    });
  });

  checkSession();
})();
