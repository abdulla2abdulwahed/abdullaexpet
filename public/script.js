/* ===== TABLO — shared behaviour ===== */
(function () {
  // Header background on scroll
  const header = document.getElementById('header');
  if (header && !header.classList.contains('solid')) {
    const onScroll = () => header.classList.toggle('scrolled', window.scrollY > 30);
    window.addEventListener('scroll', onScroll);
    onScroll();
  }

  // Mobile menu
  const toggle = document.getElementById('menuToggle');
  const links = document.getElementById('navLinks');
  if (toggle && links) {
    toggle.addEventListener('click', () => links.classList.toggle('open'));
    links.querySelectorAll('a').forEach(a =>
      a.addEventListener('click', () => links.classList.remove('open'))
    );
  }

  const PLACEHOLDER_IMG = 'data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600"><rect width="100%" height="100%" fill="#151515"/></svg>'
  );
  const HEART_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8z"/></svg>';
  const BED_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="10" width="18" height="9" rx="1"/><path d="M3 10V7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v3"/></svg>';
  const BATH_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M5 12V6a2 2 0 0 1 2-2h2"/><path d="M3 12h18v3a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4z"/></svg>';
  const SQFT_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 3h18v18H3z"/></svg>';
  const CLOCK_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
  const BLOG_BADGE = { property: 'Property', travel: 'Travel', cars: 'Cars' };
  const WHATSAPP_NUMBER = '9647502651919';
  function waLink(message) {
    return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
  }
  function waAnchor(text, message) {
    const a = document.createElement('a');
    a.href = waLink(message);
    a.className = 'detail';
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = text;
    return a;
  }

  function el(tag, cls) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    return e;
  }
  function formatDate(ts) {
    return new Date(ts).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  }
  function metaSpan(iconSvg, text) {
    const span = el('span');
    if (iconSvg) span.innerHTML = iconSvg;
    span.appendChild(document.createTextNode(text || ''));
    return span;
  }

  // A post may carry a multi-photo `images` array or (for older records) a
  // single `image` string — this normalizes either into a display list.
  function imagesOf(post) {
    if (post.images && post.images.length) return post.images;
    if (post.image) return [post.image];
    return [PLACEHOLDER_IMG];
  }

  // Wires up the prev/next arrows and dot indicators for a multi-photo thumb.
  // No-ops (leaves the single static image) when there's only one photo.
  function addGalleryNav(thumb, img, images) {
    if (images.length < 2) return;
    let active = 0;
    const show = (i) => {
      active = (i + images.length) % images.length;
      img.src = images[active];
      dots.querySelectorAll('.dot').forEach((d, di) => d.classList.toggle('active', di === active));
    };
    const nav = el('div', 'thumb-nav');
    const prevBtn = el('button', 'thumb-arrow prev');
    prevBtn.type = 'button';
    prevBtn.setAttribute('aria-label', 'Previous photo');
    prevBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 18l-6-6 6-6"/></svg>';
    prevBtn.addEventListener('click', (e) => { e.preventDefault(); show(active - 1); });
    const nextBtn = el('button', 'thumb-arrow next');
    nextBtn.type = 'button';
    nextBtn.setAttribute('aria-label', 'Next photo');
    nextBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18l6-6-6-6"/></svg>';
    nextBtn.addEventListener('click', (e) => { e.preventDefault(); show(active + 1); });
    nav.append(prevBtn, nextBtn);
    const dots = el('div', 'thumb-dots');
    images.forEach((_, i) => {
      const dot = el('span', 'dot' + (i === 0 ? ' active' : ''));
      dot.addEventListener('click', (e) => { e.preventDefault(); show(i); });
      dots.appendChild(dot);
    });
    thumb.append(nav, dots);
  }

  function buildBlogCard(post) {
    const article = el('article', 'listing post');
    article.dataset.cat = post.category;
    const thumb = el('div', 'thumb');
    const images = imagesOf(post);
    const img = document.createElement('img');
    img.src = images[0];
    img.alt = post.title;
    thumb.appendChild(img);
    const badge = el('span', 'badge');
    badge.textContent = BLOG_BADGE[post.category] || post.category;
    thumb.appendChild(badge);
    addGalleryNav(thumb, img, images);
    article.appendChild(thumb);

    const body = el('div', 'body');
    const date = el('div', 'date');
    date.textContent = formatDate(post.createdAt) + (post.readTime ? ' · ' + post.readTime : '');
    const h3 = document.createElement('h3'); h3.textContent = post.title;
    const p = el('p', 'excerpt'); p.textContent = post.excerpt;
    const foot = el('div', 'foot');
    const a = document.createElement('a'); a.href = '#'; a.className = 'detail'; a.textContent = 'Read Article';
    foot.appendChild(a);
    body.append(date, h3, p, foot);
    article.appendChild(body);
    return article;
  }

  function buildPropertyCard(post) {
    const article = el('article', 'listing');
    article.dataset.cat = post.category;
    const thumb = el('div', 'thumb');
    const images = imagesOf(post);
    const img = document.createElement('img');
    img.src = images[0];
    img.alt = post.title;
    const badge = el('span', 'badge'); badge.textContent = post.badge || 'For Sale';
    const fav = el('button', 'fav'); fav.innerHTML = HEART_SVG;
    thumb.append(img, badge, fav);
    addGalleryNav(thumb, img, images);
    article.appendChild(thumb);

    const body = el('div', 'body');
    const loc = el('div', 'loc'); loc.textContent = post.location;
    const h3 = document.createElement('h3'); h3.textContent = post.title;
    const desc = el('p', 'desc'); desc.textContent = post.description;
    const meta = el('div', 'meta');
    meta.append(
      metaSpan(BED_SVG, post.beds),
      metaSpan(BATH_SVG, post.baths),
      metaSpan(SQFT_SVG, post.sqft)
    );
    const foot = el('div', 'foot no-price');
    foot.appendChild(waAnchor('View Details', `Hi, I'm interested in ${post.title}. Could you share more details?`));
    body.append(loc, h3, desc, meta, foot);
    article.appendChild(body);
    return article;
  }

  function buildTravelCard(post) {
    const article = el('article', 'listing');
    article.dataset.cat = post.category;
    const thumb = el('div', 'thumb');
    const images = imagesOf(post);
    const img = document.createElement('img');
    img.src = images[0];
    img.alt = post.title;
    const badge = el('span', 'badge'); badge.textContent = post.badge || '';
    const fav = el('button', 'fav'); fav.innerHTML = HEART_SVG;
    thumb.append(img, badge, fav);
    addGalleryNav(thumb, img, images);
    article.appendChild(thumb);

    const body = el('div', 'body');
    const loc = el('div', 'loc'); loc.textContent = post.location;
    const h3 = document.createElement('h3'); h3.textContent = post.title;
    const desc = el('p', 'desc'); desc.textContent = post.description;
    const meta = el('div', 'meta');
    if (post.meta1) meta.appendChild(metaSpan(null, post.meta1));
    if (post.meta2) meta.appendChild(metaSpan(null, post.meta2));
    const foot = el('div', 'foot no-price');
    foot.appendChild(waAnchor('View Package', `Hi, I'm interested in the ${post.title} package. Could you share more details?`));
    body.append(loc, h3, desc, meta, foot);
    article.appendChild(body);
    return article;
  }

  function buildCarCard(post) {
    const article = el('article', 'listing');
    article.dataset.cat = post.category;
    const thumb = el('div', 'thumb');
    const images = imagesOf(post);
    const img = document.createElement('img');
    img.src = images[0];
    img.alt = post.title;
    const badge = el('span', 'badge'); badge.textContent = post.badge || 'For Rent';
    const fav = el('button', 'fav'); fav.innerHTML = HEART_SVG;
    thumb.append(img, badge, fav);
    addGalleryNav(thumb, img, images);
    article.appendChild(thumb);

    const body = el('div', 'body');
    const loc = el('div', 'loc'); loc.textContent = post.brand;
    const h3 = document.createElement('h3'); h3.textContent = post.title;
    const desc = el('p', 'desc'); desc.textContent = post.description;
    const meta = el('div', 'meta');
    if (post.accel) meta.appendChild(metaSpan(CLOCK_SVG, post.accel));
    if (post.transmission) meta.appendChild(metaSpan(null, post.transmission));
    if (post.seats) meta.appendChild(metaSpan(null, post.seats));
    const foot = el('div', 'foot no-price');
    foot.appendChild(waAnchor('Reserve', `Hi, I'd like to reserve the ${post.title}. Is it available?`));
    body.append(loc, h3, desc, meta, foot);
    article.appendChild(body);
    return article;
  }

  // Pulls admin-added posts from the backend API and prepends them to the
  // matching grid, ahead of the page's static seed listings. Silently no-ops
  // if the API is unreachable (e.g. the page was opened directly as a file).
  async function renderApiPosts() {
    const gridConfig = [
      { sel: '#blogGrid', type: 'blog', build: buildBlogCard },
      { sel: '#propGrid', type: 'property', build: buildPropertyCard },
      { sel: '#travelGrid', type: 'travel', build: buildTravelCard },
      { sel: '#carGrid', type: 'car', build: buildCarCard }
    ];
    const cfg = gridConfig.find(c => document.querySelector(c.sel));
    if (!cfg) return;
    const grid = document.querySelector(cfg.sel);
    try {
      const res = await fetch(`/api/posts/${cfg.type}`);
      if (!res.ok) return;
      const data = await res.json();
      const ref = grid.firstElementChild;
      data.posts.forEach(post => grid.insertBefore(cfg.build(post), ref));
    } catch {
      // Backend not reachable — static content still shows.
    }
  }

  document.addEventListener('DOMContentLoaded', async () => {
    await renderApiPosts();

    // Favourite toggles
    document.querySelectorAll('.fav').forEach(btn => {
      btn.addEventListener('click', e => {
        e.preventDefault();
        const isActive = btn.classList.toggle('active');
        // Keep svg icon color synced (CSS-driven where possible)
        btn.style.color = isActive ? '#d8b86a' : '';
        btn.setAttribute('aria-pressed', String(isActive));
      });
      // initialize
      btn.setAttribute('aria-pressed', 'false');
    });

    // Filter chips — show/hide listings by data-cat
    document.querySelectorAll('[data-filter-group]').forEach(group => {
      const chips = group.querySelectorAll('.chip');
      const targetSel = group.getAttribute('data-target');
      const items = document.querySelectorAll(targetSel + ' [data-cat]');
      chips.forEach(chip => chip.addEventListener('click', () => {
        chips.forEach(c => c.classList.remove('active'));
        chip.classList.add('active');
        const f = chip.dataset.filter;
        items.forEach(it => {
          const show = f === 'all' || it.dataset.cat.split(' ').includes(f);
          it.style.display = show ? '' : 'none';
        });
      }));
    });

    // Contact form — builds a prefilled message and hands it off to WhatsApp
    const cf = document.getElementById('contactForm');
    if (cf) cf.addEventListener('submit', e => {
      e.preventDefault();
      const fields = cf.querySelectorAll('input, textarea, select');
      let valid = true;
      fields.forEach(f => {
        f.value = f.value.trim();
        if (f.hasAttribute('required') && !f.value) valid = false;
        if (f.type === 'email' && f.value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.value)) valid = false;
      });
      if (!valid) { cf.reportValidity(); return; }

      const get = name => (cf.elements[name] ? cf.elements[name].value.trim() : '');
      const lines = [
        `New enquiry from ${get('firstName')} ${get('lastName')}`.trim(),
        `Email: ${get('email')}`,
        get('phone') ? `Phone: ${get('phone')}` : null,
        `Interested in: ${get('interest')}`,
        '',
        get('message')
      ].filter(line => line !== null);
      window.open(waLink(lines.join('\n')), '_blank', 'noopener,noreferrer');

      const ok = document.getElementById('formMsg');
      if (ok) ok.style.display = 'block';
      cf.reset();
    });

    // Home search tabs — swap fields per category (index.html only)
    const searchBar = document.getElementById('searchBar');
    if (searchBar) {
      const config = {
        properties: {
          f1: { label: 'Location', placeholder: 'Enter location' },
          f2: { label: 'Type', options: ['All Types', 'Apartment', 'Villa', 'Townhouse', 'Penthouse', 'Office'] }
        },
        travel: {
          f1: { label: 'Destination', placeholder: 'Where to?' },
          f2: { label: 'Trip Type', options: ['All Trips', 'Hotels', 'Flights', 'Packages', 'Cruises', 'Experiences'] }
        },
        cars: {
          f1: { label: 'Location', placeholder: 'Pick-up location' },
          f2: { label: 'Brand', options: ['All Brands', 'Haval', 'Jeep', 'Nissan', 'Toyota'] }
        }
      };
      const tabs = document.querySelectorAll('.search-tabs button');
      const f1Label = document.getElementById('f1Label');
      const f1Input = document.getElementById('f1Input');
      const f2Label = document.getElementById('f2Label');
      const f2Select = document.getElementById('f2Select');
      const fill = (select, options) => {
        select.innerHTML = '';
        options.forEach(text => {
          const opt = document.createElement('option');
          opt.textContent = text;
          select.appendChild(opt);
        });
      };
      function applyTab(key) {
        const c = config[key];
        f1Label.textContent = c.f1.label; f1Input.placeholder = c.f1.placeholder;
        f2Label.textContent = c.f2.label; fill(f2Select, c.f2.options);
        if (window.tabloTranslate) window.tabloTranslate();
      }
      tabs.forEach(btn => btn.addEventListener('click', () => {
        tabs.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        applyTab(btn.dataset.tab);
      }));
      applyTab('properties');
      const pageMap = { properties: 'properties.html', travel: 'travel.html', cars: 'cars.html' };
      searchBar.addEventListener('submit', e => {
        e.preventDefault();
        const active = document.querySelector('.search-tabs button.active').dataset.tab;
        window.location.href = pageMap[active];
      });
    }
  });
})();
