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
  const MOON_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
  const SEAT_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="7" r="3"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/></svg>';
  const GEAR_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="6" cy="6" r="2"/><circle cx="18" cy="6" r="2"/><circle cx="12" cy="6" r="2"/><path d="M6 8v8M12 8v4M18 8v4H6"/></svg>';
  const BLOG_BADGE = { property: 'Property', travel: 'Travel', cars: 'Cars' };
  const BADGE_LABEL = { new: 'New', exclusive: 'Exclusive', price_reduced: 'Price reduced', hot_deal: 'Hot deal', limited_offer: 'Limited offer' };
  const INCLUDE_LABEL = { flight: 'Flight', hotel: 'Hotel', visa: 'Visa', transfer: 'Transfer', tours: 'Tours', meals: 'Meals', insurance: 'Insurance' };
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
  function currentLang() {
    const saved = localStorage.getItem('tablo_lang');
    return saved === 'ku' || saved === 'ar' ? saved : 'en';
  }
  // Listing text is stored in 3 languages; show the visitor's language,
  // falling back to whichever one the admin filled in.
  function pick(obj) {
    if (!obj || typeof obj !== 'object') return obj || '';
    const lang = currentLang();
    return obj[lang] || obj.ku || obj.en || obj.ar || '';
  }
  function formatDate(ts) {
    return new Date(ts).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
  }
  // Number and label go in separate text nodes so lang.js can translate the label.
  function metaSpan(iconSvg, value, label) {
    const span = el('span');
    if (iconSvg) span.innerHTML = iconSvg;
    if (value !== null && value !== undefined && value !== '') span.appendChild(document.createTextNode(String(value)));
    if (label) {
      const l = el('span', 'meta-label');
      l.textContent = label;
      span.appendChild(document.createTextNode(' '));
      span.appendChild(l);
    }
    return span;
  }
  function priceEl(post, unit) {
    const box = el('div', 'price');
    if (post.price === null || post.price === undefined) {
      const s = el('small');
      s.textContent = 'Price on request';
      box.appendChild(s);
      return box;
    }
    const n = Number(post.price).toLocaleString('en-US', { maximumFractionDigits: 2 });
    box.appendChild(document.createTextNode(post.currency === 'IQD' ? `${n} IQD` : `$${n}`));
    if (unit) {
      const s = el('small');
      s.textContent = unit;
      box.appendChild(document.createTextNode(' '));
      box.appendChild(s);
    }
    return box;
  }
  function locationText(post) {
    return [pick(post.areaName), pick(post.cityName)].filter(Boolean).join(', ') || post.addressText || '';
  }

  // The cover photo first, then the rest of the gallery.
  function imagesOf(post) {
    const list = post.images && post.images.length ? post.images.slice() : post.image ? [post.image] : [];
    if (post.cover && list.includes(post.cover)) {
      list.splice(list.indexOf(post.cover), 1);
      list.unshift(post.cover);
    }
    return list.length ? list : [PLACEHOLDER_IMG];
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

  function thumbFor(post, badgeText) {
    const thumb = el('div', 'thumb');
    const images = imagesOf(post);
    const img = document.createElement('img');
    img.src = images[0];
    img.alt = pick(post.title);
    img.loading = 'lazy';
    img.decoding = 'async';
    thumb.appendChild(img);
    if (badgeText) {
      const badge = el('span', 'badge');
      badge.textContent = badgeText;
      thumb.appendChild(badge);
    }
    addGalleryNav(thumb, img, images);
    return thumb;
  }

  function buildBlogCard(post) {
    const article = el('article', 'listing post');
    article.dataset.cat = post.category;
    article.appendChild(thumbFor(post, BLOG_BADGE[post.category] || post.category));

    const body = el('div', 'body');
    const date = el('div', 'date');
    date.appendChild(document.createTextNode(formatDate(post.createdAt)));
    if (post.readTime) {
      date.appendChild(document.createTextNode(` · ${post.readTime} `));
      const l = el('span');
      l.textContent = 'min read';
      date.appendChild(l);
    }
    const h3 = document.createElement('h3'); h3.textContent = pick(post.title);
    const p = el('p', 'excerpt'); p.textContent = pick(post.excerpt);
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
    const thumb = thumbFor(post, BADGE_LABEL[post.badge] || (post.dealType === 'rent' ? 'For Rent' : 'For Sale'));
    const fav = el('button', 'fav'); fav.type = 'button'; fav.setAttribute('aria-label', 'Favourites'); fav.innerHTML = HEART_SVG;
    thumb.appendChild(fav);
    article.appendChild(thumb);

    const body = el('div', 'body');
    const loc = el('div', 'loc'); loc.textContent = locationText(post);
    const h3 = document.createElement('h3'); h3.textContent = pick(post.title);
    const desc = el('p', 'desc'); desc.textContent = pick(post.description);
    const meta = el('div', 'meta');
    if (post.beds !== null && post.beds !== undefined) meta.appendChild(metaSpan(BED_SVG, post.beds, 'Beds'));
    if (post.baths !== null && post.baths !== undefined) meta.appendChild(metaSpan(BATH_SVG, post.baths, 'Baths'));
    if (post.size) meta.appendChild(metaSpan(SQFT_SVG, `${Number(post.size).toLocaleString('en-US')} m²`));
    const foot = el('div', 'foot');
    foot.appendChild(priceEl(post, post.dealType === 'rent' ? '/ month' : ''));
    foot.appendChild(waAnchor('View Details', `Hi, I'm interested in "${pick(post.title)}". Could you share more details?`));
    body.append(loc, h3, desc, meta, foot);
    article.appendChild(body);
    return article;
  }

  function buildTravelCard(post) {
    const article = el('article', 'listing');
    article.dataset.cat = post.category;
    const thumb = thumbFor(post, BADGE_LABEL[post.badge] || '');
    const fav = el('button', 'fav'); fav.type = 'button'; fav.setAttribute('aria-label', 'Favourites'); fav.innerHTML = HEART_SVG;
    thumb.appendChild(fav);
    article.appendChild(thumb);

    const body = el('div', 'body');
    const loc = el('div', 'loc'); loc.textContent = pick(post.destination);
    const h3 = document.createElement('h3'); h3.textContent = pick(post.title);
    const desc = el('p', 'desc'); desc.textContent = pick(post.description);
    const meta = el('div', 'meta');
    if (post.nights) meta.appendChild(metaSpan(MOON_SVG, post.nights, 'Nights'));
    if (post.hotelStars) {
      const stars = metaSpan(null, '★'.repeat(post.hotelStars));
      stars.className = 'meta-stars';
      stars.setAttribute('aria-label', `${post.hotelStars}-star hotel`);
      meta.appendChild(stars);
    }
    (post.includes || []).filter((k) => k !== 'hotel').slice(0, 3).forEach((k) => meta.appendChild(metaSpan(null, null, INCLUDE_LABEL[k] || k)));
    const foot = el('div', 'foot');
    foot.appendChild(priceEl(post, post.priceUnit === 'person' ? '/ person' : ''));
    foot.appendChild(waAnchor('View Package', `Hi, I'm interested in the "${pick(post.title)}" package. Could you share more details?`));
    body.append(loc, h3, desc, meta, foot);
    article.appendChild(body);
    return article;
  }

  function buildCarCard(post) {
    const article = el('article', 'listing');
    article.dataset.cat = post.category;
    const thumb = thumbFor(post, BADGE_LABEL[post.badge] || 'For Rent');
    const fav = el('button', 'fav'); fav.type = 'button'; fav.setAttribute('aria-label', 'Favourites'); fav.innerHTML = HEART_SVG;
    thumb.appendChild(fav);
    article.appendChild(thumb);

    const body = el('div', 'body');
    const loc = el('div', 'loc'); loc.textContent = [post.brand, post.modelYear].filter(Boolean).join(' · ');
    const h3 = document.createElement('h3'); h3.textContent = pick(post.title);
    const desc = el('p', 'desc'); desc.textContent = pick(post.description);
    const meta = el('div', 'meta');
    if (post.seats) meta.appendChild(metaSpan(SEAT_SVG, post.seats, 'Seats'));
    if (post.transmission) meta.appendChild(metaSpan(GEAR_SVG, null, post.transmission === 'manual' ? 'Manual' : 'Automatic'));
    if (post.accel) meta.appendChild(metaSpan(CLOCK_SVG, post.accel));
    const foot = el('div', 'foot');
    foot.appendChild(priceEl(post, '/ day'));
    foot.appendChild(waAnchor('Reserve', `Hi, I'd like to reserve the "${pick(post.title)}". Is it available?`));
    body.append(loc, h3, desc, meta, foot);
    article.appendChild(body);
    return article;
  }

  // Pulls admin-added posts from the backend API into the page's grid.
  // Re-renders when the visitor switches language. Silently no-ops if the API
  // is unreachable (e.g. the page was opened directly as a file).
  let apiPosts = null;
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
      if (!apiPosts) {
        const res = await fetch(`/api/posts/${cfg.type}`);
        if (!res.ok) return;
        apiPosts = (await res.json()).posts;
      }
      grid.querySelectorAll('[data-api-post]').forEach((n) => n.remove());
      const ref = grid.firstElementChild;
      apiPosts.forEach(post => {
        const card = cfg.build(post);
        card.dataset.apiPost = '1';
        grid.insertBefore(card, ref);
      });
      if (window.tabloTranslate) window.tabloTranslate();
    } catch {
      // Backend not reachable — static content still shows.
    }
  }
  document.addEventListener('tablo:lang', () => {
    if (apiPosts) renderApiPosts().then(bindFavourites);
  });

  function bindFavourites() {
    document.querySelectorAll('.fav:not([data-bound])').forEach(btn => {
      btn.dataset.bound = '1';
      btn.setAttribute('aria-pressed', 'false');
      btn.addEventListener('click', e => {
        e.preventDefault();
        const isActive = btn.classList.toggle('active');
        btn.setAttribute('aria-pressed', String(isActive));
      });
    });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    await renderApiPosts();

    bindFavourites();

    // Filter chips — show/hide listings by data-cat
    document.querySelectorAll('[data-filter-group]').forEach(group => {
      const chips = group.querySelectorAll('.chip');
      const targetSel = group.getAttribute('data-target');
      chips.forEach(chip => chip.addEventListener('click', () => {
        chips.forEach(c => c.classList.remove('active'));
        chip.classList.add('active');
        const f = chip.dataset.filter;
        // Looked up on every click: cards are re-rendered on language change.
        document.querySelectorAll(targetSel + ' [data-cat]').forEach(it => {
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
