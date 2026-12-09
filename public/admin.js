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
    '/profile.html': 'My Profile',
    '/listing.html': 'Listing details'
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

  // Upload limits in MB, the same caps the server enforces
  // (server/lib/uploads.js). nginx refuses any request over 100 MB, so one
  // save carries at most perSave MB of files; the rest is room for the text.
  // Checked before sending, so nobody waits through a long upload on mobile
  // data only to have it refused.
  const UPLOAD = { image: 10, video: 60, perSave: 95 };
  const MiB = 1024 * 1024;
  const sizeMB = (bytes) => (bytes / MiB).toFixed(bytes < 10 * MiB ? 1 : 0);
  const isVideoFile = (f) => /^video\//.test(f.type) || /\.(mp4|mov|webm)$/i.test(f.name);

  // Returns a message if the files in `fd` break a limit, else ''.
  // `caps` sets a different per-file limit for named fields.
  function uploadProblem(fd, caps) {
    let total = 0;
    for (const [field, value] of fd.entries()) {
      if (!(value instanceof File) || !value.size) continue;
      total += value.size;
      const max = (caps && caps[field]) || (isVideoFile(value) ? UPLOAD.video : UPLOAD.image);
      if (value.size > max * MiB) {
        return t(`"${value.name}" is ${sizeMB(value.size)} MB; the limit is ${max} MB.`);
      }
    }
    if (total > UPLOAD.perSave * MiB) {
      return t(`These files add up to ${sizeMB(total)} MB, but one save can carry at most ${UPLOAD.perSave} MB. ` +
        'Save the video in a separate save, or use fewer or smaller photos.');
    }
    return '';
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
    $('whoami').dataset.initial = (user.username || '?').trim().charAt(0);
    $('greetName').textContent = user.username;
    const hour = new Date().getHours();
    $('greeting').textContent = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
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
    hero = null;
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
      const [name, label, kind, req, max] = f.split(':');
      return { name, label, kind, required: req === 'required', max: Number(max) || 0 };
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
        input.maxLength = f.max || (f.kind === 'textarea' ? 8000 : 160);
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
      loadRecent().then(loadAttention);
      loadAnalytics();
    } else if (key === 'hero') {
      pageTitle.textContent = 'Hero Slider';
      newBtn.style.display = '';
      newBtnLabel.textContent = 'New Slide';
      newBtn.setAttribute('aria-label', 'New Slide');
      loadHero();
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
  $('sidebarBackdrop').addEventListener('click', () => sidebar.classList.remove('open'));
  // Dashboard shortcuts: open the list, then its "New" form.
  document.querySelectorAll('[data-quick]').forEach((b) => b.addEventListener('click', () => {
    setSection(b.dataset.quick);
    newBtn.click();
  }));

  // ---------- Data loading ----------
  async function fetchType(type) {
    const res = await call('GET', `/api/admin/posts/${type}`);
    if (!res || !res.ok) return null;
    cache[type] = res.data.posts;
    return res.data.posts;
  }

  async function refreshCounts() {
    fetchHero();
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

  // Search box + status filter above each list (built once per list).
  const SEARCH_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>';
  function listTools(type) {
    const container = $(`list-${type}`);
    let tools = container.previousElementSibling;
    if (tools && tools.classList.contains('list-tools')) return tools;
    tools = document.createElement('div');
    tools.className = 'list-tools';
    const statuses = type === 'blog' ? ['active', 'hidden'] : type === 'property' ? ['active', 'hidden', 'sold', 'rented'] : type === 'car' ? ['active', 'hidden', 'rented'] : ['active', 'hidden'];
    tools.innerHTML = `
      <label class="search">${SEARCH_SVG}<input type="search" placeholder="Search by title, brand or area" aria-label="Search" /></label>
      <select aria-label="Filter">
        <option value="">All statuses</option>
        ${statuses.map((st) => `<option value="${st}">${escapeHtml(STATUS_LABEL[st])}</option>`).join('')}
        ${type !== 'blog' ? '<option value="noprice">No price yet</option>' : ''}
        <option value="nophoto">No photo</option>
      </select>
      <span class="found"></span>`;
    container.parentNode.insertBefore(tools, container);
    let timer;
    tools.querySelector('input').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => renderList(type), 150); });
    tools.querySelector('select').addEventListener('change', () => renderList(type));
    return tools;
  }
  function postHaystack(post) {
    return [post.title, post.destination].flatMap((v) => (v ? Object.values(v) : []))
      .concat([post.slug, post.brand, post.addressText, post.category, locationName(post.city)])
      .filter(Boolean).join(' ').toLowerCase();
  }
  function renderList(type) {
    const container = $(`list-${type}`);
    const posts = cache[type] || [];
    const tools = listTools(type);
    if (!posts.length) {
      tools.hidden = true;
      container.innerHTML = emptyStateHtml(type === 'blog' ? 'blog posts' : type === 'car' ? 'cars' : `${type} listings`);
      retranslate();
      return;
    }
    tools.hidden = false;
    const q = tools.querySelector('input').value.trim().toLowerCase();
    const f = tools.querySelector('select').value;
    const shown = posts.filter((p) => {
      if (q && !postHaystack(p).includes(q)) return false;
      if (f === 'noprice') return formatPrice(type, p) === null;
      if (f === 'nophoto') return !(p.images && p.images.length);
      if (f) return (p.status || 'active') === f;
      return true;
    });
    tools.querySelector('.found').textContent = `${shown.length} / ${posts.length}`;
    if (!shown.length) {
      container.innerHTML = `<div class="empty-state">${SEARCH_SVG}<p>Nothing matches this search.</p></div>`;
    } else {
      container.innerHTML = HEAD_ROW + shown.map((p) => rowHtml(type, p)).join('');
      bindRows(container, shown.map((post) => ({ type, post })));
    }
    retranslate();
  }

  async function loadList(type) {
    const container = $(`list-${type}`);
    container.innerHTML = '<div class="loading-row">Loading…</div>';
    const posts = await fetchType(type);
    if (posts === null) return;
    document.querySelectorAll(`[data-count-pill="${type}"], [data-count="${type}"]`).forEach((el) => (el.textContent = posts.length));
    renderList(type);
  }

  // ---------- Needs attention (dashboard) ----------
  // Things visitors notice: no price, no photo, a title missing in a
  // language, or a listing left hidden. Each row opens the editor.
  const WARN_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>';
  const OK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.7 2.7L16 10"/></svg>';
  function issuesOf(type, post) {
    const out = [];
    const status = post.status || 'active';
    if (status !== 'active') return out; // hidden / sold items don't need fixing
    if (!(post.images && post.images.length)) out.push({ bad: true, text: 'No photo' });
    if (type !== 'blog' && formatPrice(type, post) === null) out.push({ text: 'No price yet' });
    const title = post.title || {};
    const missing = LANGS.filter((l) => !(title[l.code] || '').trim()).map((l) => l.label);
    if (missing.length) out.push({ text: `${t('Title missing in')} ${missing.join('، ')}` });
    return out;
  }
  function loadAttention() {
    const list = $('attentionList');
    const score = $('attentionScore');
    const rows = [];
    let total = 0;
    TYPES.forEach((type) => (cache[type] || []).forEach((post) => {
      const issues = issuesOf(type, post);
      if (!issues.length) return;
      total += 1;
      rows.push({ type, post, issues });
    }));
    rows.sort((a, b) => b.issues.length - a.issues.length || b.post.createdAt - a.post.createdAt);
    score.classList.toggle('good', !total);
    score.textContent = total ? `${total} ${t(total === 1 ? 'item' : 'items')}` : t('All good');
    if (!total) {
      list.innerHTML = `<div class="att-ok">${OK_SVG}<span>Every active listing has a photo, a price and its title in all three languages.</span></div>`;
      retranslate();
      return;
    }
    const shown = rows.slice(0, 6);
    list.innerHTML = '<ul class="att-list">' + shown.map(({ post, issues }) => `
      <li class="att-item${issues.some((i) => i.bad) ? ' bad' : ''}">
        <span class="dot-ic">${WARN_SVG}</span>
        <div class="att-text"><b data-i18n-skip>${escapeHtml(pick(post.title) || post.slug || '(untitled)')}</b><span>${issues.map((i) => escapeHtml(t(i.text))).join(' · ')}</span></div>
        <button class="btn" type="button">Fix</button>
      </li>`).join('') + '</ul>' +
      (rows.length > shown.length ? `<div class="loading-row" style="padding:14px">+ ${rows.length - shown.length} ${t('more')}</div>` : '');
    list.querySelectorAll('.att-item .btn').forEach((b, i) => b.addEventListener('click', () => openEditModal(shown[i].type, shown[i].post)));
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

  // ---------- Photo compression ----------
  // Phone photos are often 3–8 MB. Before upload, gallery photos larger than
  // 2400 px or 900 KB are redrawn at most 2400 px wide as WebP (JPEG where the
  // browser can't encode WebP). Pages load several times faster and uploads
  // finish on mobile data. A photo that would come out bigger is kept as is.
  const SHRINK = { maxSide: 2400, minBytes: 900 * 1024, quality: 0.84 };
  function loadBitmap(file) {
    if (window.createImageBitmap) return createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => createImageBitmap(file));
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(img.src); resolve(img); };
      img.onerror = reject;
      img.src = URL.createObjectURL(file);
    });
  }
  async function shrinkPhoto(file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return file;
    let bmp;
    try { bmp = await loadBitmap(file); } catch (e) { return file; }
    const w = bmp.width, h = bmp.height;
    const scale = Math.min(1, SHRINK.maxSide / Math.max(w, h));
    if (scale === 1 && file.size < SHRINK.minBytes) return file;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    if (bmp.close) bmp.close();
    const toBlob = (type) => new Promise((r) => canvas.toBlob(r, type, SHRINK.quality));
    let blob = await toBlob('image/webp');
    if (!blob || blob.type !== 'image/webp') blob = await toBlob('image/jpeg');
    if (!blob || blob.size >= file.size) return file;
    const ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.' + ext, { type: blob.type, lastModified: Date.now() });
  }
  async function shrinkPhotos(fd, field, form) {
    const files = fd.getAll(field).filter((f) => f instanceof File && f.size);
    if (!files.length) return;
    const note = form && form.querySelector('.compress-note');
    if (note) { note.hidden = false; note.classList.add('busy'); note.textContent = t('Optimising photos…'); }
    const before = files.reduce((n, f) => n + f.size, 0);
    const out = [];
    for (const f of files) out.push(await shrinkPhoto(f));
    fd.delete(field);
    out.forEach((f) => fd.append(field, f));
    const after = out.reduce((n, f) => n + f.size, 0);
    if (note) {
      note.classList.remove('busy');
      note.textContent = after < before ? `${t('Photos optimised')}: ${sizeMB(before)} MB → ${sizeMB(after)} MB` : '';
      note.hidden = !(after < before);
    }
  }
  // A note under each gallery input, filled in while saving.
  document.querySelectorAll('.img-drop.multi').forEach((drop) => {
    const note = document.createElement('div');
    note.className = 'compress-note';
    note.hidden = true;
    note.setAttribute('data-i18n-skip', '');
    drop.appendChild(note);
  });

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
    form.querySelectorAll('.compress-note').forEach((n) => { n.hidden = true; n.textContent = ''; });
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
    if (currentSection === 'hero') {
      openHeroModal(null);
      return;
    }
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
        await shrinkPhotos(fd, 'images', form);
        const problem = uploadProblem(fd);
        if (problem) {
          errorEl.textContent = problem;
          return;
        }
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

  // ---------- Hero slider ----------
  const HERO_STATE = {
    live: 'Live',
    hidden: 'Hidden',
    scheduled: 'Scheduled',
    ended: 'Ended',
    listing_missing: 'Listing deleted',
    listing_unavailable: 'Listing not public'
  };
  const HERO_TEXT = ['kicker', 'title1', 'title2', 'subtitle', 'buttonText', 'priceChip'];
  const LISTING_PAGE = { property: '/properties.html', travel: '/travel.html', car: '/cars.html' };
  // Slide property -> upload field name and client-side size cap (the server checks too).
  const HERO_FILES = {
    image: { field: 'heroImage', max: UPLOAD.image, label: 'image' },
    video: { field: 'heroVideo', max: 40, label: 'video' },
    videoMobile: { field: 'heroVideoMobile', max: 20, label: 'phone video' },
    render: { field: 'heroRender', max: UPLOAD.image, label: 'render' }
  };
  const GRIP_SVG = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.5"/><circle cx="15" cy="6" r="1.5"/><circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/><circle cx="9" cy="18" r="1.5"/><circle cx="15" cy="18" r="1.5"/></svg>';
  const EYE_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z"/><circle cx="12" cy="12" r="3"/></svg>';
  const EDIT_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z"/></svg>';
  const DEL_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>';

  const heroForm = $('form-hero');
  const heroModal = $('modal-hero');
  const heroList = $('list-hero');
  const heroSettingsForm = $('heroSettingsForm');
  const heroPreview = window.TabloHero ? window.TabloHero.preview($('heroPreviewSlot')) : null;
  let hero = null; // { settings, slides, limits } from the server
  let heroEditing = null; // the slide open in the editor (null = new slide)
  let heroDevice = 'desktop';
  const heroBlobs = {}; // slide property -> object URL of a file picked but not yet uploaded

  function fmtDay(d) {
    if (!d) return '';
    return new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });
  }

  async function fetchHero() {
    const res = await call('GET', '/api/admin/hero');
    if (!res || !res.ok) return null;
    hero = res.data;
    document.querySelectorAll('[data-count="hero"], [data-count-pill="hero"]').forEach((el) => (el.textContent = hero.slides.length));
    return hero;
  }

  function slideTitle(s) {
    const own = [pick(s.title1), pick(s.title2)].filter(Boolean).join(' ');
    return own || (s.listing ? pick(s.listing.title) : '') || pick(s.kicker) || '(no title)';
  }

  // HTML: the listing title is isolated so Kurdish/Arabic text keeps its direction.
  function heroSubHtml(s) {
    const parts = [escapeHtml(s.mediaType === 'video' ? 'Video' : 'Image')];
    if (s.listing) parts.push(`Linked: <bdi>${escapeHtml(pick(s.listing.title) || s.linkType)}</bdi>`);
    if (s.startDate) parts.push(escapeHtml(`from ${fmtDay(s.startDate)}`));
    if (s.endDate) parts.push(escapeHtml(`until ${fmtDay(s.endDate)}`));
    return parts.join(' · ');
  }

  function stateTitle(s) {
    switch (s.state) {
      case 'scheduled': return `Appears on ${fmtDay(s.startDate)}`;
      case 'ended': return `Ended after ${fmtDay(s.endDate)}`;
      case 'listing_missing': return 'The linked listing was deleted. Link another listing or none.';
      case 'listing_unavailable': return `The linked listing is ${STATUS_LABEL[s.listing && s.listing.status] || 'not active'}, so this slide is not shown.`;
      case 'hidden': return 'Turned off';
      default: return 'Showing on the homepage now';
    }
  }

  function heroRowHtml(s) {
    const thumb = s.image || (s.listing && s.listing.cover) || s.render;
    return `
      <div class="t-row hero-row" data-id="${escapeHtml(s.id)}">
        <button class="drag-handle" type="button" aria-label="Move this slide: drag, or press the up and down arrow keys" title="Drag to reorder">${GRIP_SVG}</button>
        ${thumb ? `<img class="thumb-sm" src="${escapeHtml(thumb)}" alt="" loading="lazy">` : '<div class="thumb-sm"></div>'}
        <div class="hero-main">
          <div class="t-title" dir="auto">${escapeHtml(slideTitle(s))}</div>
          <div class="t-sub">${heroSubHtml(s)}</div>
        </div>
        <div class="hero-state"><span class="st ${escapeHtml(s.state)}" title="${escapeHtml(stateTitle(s))}">${escapeHtml(HERO_STATE[s.state] || s.state)}</span></div>
        <label class="switch" title="Show on the homepage">
          <input type="checkbox" ${s.visible ? 'checked' : ''} aria-label="Show on the homepage" />
          <span class="switch-ui"></span>
        </label>
        <div class="row-actions">
          <a class="row-view" href="/?heroPreview=${encodeURIComponent(s.id)}" target="_blank" rel="noopener" aria-label="Preview on the homepage" title="Preview on the homepage (only you can see it)">${EYE_SVG}</a>
          <button class="row-edit" type="button" aria-label="Edit">${EDIT_SVG}</button>
          <button class="row-del admin-only" type="button" aria-label="Delete">${DEL_SVG}</button>
        </div>
      </div>`;
  }

  function renderHeroList() {
    const total = hero.slides.length;
    const live = hero.slides.filter((s) => s.state === 'live').length;
    $('heroSummary').textContent = total
      ? `${total} slide${total === 1 ? '' : 's'}, ${live} showing now. Drag the handle to change the order. ` +
        'Hidden, scheduled and ended slides are skipped; with none showing, the homepage keeps its standard hero.'
      : 'With no slides, the homepage keeps its standard hero.';
    if (!total) {
      heroList.innerHTML = `<div class="empty-state">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4"><rect x="3" y="5" width="18" height="12" rx="2"/><path d="M10 9l4 2-4 2z"/></svg>
        <p>No slides yet. Click "New Slide" to add the first one.</p></div>`;
      retranslate();
      return;
    }
    heroList.innerHTML = `<div class="t-row t-head hero-row"><div></div><div></div><div>Slide</div><div>Status</div><div>Show</div><div></div></div>` +
      hero.slides.map(heroRowHtml).join('');
    heroList.querySelectorAll('.hero-row[data-id]').forEach((row) => {
      const slide = hero.slides.find((s) => s.id === row.dataset.id);
      const toggle = row.querySelector('.switch input');
      toggle.addEventListener('change', () => setSlideVisible(slide, toggle.checked, toggle));
      row.querySelector('.row-edit').addEventListener('click', () => openHeroModal(slide));
      row.querySelector('.row-del').addEventListener('click', () => deleteSlide(slide));
    });
    retranslate();
  }

  async function loadHero() {
    if (!hero) heroList.innerHTML = '<div class="loading-row">Loading…</div>';
    const data = await fetchHero();
    if (!data) return;
    heroSettingsForm.autoplay.checked = !!data.settings.autoplay;
    heroSettingsForm.interval.value = data.settings.interval;
    heroSettingsForm.transition.value = data.settings.transition;
    renderHeroList();
  }

  async function setSlideVisible(slide, visible, input) {
    input.disabled = true;
    const res = await call('PUT', `/api/admin/hero/slides/${slide.id}`, { json: { visible } });
    input.disabled = false;
    if (!res) return;
    if (!res.data.ok) {
      input.checked = !visible;
      toast(res.data.error || 'Could not update the slide', 'error');
      return;
    }
    hero.slides = hero.slides.map((s) => (s.id === slide.id ? res.data.slide : s));
    renderHeroList();
    const again = heroList.querySelector(`.hero-row[data-id="${slide.id}"] .switch input`);
    if (again) again.focus();
    toast(visible ? 'Slide turned on' : 'Slide turned off');
  }

  async function deleteSlide(slide) {
    const ok = await confirmDialog(`Delete the slide "${slideTitle(slide)}"? Its uploaded image, render and videos are deleted too. This cannot be undone.`);
    if (!ok) return;
    const res = await call('DELETE', `/api/admin/hero/slides/${slide.id}`);
    if (!res) return;
    if (res.data.ok) {
      toast('Slide deleted');
      loadHero();
    } else {
      toast(res.data.error || 'Could not delete', 'error');
    }
  }

  heroSettingsForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = heroSettingsForm.querySelector('.error-msg');
    err.textContent = '';
    busy(heroSettingsForm, true);
    try {
      const res = await call('PUT', '/api/admin/hero/settings', {
        json: {
          autoplay: heroSettingsForm.autoplay.checked,
          interval: heroSettingsForm.interval.value,
          transition: heroSettingsForm.transition.value
        }
      });
      if (!res) return;
      if (res.data.ok) {
        hero.settings = res.data.settings;
        toast('Slider settings saved');
      } else {
        err.textContent = t(res.data.error || 'Could not save');
      }
    } finally {
      busy(heroSettingsForm, false);
    }
  });

  // ----- Reordering: drag the handle (mouse or touch), or arrow keys on it -----
  // Only the neighbouring rows are moved in the page, never the dragged row
  // itself, so the browser keeps tracking the pointer.
  let orderTimer = 0;
  function queueOrderSave() {
    clearTimeout(orderTimer);
    orderTimer = setTimeout(saveHeroOrder, 450);
  }
  async function saveHeroOrder() {
    const ids = Array.from(heroList.querySelectorAll('.hero-row[data-id]')).map((r) => r.dataset.id);
    if (ids.join() === hero.slides.map((s) => s.id).join()) return;
    const res = await call('PUT', '/api/admin/hero/order', { json: { ids } });
    if (!res) return;
    if (res.data.ok) {
      hero.slides = ids.map((id) => hero.slides.find((s) => s.id === id));
      toast('New order saved');
    } else {
      toast(res.data.error || 'Could not save the order', 'error');
      loadHero();
    }
  }
  const isSlideRow = (el) => !!(el && el.dataset && el.dataset.id);
  function moveRow(row, dir) {
    if (dir < 0 && isSlideRow(row.previousElementSibling)) heroList.insertBefore(row.previousElementSibling, row.nextElementSibling);
    else if (dir > 0 && isSlideRow(row.nextElementSibling)) heroList.insertBefore(row.nextElementSibling, row);
    else return false;
    return true;
  }
  let drag = null;
  heroList.addEventListener('pointerdown', (e) => {
    const handle = e.target.closest('.drag-handle');
    if (!handle || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    drag = { row: handle.closest('.hero-row'), pointerId: e.pointerId };
    drag.row.classList.add('dragging');
  });
  heroList.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const y = e.clientY;
    const mid = (el) => {
      const r = el.getBoundingClientRect();
      return r.top + r.height / 2;
    };
    const next = drag.row.nextElementSibling;
    const prev = drag.row.previousElementSibling;
    if (isSlideRow(next) && y > mid(next)) moveRow(drag.row, 1);
    else if (isSlideRow(prev) && y < mid(prev)) moveRow(drag.row, -1);
    if (y < 90) window.scrollBy(0, -14);
    else if (y > window.innerHeight - 90) window.scrollBy(0, 14);
  });
  function endDrag(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    drag.row.classList.remove('dragging');
    drag = null;
    queueOrderSave();
  }
  heroList.addEventListener('pointerup', endDrag);
  heroList.addEventListener('pointercancel', endDrag);
  heroList.addEventListener('keydown', (e) => {
    const handle = e.target.closest('.drag-handle');
    if (!handle || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault();
    if (moveRow(handle.closest('.hero-row'), e.key === 'ArrowUp' ? -1 : 1)) queueOrderSave();
  });

  // ----- Editor -----
  function fileBlock(key) {
    return heroForm.querySelector(`[data-file="${key}"]`);
  }
  // What the preview shows for a media slot: a newly picked file, else the
  // saved one (unless "remove" is ticked).
  function currentFile(key) {
    if (heroBlobs[key]) return heroBlobs[key];
    const removing = fileBlock(key).querySelector('.remove-check input').checked;
    return heroEditing && heroEditing[key] && !removing ? heroEditing[key] : '';
  }
  function syncFileBlock(key) {
    const block = fileBlock(key);
    const prev = block.querySelector('.file-prev');
    const src = currentFile(key);
    if (src) {
      if (prev.getAttribute('src') !== src) prev.src = src;
      prev.hidden = false;
    } else {
      prev.removeAttribute('src');
      prev.hidden = true;
    }
    block.querySelector('.remove-check').hidden = !(heroEditing && heroEditing[key]) || !!heroBlobs[key];
  }
  function clearHeroBlobs() {
    Object.keys(heroBlobs).forEach((k) => {
      URL.revokeObjectURL(heroBlobs[k]);
      delete heroBlobs[k];
    });
  }
  function syncMediaType() {
    const video = heroForm.mediaType.value === 'video';
    heroForm.querySelector('.video-fields').hidden = !video;
    heroForm.querySelector('.when-video').hidden = !video;
  }

  Object.entries(HERO_FILES).forEach(([key, spec]) => {
    const block = fileBlock(key);
    const input = block.querySelector('input[type=file]');
    input.addEventListener('change', () => {
      const err = heroForm.querySelector('.error-msg');
      err.textContent = '';
      if (heroBlobs[key]) URL.revokeObjectURL(heroBlobs[key]);
      delete heroBlobs[key];
      const file = input.files[0];
      if (file && file.size > spec.max * 1024 * 1024) {
        input.value = '';
        err.textContent = t(`That ${spec.label} is ${(file.size / 1048576).toFixed(0)} MB; the limit is ${spec.max} MB.`);
      } else if (file) {
        heroBlobs[key] = URL.createObjectURL(file);
      }
      syncFileBlock(key);
      renderHeroPreview();
    });
    block.querySelector('.remove-check input').addEventListener('change', () => {
      syncFileBlock(key);
      renderHeroPreview();
    });
  });

  async function fillListingOptions(type, selectedId) {
    const sel = heroForm.linkId;
    if (!type) {
      sel.innerHTML = '<option value="">Choose a type first</option>';
      sel.disabled = true;
      return;
    }
    sel.disabled = true;
    sel.innerHTML = '<option value="">Loading…</option>';
    // Always fresh, so the preview shows the listing's current title and price.
    const posts = (await fetchType(type)) || cache[type] || [];
    let html = '<option value="">Choose a listing…</option>' + posts.map((p) => {
      const status = p.status && p.status !== 'active' ? ` (${STATUS_LABEL[p.status] || p.status})` : '';
      return `<option value="${escapeHtml(p.id)}">${escapeHtml((pick(p.title) || '(untitled)') + status)}</option>`;
    }).join('');
    // Keep a deleted listing selectable so the slide can be saved unchanged.
    if (selectedId && !posts.some((p) => p.id === selectedId)) html += `<option value="${escapeHtml(selectedId)}">(deleted listing)</option>`;
    sel.innerHTML = html;
    sel.disabled = false;
    if (selectedId) sel.value = selectedId;
    retranslate();
  }

  function listingForPreview() {
    const type = heroForm.linkType.value;
    const id = heroForm.linkId.value;
    const p = type && id ? (cache[type] || []).find((x) => x.id === id) : null;
    if (!p) return null;
    return {
      type,
      id,
      title: p.title,
      cover: p.cover || (p.images && p.images[0]) || '',
      price: p.price,
      currency: p.currency,
      dealType: p.dealType,
      priceUnit: p.priceUnit,
      url: LISTING_PAGE[type]
    };
  }

  function formSlide() {
    const fd = new FormData(heroForm);
    const text = (k) => {
      const o = {};
      LANGS.forEach((l) => { o[l.code] = String(fd.get(`${k}_${l.code}`) || ''); });
      return o;
    };
    const video = heroForm.mediaType.value === 'video';
    return {
      mediaType: video ? 'video' : 'image',
      image: currentFile('image'),
      video: video ? currentFile('video') : '',
      videoMobile: video ? currentFile('videoMobile') : '',
      render: currentFile('render'),
      kicker: text('kicker'),
      title1: text('title1'),
      title2: text('title2'),
      subtitle: text('subtitle'),
      buttonText: text('buttonText'),
      priceChip: text('priceChip'),
      buttonLink: String(fd.get('buttonLink') || '').trim(),
      listing: listingForPreview()
    };
  }

  function activeHeroLang() {
    const tab = heroForm.querySelector('.lang-tab.active');
    return tab ? tab.dataset.lang : 'ku';
  }

  let previewTimer = 0;
  function renderHeroPreview() {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(drawHeroPreview, 120);
  }
  function drawHeroPreview() {
    if (!heroPreview || !heroModal.classList.contains('open')) return;
    const slide = formSlide();
    const lang = activeHeroLang();
    $('heroPreviewLang').textContent = LANGS.find((l) => l.code === lang).label;
    const r = window.TabloHero.resolve(slide, lang);
    $('heroPreviewEmpty').hidden = !!(r.image || r.video || r.title1 || r.title2 || r.kicker);
    heroPreview.render(slide, { lang, mobile: heroDevice === 'mobile' });
    scaleHeroPreview();
  }
  function scaleHeroPreview() {
    const frame = $('heroPreviewFrame');
    const width = heroDevice === 'mobile' ? 390 : 1280;
    $('heroPreviewStage').style.transform = `scale(${frame.clientWidth / width})`;
  }
  if ('ResizeObserver' in window) new ResizeObserver(scaleHeroPreview).observe($('heroPreviewFrame'));

  $('heroDeviceSeg').querySelectorAll('button').forEach((btn) => btn.addEventListener('click', () => {
    heroDevice = btn.dataset.device;
    $('heroDeviceSeg').querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === btn));
    $('heroPreviewFrame').dataset.device = heroDevice;
    drawHeroPreview();
  }));

  heroForm.addEventListener('input', renderHeroPreview);
  heroForm.addEventListener('change', (e) => {
    if (e.target.name === 'mediaType') syncMediaType();
    if (e.target.name === 'linkType') {
      fillListingOptions(e.target.value).then(renderHeroPreview);
      return;
    }
    renderHeroPreview();
  });
  heroForm.querySelector('.i18n-block').addEventListener('click', (e) => {
    if (e.target.closest('.lang-tab')) renderHeroPreview();
  });

  // Stop the preview video and free picked files when the editor closes.
  new MutationObserver(() => {
    if (!heroModal.classList.contains('open')) {
      if (heroPreview) heroPreview.destroy();
      clearHeroBlobs();
    }
  }).observe(heroModal, { attributes: true, attributeFilter: ['class'] });

  async function openHeroModal(slide) {
    if (!slide && hero && hero.slides.length >= hero.limits.maxSlides) {
      toast(`You can have up to ${hero.limits.maxSlides} slides. Delete one first.`, 'error');
      return;
    }
    heroEditing = slide;
    clearHeroBlobs();
    heroForm.reset();
    heroForm.querySelector('.error-msg').textContent = '';
    const block = heroForm.querySelector('.i18n-block');
    block.querySelector('.lang-tab').click();
    if (slide) {
      HERO_TEXT.forEach((k) => {
        LANGS.forEach((l) => setField(heroForm, `${k}_${l.code}`, (slide[k] || {})[l.code]));
      });
      heroForm.querySelector(`input[name=mediaType][value="${slide.mediaType === 'video' ? 'video' : 'image'}"]`).checked = true;
      setField(heroForm, 'buttonLink', slide.buttonLink);
      setField(heroForm, 'startDate', slide.startDate);
      setField(heroForm, 'endDate', slide.endDate);
      heroForm.querySelector('input[type=checkbox][name=visible]').checked = !!slide.visible;
      heroForm.linkType.value = slide.linkType || '';
    }
    await fillListingOptions(heroForm.linkType.value, slide && slide.linkId);
    updateLangDots(block);
    syncMediaType();
    Object.keys(HERO_FILES).forEach(syncFileBlock);
    $('heroModalTitle').textContent = t(slide ? 'Edit Slide' : 'Add Slide');
    heroForm.querySelector('button[type=submit] span').textContent = t(slide ? 'Save Changes' : 'Publish Slide');
    retranslate();
    openModal(heroModal);
    drawHeroPreview();
  }

  heroForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = heroForm.querySelector('.error-msg');
    err.textContent = '';
    busy(heroForm, true);
    try {
      const fd = new FormData(heroForm);
      Object.values(HERO_FILES).forEach(({ field }) => {
        const f = fd.get(field);
        fd.delete(field);
        if (f && f.size > 0) fd.append(field, f);
      });
      const caps = Object.fromEntries(Object.values(HERO_FILES).map(({ field, max }) => [field, max]));
      const problem = uploadProblem(fd, caps);
      if (problem) {
        err.textContent = problem;
        return;
      }
      const editing = heroEditing;
      const url = editing ? `/api/admin/hero/slides/${editing.id}` : '/api/admin/hero/slides';
      const res = await call(editing ? 'PUT' : 'POST', url, { body: fd });
      if (!res) return;
      if (res.data.ok) {
        closeModal(heroModal);
        const shown = res.data.slide.state === 'live';
        toast(editing ? 'Slide updated' : shown ? 'Slide published' : 'Slide saved (not showing yet)');
        loadHero();
      } else {
        err.textContent = t(res.data.error || (res.status === 413 ? 'The upload is too large.' : 'Could not save'));
      }
    } catch {
      err.textContent = t('Could not reach the server. Check your connection and try again.');
    } finally {
      busy(heroForm, false);
    }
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
