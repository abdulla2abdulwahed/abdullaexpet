/* ===== TABLO — shared public-site behaviour =====
   Listing cards, filters, home sections, favourites, search and small UI.
   Everything is built with DOM methods and textContent (never innerHTML for
   data from the API). English text is translated by lang.js; text stored per
   language (titles, descriptions) is picked here and marked data-i18n-skip.
   listing.js (the detail page) reuses these helpers through window.Tablo. */
(function () {
  'use strict';

  const WHATSAPP_NUMBER = '9647502651919';
  const PHONE = '+9647502651919';
  const TYPES = { property: 'properties.html', car: 'cars.html', travel: 'travel.html', blog: 'blog.html' };

  // ---------- Small helpers ----------
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  }
  function svg(markup) {
    const t = document.createElement('template');
    t.innerHTML = markup.trim(); // only our own constant icon markup
    return t.content.firstChild;
  }
  function lang() {
    try {
      const s = localStorage.getItem('tablo_lang');
      return s === 'ku' || s === 'ar' ? s : 'en';
    } catch (e) {
      return 'en';
    }
  }
  // Translate an English UI string now (for text set in attributes or
  // messages that lang.js doesn't see). %1, %2 are filled from args.
  function T(s, ...args) {
    const dict = window.TABLO_I18N && window.TABLO_I18N[lang()];
    let out = (lang() !== 'en' && dict && dict[s]) || s;
    args.forEach((a, i) => { out = out.split(`%${i + 1}`).join(String(a)); });
    return out;
  }
  // Text stored in 3 languages: the visitor's, else whichever was filled in.
  function pick(obj) {
    if (!obj || typeof obj !== 'object') return obj || '';
    return obj[lang()] || obj.ku || obj.en || obj.ar || '';
  }
  const retranslate = () => { if (window.tabloTranslate) window.tabloTranslate(); };
  function waLink(message) {
    return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
  }
  function detailUrl(type, post) {
    return `listing.html?type=${type}&id=${encodeURIComponent(post.slug || post.id)}`;
  }
  function fmtNumber(n) {
    return Number(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
  }
  function fmtMoney(value, currency) {
    const n = fmtNumber(value);
    return currency === 'IQD' ? `${n} IQD` : `$${n}`;
  }

  const ICON = {
    heart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8z"/></svg>',
    bed: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3 18V7M21 18v-5a3 3 0 0 0-3-3H10v8M3 14h18"/><circle cx="6.5" cy="11" r="1.5"/></svg>',
    bath: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M5 12V6a2 2 0 0 1 2-2h2"/><path d="M3 12h18v3a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4z"/></svg>',
    area: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3 3h18v18H3z"/><path d="M3 9h6V3"/></svg>',
    pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 21s7-5.5 7-11a7 7 0 1 0-14 0c0 5.5 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/></svg>',
    moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>',
    seat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="12" cy="7" r="3"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/></svg>',
    gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="6" cy="6" r="2"/><circle cx="18" cy="6" r="2"/><circle cx="12" cy="6" r="2"/><path d="M6 8v8M12 8v4M18 8v4H6"/></svg>',
    fuel: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M3 21h12M4 10h10M14 8l3 3v6a2 2 0 0 0 4 0V9l-3-3"/></svg>',
    cal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
    wa: '<svg viewBox="0 0 32 32" fill="currentColor"><path d="M16 3C9.4 3 4 8.4 4 15c0 2.4.7 4.6 1.9 6.5L4 29l7.7-1.9A12 12 0 0 0 16 27c6.6 0 12-5.4 12-12S22.6 3 16 3zm5.4 14.5c-.3-.1-1.7-.9-2-1-.3-.1-.5-.1-.7.1-.2.3-.8 1-.9 1.2-.2.2-.3.2-.6.1-.3-.1-1.2-.5-2.4-1.5-.9-.8-1.5-1.7-1.6-2-.2-.3 0-.5.1-.6l.4-.5c.1-.2.2-.3.3-.5.1-.2 0-.4 0-.5l-.9-2.2c-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.5s1.1 2.8 1.2 3c.1.2 2.1 3.2 5 4.4.7.3 1.3.5 1.7.6.7.2 1.3.2 1.9.1.6-.1 1.7-.7 2-1.4.2-.7.2-1.3.2-1.4-.1-.1-.3-.2-.6-.3z"/></svg>',
    left: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 18l-6-6 6-6"/></svg>',
    right: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18l6-6-6-6"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>'
  };

  // English labels for option keys (lang.js translates them).
  const LABEL = {
    badge: { new: 'New', exclusive: 'Exclusive', price_reduced: 'Price reduced', hot_deal: 'Hot deal', limited_offer: 'Limited offer' },
    status: { sold: 'Sold', rented: 'Rented' },
    property: { villa: 'Villa', apartment: 'Apartment', penthouse: 'Penthouse', townhouse: 'Townhouse', land: 'Land', commercial: 'Commercial' },
    car: { economy: 'Economy', sedan: 'Sedan', suv: 'SUV', luxury: 'Luxury' },
    travel: { beach: 'Beach', city: 'City', adventure: 'Adventure', religious: 'Religious', honeymoon: 'Honeymoon', family: 'Family' },
    blog: { property: 'Property', travel: 'Travel', cars: 'Cars' },
    includes: { flight: 'Flight', hotel: 'Hotel', visa: 'Visa', transfer: 'Transfer', tours: 'Tours', meals: 'Meals', insurance: 'Insurance' }
  };
  const PLACEHOLDER_IMG = 'data:image/svg+xml,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600"><rect width="100%" height="100%" fill="#F6F2F6"/><path d="M405 330l45-50 45 50 30-30 55 55H340z" fill="#DED5DF"/><circle cx="520" cy="250" r="18" fill="#DED5DF"/></svg>'
  );

  // ---------- API (one request per type per page view) ----------
  const cache = {};
  function fetchList(type) {
    if (!cache[type]) {
      cache[type] = fetch(`/api/posts/${type}`)
        .then((r) => (r.ok ? r.json() : { posts: [] }))
        .then((d) => (Array.isArray(d.posts) ? d.posts : []))
        .catch(() => []);
    }
    return cache[type];
  }
  function fetchOne(type, key) {
    return fetch(`/api/posts/${encodeURIComponent(type)}/${encodeURIComponent(key)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => (d && d.post) || null)
      .catch(() => null);
  }

  function imagesOf(post) {
    const list = post.images && post.images.length ? post.images.slice() : post.image ? [post.image] : [];
    if (post.cover && list.includes(post.cover)) {
      list.splice(list.indexOf(post.cover), 1);
      list.unshift(post.cover);
    }
    return list;
  }
  function locationText(post) {
    return [pick(post.areaName), pick(post.cityName)].filter(Boolean).join('، ') || post.addressText || '';
  }

  // ---------- Favourites (saved in this browser) ----------
  const FAV_KEY = 'tablo_favs';
  function readFavs() {
    try {
      const v = JSON.parse(localStorage.getItem(FAV_KEY) || '[]');
      return Array.isArray(v) ? v.filter((k) => typeof k === 'string') : [];
    } catch (e) {
      return [];
    }
  }
  function writeFavs(list) {
    try { localStorage.setItem(FAV_KEY, JSON.stringify(list.slice(0, 200))); } catch (e) { /* ignore */ }
    updateFavCount();
  }
  const isFav = (key) => readFavs().includes(key);
  function toggleFav(key) {
    const list = readFavs();
    const i = list.indexOf(key);
    if (i === -1) list.unshift(key); else list.splice(i, 1);
    writeFavs(list);
    toast(i === -1 ? T('Saved to favourites') : T('Removed from favourites'));
    return i === -1;
  }
  function updateFavCount() {
    const c = $('#favCount');
    if (c) c.textContent = readFavs().length || '';
    $$('.fav[data-fav]').forEach((b) => {
      const on = isFav(b.dataset.fav);
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    });
  }
  function favButton(type, post) {
    const key = `${type}:${post.id}`;
    const b = el('button', 'fav');
    b.type = 'button';
    b.dataset.fav = key;
    b.setAttribute('aria-label', 'Save to favourites');
    b.appendChild(svg(ICON.heart));
    b.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      toggleFav(key);
      b.classList.remove('pop');
      void b.offsetWidth;
      b.classList.add('pop');
    });
    return b;
  }

  // ---------- Toast ----------
  let toastTimer;
  function toast(text) {
    let t = $('.toast');
    if (!t) {
      t = el('div', 'toast');
      t.setAttribute('role', 'status');
      t.setAttribute('data-i18n-skip', '');
      document.body.appendChild(t);
    }
    t.textContent = text;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
  }

  // ---------- Card building ----------
  function metaSpan(icon, value, label) {
    const span = el('span');
    if (icon) span.appendChild(svg(icon));
    if (value !== null && value !== undefined && value !== '') span.appendChild(document.createTextNode(String(value)));
    if (label) {
      if (value !== null && value !== undefined && value !== '') span.appendChild(document.createTextNode(' '));
      span.appendChild(el('span', 'meta-label', label));
    }
    return span;
  }
  function priceEl(post, unit) {
    const box = el('div', 'price');
    if (post.price === null || post.price === undefined) {
      box.appendChild(el('small', null, 'Price on request'));
      return box;
    }
    box.appendChild(document.createTextNode(fmtMoney(post.price, post.currency)));
    if (unit) {
      box.appendChild(document.createTextNode(' '));
      box.appendChild(el('small', null, unit));
    }
    return box;
  }
  function addGalleryNav(thumb, img, images) {
    if (images.length < 2) return;
    let active = 0;
    const dots = el('div', 'thumb-dots');
    const show = (i) => {
      active = (i + images.length) % images.length;
      img.src = images[active];
      $$('.dot', dots).forEach((d, di) => d.classList.toggle('active', di === active));
    };
    const nav = el('div', 'thumb-nav');
    [['prev', 'Previous photo', ICON.left, -1], ['next', 'Next photo', ICON.right, 1]].forEach(([cls, label, icon, dir]) => {
      const b = el('button', `thumb-arrow ${cls}`);
      b.type = 'button';
      b.setAttribute('aria-label', label);
      b.appendChild(svg(icon));
      b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); show(active + dir); });
      nav.appendChild(b);
    });
    images.slice(0, 8).forEach((_, i) => {
      const d = el('span', 'dot' + (i === 0 ? ' active' : ''));
      dots.appendChild(d);
    });
    thumb.append(nav, dots);
  }
  function thumbFor(type, post, badgeText, gold) {
    const thumb = el('div', 'thumb');
    const images = imagesOf(post);
    const img = document.createElement('img');
    img.src = images[0] || PLACEHOLDER_IMG;
    img.alt = pick(post.title);
    img.loading = 'lazy';
    img.decoding = 'async';
    thumb.appendChild(img);
    if (badgeText) thumb.appendChild(el('span', 'badge' + (gold ? ' gold' : ''), badgeText));
    if (LABEL.status[post.status]) thumb.appendChild(el('span', 'status-badge', LABEL.status[post.status]));
    if (type !== 'blog') thumb.appendChild(favButton(type, post));
    addGalleryNav(thumb, img, images);
    return thumb;
  }
  function titleLink(type, post) {
    const h3 = el('h3');
    const a = el('a', null, pick(post.title));
    a.href = detailUrl(type, post);
    a.setAttribute('data-i18n-skip', '');
    h3.appendChild(a);
    return h3;
  }
  function waButton(text, message) {
    const a = el('a', 'detail');
    a.href = waLink(message);
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.appendChild(svg(ICON.wa));
    a.appendChild(el('span', null, text));
    return a;
  }
  function locLine(text) {
    const d = el('div', 'loc');
    d.appendChild(svg(ICON.pin));
    d.appendChild(el('span', null, text));
    return d;
  }
  function descEl(post) {
    const p = el('p', 'desc', pick(post.description));
    p.setAttribute('data-i18n-skip', '');
    return p;
  }

  function buildPropertyCard(post) {
    const article = el('article', 'listing' + (post.status !== 'active' ? ' is-out' : ''));
    article.dataset.cat = post.category || '';
    const badge = LABEL.badge[post.badge] || (post.dealType === 'rent' ? 'For Rent' : 'For Sale');
    article.appendChild(thumbFor('property', post, badge, !!LABEL.badge[post.badge]));
    const body = el('div', 'body');
    const where = locationText(post);
    const loc = locLine(where || LABEL.property[post.category] || '');
    if (where) loc.lastChild.setAttribute('data-i18n-skip', '');
    const meta = el('div', 'meta');
    if (post.category && where) meta.appendChild(metaSpan(null, null, LABEL.property[post.category] || post.category));
    if (post.beds) meta.appendChild(metaSpan(ICON.bed, post.beds, 'Beds'));
    if (post.baths) meta.appendChild(metaSpan(ICON.bath, post.baths, 'Baths'));
    if (post.size) meta.appendChild(metaSpan(ICON.area, `${fmtNumber(post.size)} m²`));
    const foot = el('div', 'foot');
    foot.appendChild(priceEl(post, post.dealType === 'rent' ? '/ month' : ''));
    foot.appendChild(waButton('WhatsApp', T('Hi Tablo, I am interested in "%1". Could you share more details?', pick(post.title)) + `\n${location.origin}/${detailUrl('property', post)}`));
    body.append(loc, titleLink('property', post), descEl(post), meta, foot);
    article.appendChild(body);
    return article;
  }

  function buildTravelCard(post) {
    const article = el('article', 'listing' + (post.status !== 'active' ? ' is-out' : ''));
    article.dataset.cat = post.category || '';
    article.appendChild(thumbFor('travel', post, LABEL.badge[post.badge] || LABEL.travel[post.category] || '', !!LABEL.badge[post.badge]));
    const body = el('div', 'body');
    const loc = locLine(pick(post.destination) || LABEL.travel[post.category] || '');
    if (pick(post.destination)) loc.lastChild.setAttribute('data-i18n-skip', '');
    const meta = el('div', 'meta');
    if (post.nights) meta.appendChild(metaSpan(ICON.moon, post.nights, 'Nights'));
    if (post.hotelStars) {
      const stars = metaSpan(null, '★'.repeat(post.hotelStars));
      stars.className = 'meta-stars';
      stars.setAttribute('aria-label', `${post.hotelStars}-star hotel`);
      meta.appendChild(stars);
    }
    (post.includes || []).filter((k) => k !== 'hotel').slice(0, 3).forEach((k) => meta.appendChild(metaSpan(null, null, LABEL.includes[k] || k)));
    const foot = el('div', 'foot');
    foot.appendChild(priceEl(post, post.priceUnit === 'person' ? '/ person' : ''));
    foot.appendChild(waButton('WhatsApp', T('Hi Tablo, I am interested in the "%1" package. Could you share more details?', pick(post.title)) + `\n${location.origin}/${detailUrl('travel', post)}`));
    body.append(loc, titleLink('travel', post), descEl(post), meta, foot);
    article.appendChild(body);
    return article;
  }

  function buildCarCard(post) {
    const article = el('article', 'listing' + (post.status !== 'active' ? ' is-out' : ''));
    article.dataset.cat = post.category || '';
    article.appendChild(thumbFor('car', post, LABEL.badge[post.badge] || 'For Rent', !!LABEL.badge[post.badge]));
    const body = el('div', 'body');
    const top = el('div', 'loc');
    top.appendChild(el('span', null, [post.brand, post.modelYear].filter(Boolean).join(' · ')));
    top.firstChild.setAttribute('data-i18n-skip', '');
    const meta = el('div', 'meta');
    if (post.category) meta.appendChild(metaSpan(null, null, LABEL.car[post.category] || post.category));
    if (post.seats) meta.appendChild(metaSpan(ICON.seat, post.seats, 'Seats'));
    if (post.transmission) meta.appendChild(metaSpan(ICON.gear, null, post.transmission === 'manual' ? 'Manual' : 'Automatic'));
    if (post.driverOption && post.driverOption !== 'none') meta.appendChild(metaSpan(null, null, 'Driver available'));
    const foot = el('div', 'foot');
    foot.appendChild(priceEl(post, '/ day'));
    foot.appendChild(waButton('Reserve', T('Hi Tablo, I would like to rent the "%1". Is it available?', pick(post.title)) + `\n${location.origin}/${detailUrl('car', post)}`));
    body.append(top, titleLink('car', post), descEl(post), meta, foot);
    article.appendChild(body);
    return article;
  }

  function buildBlogCard(post) {
    const article = el('article', 'listing post');
    article.dataset.cat = post.category || '';
    article.appendChild(thumbFor('blog', post, LABEL.blog[post.category] || ''));
    const body = el('div', 'body');
    const date = el('div', 'date');
    const d = new Date(post.createdAt);
    date.appendChild(document.createTextNode(d.toLocaleDateString(lang() === 'en' ? 'en-US' : lang() === 'ar' ? 'ar-IQ' : 'ckb-IQ', { year: 'numeric', month: 'long', day: 'numeric' })));
    if (post.readTime) {
      date.appendChild(document.createTextNode(` · ${post.readTime} `));
      date.appendChild(el('span', null, 'min read'));
    }
    const ex = el('p', 'excerpt', pick(post.excerpt));
    ex.setAttribute('data-i18n-skip', '');
    const foot = el('div', 'foot');
    const a = el('a', 'detail', 'Read Article');
    a.href = detailUrl('blog', post);
    foot.appendChild(a);
    body.append(date, titleLink('blog', post), ex, foot);
    article.appendChild(body);
    return article;
  }

  const BUILD = { property: buildPropertyCard, travel: buildTravelCard, car: buildCarCard, blog: buildBlogCard };

  function skeletons(grid, n) {
    grid.replaceChildren();
    for (let i = 0; i < n; i++) {
      const s = el('div', 'skeleton');
      s.setAttribute('aria-hidden', 'true');
      s.append(el('div', 's-img'), el('div', 's-line'), el('div', 's-line short'));
      grid.appendChild(s);
    }
  }
  function emptyState(title, text, withClear) {
    const box = el('div', 'empty-state');
    box.appendChild(svg(ICON.search));
    box.append(el('h3', null, title), el('p', null, text));
    if (withClear) {
      const b = el('button', 'btn btn-sm', 'Clear filters');
      b.type = 'button';
      b.addEventListener('click', withClear);
      box.appendChild(b);
    }
    const a = el('a', 'btn btn-sm btn-wa');
    a.href = waLink(T('Hello Tablo, I could not find what I need on the website. Can you help?'));
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.style.marginInlineStart = '8px';
    a.append(svg(ICON.wa), el('span', null, 'Ask us on WhatsApp'));
    box.appendChild(a);
    return box;
  }

  // Featured first, then newest.
  const byFeatured = (a, b) => (b.featured === true) - (a.featured === true) || b.createdAt - a.createdAt;
  function priceSort(dir) {
    return (a, b) => {
      const pa = a.price, pb = b.price;
      if (pa === null || pa === undefined) return pb === null || pb === undefined ? 0 : 1;
      if (pb === null || pb === undefined) return -1;
      return dir * (pa - pb);
    };
  }
  function haystack(post) {
    return [post.title, post.description, post.destination, post.areaName, post.cityName]
      .flatMap((v) => (v && typeof v === 'object' ? Object.values(v) : [v]))
      .concat([post.brand, post.addressText, post.modelYear, post.category])
      .filter(Boolean).join(' ').toLowerCase();
  }

  // ---------- Listing pages (properties / cars / travel) ----------
  function initListingPage() {
    const form = $('#filters');
    if (!form) return;
    const type = form.dataset.type;
    const grid = $('#propGrid, #carGrid, #travelGrid');
    const q = $('#fQ'), cat = $('#fCat'), deal = $('#fDeal'), brand = $('#fBrand'), sort = $('#fSort'), nights = $('#fNights');
    const fields = { q, cat, deal, brand, sort, nights };
    const params = new URLSearchParams(location.search);
    let posts = [];

    form.addEventListener('submit', (e) => e.preventDefault());
    skeletons(grid, 6);

    function readUrl() {
      Object.entries(fields).forEach(([k, f]) => {
        if (f && params.has(k)) f.value = params.get(k);
      });
    }
    function writeUrl() {
      const p = new URLSearchParams();
      Object.entries(fields).forEach(([k, f]) => {
        if (f && f.value && !(k === 'sort' && f.value === 'new')) p.set(k, f.value);
      });
      const qs = p.toString();
      history.replaceState(null, '', qs ? `?${qs}` : location.pathname);
      $('#clearFilters').hidden = !qs;
    }
    function clear() {
      Object.entries(fields).forEach(([k, f]) => { if (f) f.value = k === 'sort' ? 'new' : ''; });
      render();
    }
    function render() {
      writeUrl();
      const term = (q.value || '').trim().toLowerCase();
      let list = posts.filter((p) => {
        if (cat && cat.value && p.category !== cat.value) return false;
        if (deal && deal.value && p.dealType !== deal.value) return false;
        if (brand && brand.value && (p.brand || '').toLowerCase() !== brand.value.toLowerCase()) return false;
        if (nights && nights.value === 'short' && !(p.nights && p.nights <= 4)) return false;
        if (nights && nights.value === 'long' && !(p.nights && p.nights >= 5)) return false;
        if (term && !haystack(p).includes(term)) return false;
        return true;
      });
      const s = sort ? sort.value : 'new';
      list = list.slice().sort(s === 'price_asc' ? priceSort(1) : s === 'price_desc' ? priceSort(-1) : byFeatured);
      grid.replaceChildren(...list.map(BUILD[type]));
      if (!list.length) {
        grid.appendChild(posts.length
          ? emptyState('No matches', 'Try a different search or clear the filters.', clear)
          : emptyState('Coming soon', 'New listings are on the way. Ask us on WhatsApp about what is available now.'));
      }
      $('#resCount').textContent = list.length;
      updateFavCount();
      retranslate();
    }

    readUrl();
    fetchList(type).then((list) => {
      posts = list;
      if (brand) {
        const brands = Array.from(new Set(list.map((p) => (p.brand || '').trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b));
        brands.forEach((b) => { const o = el('option', null, b); o.value = b; brand.appendChild(o); });
        if (params.has('brand')) brand.value = params.get('brand');
      }
      render();
    });
    let t;
    q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(render, 160); });
    [cat, deal, brand, sort, nights].forEach((f) => f && f.addEventListener('change', render));
    $('#clearFilters').addEventListener('click', clear);
    document.addEventListener('tablo:lang', render);
  }

  // ---------- Home page sections ----------
  function initHome() {
    const blocks = $$('[data-home-type]');
    if (!blocks.length) return;
    blocks.forEach((grid) => skeletons(grid, grid.classList.contains('rail') ? 4 : 3));
    function render() {
      blocks.forEach((grid) => {
        const type = grid.dataset.homeType;
        fetchList(type).then((list) => {
          const items = list.slice().sort(byFeatured).slice(0, Number(grid.dataset.limit) || 6);
          const section = grid.closest('section');
          if (!items.length) {
            if (section && type === 'travel') section.hidden = true;
            else grid.replaceChildren(emptyState('Coming soon', 'New listings are on the way. Ask us on WhatsApp about what is available now.'));
          } else {
            if (section) section.hidden = false;
            grid.replaceChildren(...items.map(BUILD[type]));
          }
          updateFavCount();
          retranslate();
        });
      });
    }
    render();
    document.addEventListener('tablo:lang', render);
  }

  // Counts on division cards and the about page.
  function initCounts() {
    $$('[data-count-for]').forEach((node) => {
      fetchList(node.dataset.countFor).then((list) => {
        if (node.classList.contains('count-chip')) {
          if (!list.length) return;
          node.replaceChildren(document.createTextNode(`${list.length} `), el('span', null, list.length === 1 ? 'listing' : 'listings'));
          retranslate();
        } else {
          node.textContent = list.length;
        }
      });
    });
  }

  // ---------- Blog page ----------
  function initBlog() {
    const grid = $('#blogGrid');
    if (!grid) return;
    skeletons(grid, 3);
    function render() {
      fetchList('blog').then((list) => {
        const sorted = list.slice().sort((a, b) => b.createdAt - a.createdAt);
        grid.replaceChildren(...sorted.map(buildBlogCard));
        if (!sorted.length) grid.appendChild(emptyState('Coming soon', 'Our first articles are being written. Check back soon.'));
        const active = $('[data-filter-group] .chip.active');
        if (active) active.click();
        retranslate();
      });
    }
    render();
    document.addEventListener('tablo:lang', render);
  }

  // Generic chip filters (blog): show/hide children by data-cat.
  function initChips() {
    $$('[data-filter-group]').forEach((group) => {
      const chips = $$('.chip', group);
      chips.forEach((chip) => chip.addEventListener('click', () => {
        chips.forEach((c) => c.classList.toggle('active', c === chip));
        const f = chip.dataset.filter;
        $$(`${group.dataset.target} [data-cat]`).forEach((it) => {
          it.style.display = f === 'all' || it.dataset.cat.split(' ').includes(f) ? '' : 'none';
        });
      }));
    });
  }

  // ---------- Home search ----------
  function initSearch() {
    const bar = $('#searchBar');
    if (!bar) return;
    const config = {
      properties: {
        page: 'properties.html', f2key: 'cat',
        f1: { label: 'Location', placeholder: 'Area, project or name' },
        f2: { label: 'Type', options: [['', 'All Types'], ['villa', 'Villa'], ['townhouse', 'Townhouse'], ['apartment', 'Apartment'], ['penthouse', 'Penthouse'], ['land', 'Land'], ['commercial', 'Commercial']] }
      },
      cars: {
        page: 'cars.html', f2key: 'brand',
        f1: { label: 'Car', placeholder: 'Model or year' },
        f2: { label: 'Brand', options: [['', 'All Brands']] }
      },
      travel: {
        page: 'travel.html', f2key: 'cat',
        f1: { label: 'Destination', placeholder: 'Where to?' },
        f2: { label: 'Trip Type', options: [['', 'All trips'], ['beach', 'Beach'], ['city', 'City'], ['adventure', 'Adventure'], ['religious', 'Religious'], ['honeymoon', 'Honeymoon'], ['family', 'Family']] }
      }
    };
    fetchList('car').then((list) => {
      Array.from(new Set(list.map((p) => (p.brand || '').trim()).filter(Boolean))).sort().forEach((b) => config.cars.f2.options.push([b, b]));
      if (active === 'cars') applyTab('cars');
    });
    const tabs = $$('.search-tabs button');
    const f1Label = $('#f1Label'), f1Input = $('#f1Input'), f2Label = $('#f2Label'), f2Select = $('#f2Select');
    let active = 'properties';
    function applyTab(key) {
      active = key;
      const c = config[key];
      f1Label.textContent = c.f1.label;
      f1Input.placeholder = c.f1.placeholder;
      f2Label.textContent = c.f2.label;
      f2Select.replaceChildren(...c.f2.options.map(([v, t]) => { const o = el('option', null, t); o.value = v; return o; }));
      retranslate();
    }
    tabs.forEach((btn) => btn.addEventListener('click', () => {
      tabs.forEach((b) => { b.classList.toggle('active', b === btn); b.setAttribute('aria-selected', String(b === btn)); });
      applyTab(btn.dataset.tab);
    }));
    applyTab('properties');
    bar.addEventListener('submit', (e) => {
      e.preventDefault();
      const c = config[active];
      const p = new URLSearchParams();
      if (f1Input.value.trim()) p.set('q', f1Input.value.trim());
      if (f2Select.value) p.set(c.f2key, f2Select.value);
      const qs = p.toString();
      location.href = c.page + (qs ? `?${qs}` : '');
    });
  }

  // ---------- Favourites drawer ----------
  function initFavDrawer() {
    const btn = $('#favBtn');
    if (!btn) return;
    let drawer, backdrop, body;
    function build() {
      backdrop = el('div', 'drawer-backdrop');
      drawer = el('aside', 'drawer');
      drawer.setAttribute('role', 'dialog');
      drawer.setAttribute('aria-modal', 'true');
      drawer.setAttribute('aria-label', 'Favourites');
      const head = el('div', 'drawer-head');
      const close = el('button', 'icon-btn');
      close.type = 'button';
      close.setAttribute('aria-label', 'Close');
      close.appendChild(svg(ICON.x));
      head.append(el('h3', null, 'Your favourites'), close);
      body = el('div', 'drawer-body');
      drawer.append(head, body);
      document.body.append(backdrop, drawer);
      close.addEventListener('click', hide);
      backdrop.addEventListener('click', hide);
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
    }
    async function fill() {
      const keys = readFavs();
      if (!keys.length) {
        const empty = el('div', 'empty');
        empty.appendChild(svg(ICON.heart));
        empty.append(el('p', null, 'Tap the heart on any listing to save it here.'));
        body.replaceChildren(empty);
        retranslate();
        return;
      }
      const types = Array.from(new Set(keys.map((k) => k.split(':')[0]))).filter((t) => BUILD[t]);
      const lists = await Promise.all(types.map(fetchList));
      const byKey = {};
      types.forEach((t, i) => lists[i].forEach((p) => { byKey[`${t}:${p.id}`] = { type: t, post: p }; }));
      const rows = keys.map((k) => byKey[k]).filter(Boolean).map(({ type, post }) => {
        const row = el('div', 'fav-item');
        const a = el('a');
        a.href = detailUrl(type, post);
        const img = document.createElement('img');
        img.src = imagesOf(post)[0] || PLACEHOLDER_IMG;
        img.alt = '';
        img.loading = 'lazy';
        a.appendChild(img);
        const txt = el('a');
        txt.href = detailUrl(type, post);
        const name = el('b', null, pick(post.title));
        name.setAttribute('data-i18n-skip', '');
        const price = el('span', null, post.price === null || post.price === undefined ? 'Price on request' : fmtMoney(post.price, post.currency));
        txt.append(name, price);
        const rm = el('button', 'rm');
        rm.type = 'button';
        rm.setAttribute('aria-label', 'Remove');
        rm.appendChild(svg(ICON.x));
        rm.addEventListener('click', () => { toggleFav(`${type}:${post.id}`); fill(); });
        row.append(a, txt, rm);
        return row;
      });
      body.replaceChildren(...rows);
      if (!rows.length) body.appendChild(el('div', 'empty', 'These listings are no longer available.'));
      retranslate();
    }
    function show() {
      if (!drawer) build();
      fill();
      backdrop.classList.add('open');
      drawer.classList.add('open');
      drawer.querySelector('button').focus();
    }
    function hide() {
      if (!drawer) return;
      backdrop.classList.remove('open');
      drawer.classList.remove('open');
    }
    btn.addEventListener('click', show);
  }

  // ---------- Contact form → WhatsApp ----------
  function initContact() {
    const cf = $('#contactForm');
    if (!cf) return;
    const interest = new URLSearchParams(location.search).get('interest');
    if (interest && cf.elements.interest) {
      const opt = Array.from(cf.elements.interest.options).find((o) => o.value === interest);
      if (opt) cf.elements.interest.value = interest;
    }
    cf.addEventListener('submit', (e) => {
      e.preventDefault();
      Array.from(cf.elements).forEach((f) => { if (typeof f.value === 'string' && f.type !== 'select-one') f.value = f.value.trim(); });
      if (!cf.checkValidity()) { cf.reportValidity(); return; }
      const get = (name) => (cf.elements[name] ? cf.elements[name].value.trim() : '');
      const sel = cf.elements.interest;
      const lines = [
        `${T('New enquiry from')} ${get('firstName')} ${get('lastName')}`.trim(),
        `${T('Phone')}: ${get('phone')}`,
        get('email') ? `${T('Email')}: ${get('email')}` : null,
        `${T("I'm interested in")}: ${sel ? sel.options[sel.selectedIndex].textContent : ''}`,
        '',
        get('message')
      ].filter((l) => l !== null);
      const url = waLink(lines.join('\n'));
      const w = window.open(url, '_blank', 'noopener,noreferrer');
      if (!w) location.href = url;
      const ok = $('#formMsg');
      if (ok) ok.style.display = 'block';
      cf.reset();
    });
  }

  // ---------- Header, menu, rails, reveal ----------
  function initChrome() {
    const header = $('#header');
    if (header && !header.classList.contains('solid')) {
      const onScroll = () => header.classList.toggle('scrolled', window.scrollY > 30);
      window.addEventListener('scroll', onScroll, { passive: true });
      onScroll();
    }
    const toggle = $('#menuToggle');
    const links = $('#navLinks');
    if (toggle && links) {
      toggle.addEventListener('click', () => {
        const open = links.classList.toggle('open');
        toggle.setAttribute('aria-expanded', String(open));
        if (header && open) header.classList.add('scrolled');
      });
      $$('a', links).forEach((a) => a.addEventListener('click', () => links.classList.remove('open')));
    }
    $$('.rail-nav').forEach((nav) => {
      const rail = document.getElementById(nav.dataset.rail);
      $$('button', nav).forEach((b) => b.addEventListener('click', () => {
        const rtl = document.documentElement.dir === 'rtl';
        rail.scrollBy({ left: Number(b.dataset.dir) * (rtl ? -1 : 1) * rail.clientWidth * 0.8, behavior: 'smooth' });
      }));
    });
    const items = $$('.reveal');
    if (!('IntersectionObserver' in window)) { items.forEach((i) => i.classList.add('in')); return; }
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } });
    }, { rootMargin: '0px 0px -8% 0px' });
    items.forEach((i) => io.observe(i));
  }

  window.Tablo = { el, svg, ICON, LABEL, T, pick, lang, waLink, detailUrl, fmtMoney, fmtNumber, fetchList, fetchOne, imagesOf, locationText, favButton, isFav, toggleFav, updateFavCount, toast, BUILD, PHONE, PLACEHOLDER_IMG, retranslate };

  document.addEventListener('DOMContentLoaded', () => {
    initChrome();
    initSearch();
    initHome();
    initCounts();
    initListingPage();
    initBlog();
    initChips();
    initFavDrawer();
    initContact();
    updateFavCount();
  });
})();
