/* ===== TABLO — listing detail page (listing.html?type=property&id=slug) =====
   Uses the helpers from script.js (window.Tablo). All API text goes in with
   textContent; English labels are translated by lang.js. */
(function () {
  'use strict';

  document.addEventListener('DOMContentLoaded', () => {
    const X = window.Tablo;
    if (!X) return;
    const { el, svg, ICON, LABEL, T, pick } = X;
    const $ = (s) => document.querySelector(s);

    const params = new URLSearchParams(location.search);
    const type = params.get('type');
    const key = params.get('id');
    const LIST_PAGE = { property: ['properties.html', 'Properties'], car: ['cars.html', 'Cars'], travel: ['travel.html', 'Travel'], blog: ['blog.html', 'Blog'] };

    const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M8 12.5l2.7 2.7L16 10"/></svg>';
    const PHONE_I = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/></svg>';
    const SHARE_I = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg>';

    const FEATURE = {
      pool: 'Swimming pool', garden: 'Garden', balcony: 'Balcony', elevator: 'Elevator', security_24h: '24/7 security', cctv: 'CCTV',
      generator: 'Generator', solar: 'Solar power', central_ac: 'Central AC', central_heating: 'Central heating', gym: 'Gym',
      storage: 'Storage room', maid_room: "Maid's room", smart_home: 'Smart home', gated_community: 'Gated community', water_tank: 'Water tank'
    };

    function notFound() {
      const root = $('#detailRoot .container');
      const box = el('div', 'empty-state');
      box.style.margin = '60px 0';
      box.append(el('h3', null, 'This listing is not available'), el('p', null, 'It may have been removed. Browse our other listings or ask us on WhatsApp.'));
      const a = el('a', 'btn btn-sm', 'Back to home');
      a.href = 'index.html';
      box.appendChild(a);
      root.replaceChildren(box);
      document.title = 'Not found | Tablo';
      X.retranslate();
    }

    if (!LIST_PAGE[type] || !key) { notFound(); return; }

    // Crumb back to the right list page.
    const crumb = $('#dCrumbList');
    crumb.href = LIST_PAGE[type][0];
    crumb.textContent = LIST_PAGE[type][1];
    document.querySelectorAll('#navLinks a').forEach((a) => a.classList.toggle('active', a.getAttribute('href') === LIST_PAGE[type][0]));

    let post = null;

    // ---------- Gallery + lightbox ----------
    let images = [];
    let lbIndex = 0;
    const lb = $('#lightbox');
    const lbImg = lb.querySelector('img');
    function lbShow(i) {
      lbIndex = (i + images.length) % images.length;
      lbImg.src = images[lbIndex];
      lb.querySelector('.lb-count').textContent = `${lbIndex + 1} / ${images.length}`;
      const multi = images.length > 1;
      lb.querySelector('.lb-prev').hidden = !multi;
      lb.querySelector('.lb-next').hidden = !multi;
    }
    function lbOpen(i) {
      if (!images.length) return;
      lbShow(i);
      lb.classList.add('open');
      document.body.style.overflow = 'hidden';
      lb.querySelector('.lb-close').focus();
    }
    function lbClose() {
      lb.classList.remove('open');
      document.body.style.overflow = '';
    }
    lb.querySelector('.lb-close').addEventListener('click', lbClose);
    lb.querySelector('.lb-prev').addEventListener('click', () => lbShow(lbIndex - 1));
    lb.querySelector('.lb-next').addEventListener('click', () => lbShow(lbIndex + 1));
    lb.addEventListener('click', (e) => { if (e.target === lb) lbClose(); });
    document.addEventListener('keydown', (e) => {
      if (!lb.classList.contains('open')) return;
      if (e.key === 'Escape') lbClose();
      const rtl = document.documentElement.dir === 'rtl';
      if (e.key === 'ArrowRight') lbShow(lbIndex + (rtl ? -1 : 1));
      if (e.key === 'ArrowLeft') lbShow(lbIndex + (rtl ? 1 : -1));
    });
    let touchX = null;
    lb.addEventListener('touchstart', (e) => { touchX = e.touches[0].clientX; }, { passive: true });
    lb.addEventListener('touchend', (e) => {
      if (touchX === null) return;
      const dx = e.changedTouches[0].clientX - touchX;
      if (Math.abs(dx) > 40) lbShow(lbIndex + (dx < 0 ? 1 : -1));
      touchX = null;
    });

    function renderGallery() {
      const g = $('#dGallery');
      const shown = images.slice(0, 5);
      g.className = 'gallery' + (shown.length && shown.length < 4 ? ` n${shown.length}` : '');
      if (!shown.length) {
        const b = el('button');
        b.type = 'button';
        const img = document.createElement('img');
        img.src = X.PLACEHOLDER_IMG;
        img.alt = '';
        b.appendChild(img);
        g.className = 'gallery n1';
        g.replaceChildren(b);
        return;
      }
      g.replaceChildren(...shown.map((src, i) => {
        const b = el('button');
        b.type = 'button';
        b.setAttribute('aria-label', `${T('Open photo')} ${i + 1}`);
        const img = document.createElement('img');
        img.src = src;
        img.alt = i === 0 ? pick(post.title) : '';
        if (i > 0) img.loading = 'lazy';
        b.appendChild(img);
        if (i === shown.length - 1 && images.length > shown.length) {
          const more = el('span', 'more');
          more.append(document.createTextNode(`+${images.length - shown.length} `), el('span', null, 'photos'));
          b.appendChild(more);
        }
        b.addEventListener('click', () => lbOpen(i));
        return b;
      }));
    }

    // ---------- Head: tags, title, location ----------
    function pill(text, cls) {
      return el('span', 'tag-pill' + (cls ? ` ${cls}` : ''), text);
    }
    function renderHead() {
      const tags = $('#dTags');
      const list = [];
      if (post.status === 'sold' || post.status === 'rented') list.push(pill(LABEL.status[post.status], 'dark'));
      if (LABEL.badge[post.badge]) list.push(pill(LABEL.badge[post.badge], 'gold'));
      if (type === 'property') {
        list.push(pill(post.dealType === 'rent' ? 'For Rent' : 'For Sale'));
        if (LABEL.property[post.category]) list.push(pill(LABEL.property[post.category]));
      } else if (type === 'car') {
        if (LABEL.car[post.category]) list.push(pill(LABEL.car[post.category]));
      } else if (type === 'travel') {
        if (LABEL.travel[post.category]) list.push(pill(LABEL.travel[post.category]));
      } else if (type === 'blog' && LABEL.blog[post.category]) {
        list.push(pill(LABEL.blog[post.category]));
      }
      tags.replaceChildren(...list);
      $('#dTitle').textContent = pick(post.title);

      const where = $('#dWhere');
      let text = '';
      if (type === 'property') text = X.locationText(post);
      if (type === 'car') text = [post.brand, post.modelYear, pick(post.cityName)].filter(Boolean).join(' · ');
      if (type === 'travel') text = [pick(post.destination), pick(post.departureCityName) ? `${T('from')} ${pick(post.departureCityName)}` : ''].filter(Boolean).join(' · ');
      if (type === 'blog') {
        const d = new Date(post.createdAt);
        text = d.toLocaleDateString(X.lang() === 'en' ? 'en-US' : X.lang() === 'ar' ? 'ar-IQ' : 'ckb-IQ', { year: 'numeric', month: 'long', day: 'numeric' });
        if (post.readTime) text += ` · ${post.readTime} ${T('min read')}`;
      }
      where.replaceChildren();
      if (text) {
        if (type !== 'blog') where.appendChild(svg(ICON.pin));
        const s = el('span', null, text);
        s.setAttribute('data-i18n-skip', '');
        where.appendChild(s);
      }
    }

    // ---------- Spec tiles ----------
    function spec(icon, value, label) {
      const d = el('div', 'spec');
      if (icon) d.appendChild(svg(icon));
      const v = el('div', 'v', String(value));
      v.setAttribute('data-i18n-skip', '');
      v.dir = 'auto';
      d.append(v, el('div', 'k', label));
      return d;
    }
    function specT(icon, english, label) {
      // value that is itself an English word lang.js should translate
      const d = el('div', 'spec');
      if (icon) d.appendChild(svg(icon));
      d.append(el('div', 'v', english), el('div', 'k', label));
      return d;
    }
    function renderSpecs() {
      const box = $('#dSpecs');
      const s = [];
      if (type === 'property') {
        if (post.size) s.push(spec(ICON.area, `${X.fmtNumber(post.size)} m²`, 'Area'));
        if (post.beds) s.push(spec(ICON.bed, post.beds, 'Bedrooms'));
        if (post.baths) s.push(spec(ICON.bath, post.baths, 'Bathrooms'));
        if (post.floor !== null && post.floor !== undefined && post.floor !== '') s.push(spec(null, post.floor, 'Floor'));
        if (post.yearBuilt) s.push(spec(ICON.cal, post.yearBuilt, 'Year built'));
        if (post.parking) s.push(spec(null, post.parking, 'Parking'));
        if (post.furnished) s.push(specT(null, 'Yes', 'Furnished'));
      } else if (type === 'car') {
        if (post.modelYear) s.push(spec(ICON.cal, post.modelYear, 'Year'));
        if (post.seats) s.push(spec(ICON.seat, post.seats, 'Seats'));
        if (post.transmission) s.push(specT(ICON.gear, post.transmission === 'manual' ? 'Manual' : 'Automatic', 'Transmission'));
        if (post.fuel) s.push(specT(ICON.fuel, { petrol: 'Petrol', diesel: 'Diesel', hybrid: 'Hybrid', electric: 'Electric' }[post.fuel] || post.fuel, 'Fuel'));
        if (post.accel) s.push(spec(null, post.accel, '0–100 km/h'));
        if (post.driverOption && post.driverOption !== 'none') s.push(specT(null, post.driverOption === 'required' ? 'Included' : 'Optional', 'Driver'));
      } else if (type === 'travel') {
        if (post.nights) s.push(spec(ICON.moon, post.nights, 'Nights'));
        if (post.hotelStars) s.push(spec(null, '★'.repeat(post.hotelStars), 'Hotel'));
        if (pick(post.departureCityName)) s.push(spec(ICON.pin, pick(post.departureCityName), 'Departure'));
      }
      box.replaceChildren(...s);
      box.hidden = !s.length;
    }

    // ---------- Content blocks ----------
    function block(title, content) {
      const sec = el('section', 'detail-block');
      if (title) sec.appendChild(el('h2', null, title));
      sec.appendChild(content);
      return sec;
    }
    function embedUrl(raw) {
      try {
        const u = new URL(raw);
        const host = u.hostname.replace(/^www\./, '');
        if (host === 'youtube.com' || host === 'm.youtube.com') {
          const id = u.searchParams.get('v') || (u.pathname.match(/^\/(?:embed|shorts)\/([\w-]{6,})/) || [])[1];
          return id ? `https://www.youtube-nocookie.com/embed/${id}` : null;
        }
        if (host === 'youtu.be') return `https://www.youtube-nocookie.com/embed/${u.pathname.slice(1)}`;
        if (host === 'youtube-nocookie.com') return u.href;
        if (host === 'vimeo.com' || host === 'player.vimeo.com') {
          const id = (u.pathname.match(/(\d{5,})/) || [])[1];
          return id ? `https://player.vimeo.com/video/${id}` : null;
        }
        if (/(^|\.)matterport\.com$/.test(host)) return `https://my.matterport.com${u.pathname}${u.search}`;
        if (/(^|\.)(kuula\.co|momento360\.com|cloudpano\.com)$/.test(u.hostname)) return u.href;
      } catch (e) { /* bad URL */ }
      return null;
    }
    function frame(src, title) {
      const box = el('div', 'media-frame');
      const f = document.createElement('iframe');
      f.src = src;
      f.title = title;
      f.loading = 'lazy';
      f.allow = 'fullscreen; xr-spatial-tracking; gyroscope; accelerometer';
      f.allowFullscreen = true;
      f.referrerPolicy = 'strict-origin-when-cross-origin';
      box.appendChild(f);
      return box;
    }
    function renderBlocks() {
      const out = [];
      if (type === 'blog') {
        const ex = pick(post.excerpt);
        if (ex) { const p = el('p', 'prose', ex); p.style.fontWeight = '600'; p.setAttribute('data-i18n-skip', ''); out.push(block(null, p)); }
        const body = el('div', 'prose', pick(post.body) || pick(post.description));
        body.setAttribute('data-i18n-skip', '');
        out.push(block(null, body));
      } else {
        const d = pick(post.description);
        if (d) {
          const p = el('div', 'prose', d);
          p.setAttribute('data-i18n-skip', '');
          out.push(block(type === 'travel' ? 'About this trip' : type === 'car' ? 'About this car' : 'About this property', p));
        }
      }
      if (type === 'property' && post.features && post.features.length) {
        const ul = el('ul', 'feature-list');
        post.features.forEach((f) => { const li = el('li'); li.append(svg(CHECK), el('span', null, FEATURE[f] || f)); ul.appendChild(li); });
        out.push(block('Features', ul));
      }
      if (type === 'travel' && post.includes && post.includes.length) {
        const ul = el('ul', 'feature-list');
        post.includes.forEach((f) => { const li = el('li'); li.append(svg(CHECK), el('span', null, LABEL.includes[f] || f)); ul.appendChild(li); });
        out.push(block("What's included", ul));
      }
      if (type === 'travel' && post.dateRanges && post.dateRanges.length) {
        const today = new Date().toISOString().slice(0, 10);
        const upcoming = post.dateRanges.filter((r) => r.to >= today);
        if (upcoming.length) {
          const ul = el('ul', 'feature-list');
          upcoming.slice(0, 12).forEach((r) => {
            const li = el('li');
            const span = el('span', 'ltr', r.from === r.to ? r.from : `${r.from} → ${r.to}`);
            span.setAttribute('data-i18n-skip', '');
            li.append(svg(ICON.cal), span);
            ul.appendChild(li);
          });
          out.push(block('Departure dates', ul));
        }
      }
      if (post.tourUrl) {
        const src = embedUrl(post.tourUrl);
        if (src) out.push(block(/youtube|vimeo/.test(src) ? 'Video tour' : '3D virtual tour', frame(src, 'Tour')));
      }
      if (post.video) {
        const box = el('div', 'media-frame');
        const v = document.createElement('video');
        v.src = post.video;
        v.controls = true;
        v.preload = 'metadata';
        v.playsInline = true;
        if (images[0]) v.poster = images[0];
        box.appendChild(v);
        out.push(block('Video', box));
      }
      if (post.panoramas && post.panoramas.length) {
        const g = el('div', 'grid-3');
        post.panoramas.forEach((src) => {
          const a = el('a', 'media-frame');
          a.href = src;
          a.target = '_blank';
          a.rel = 'noopener';
          const img = document.createElement('img');
          img.src = src;
          img.alt = '';
          img.loading = 'lazy';
          img.style.cssText = 'width:100%;height:100%;object-fit:cover';
          a.appendChild(img);
          g.appendChild(a);
        });
        out.push(block('360° photos', g));
      }
      if (post.floorPlan) {
        const b = el('button');
        b.type = 'button';
        b.style.cssText = 'border:1px solid var(--line);border-radius:var(--r-lg);background:#fff;padding:12px;cursor:zoom-in;width:100%';
        const img = document.createElement('img');
        img.src = post.floorPlan;
        img.alt = T('Floor plan');
        img.loading = 'lazy';
        img.style.cssText = 'max-height:520px;margin:auto;object-fit:contain';
        b.appendChild(img);
        b.addEventListener('click', () => { images = [post.floorPlan]; lbOpen(0); images = X.imagesOf(post); });
        out.push(block('Floor plan', b));
      }
      if (post.coords && typeof post.coords.lat === 'number') {
        const f = frame(`https://www.google.com/maps?q=${post.coords.lat},${post.coords.lng}&z=15&output=embed`, 'Map');
        f.style.aspectRatio = '16 / 8';
        out.push(block('Location', f));
      }
      $('#dBlocks').replaceChildren(...out);
    }

    // ---------- Side card: price + contact ----------
    function shareLink() {
      const url = location.href;
      if (navigator.share) {
        navigator.share({ title: pick(post.title), url }).catch(() => {});
      } else if (navigator.clipboard) {
        navigator.clipboard.writeText(url).then(() => X.toast(T('Link copied')), () => X.toast(url));
      } else {
        X.toast(url);
      }
    }
    function renderCard() {
      const card = $('#dCard');
      const parts = [];
      const listingUrl = location.origin + location.pathname + `?type=${type}&id=${encodeURIComponent(post.slug || post.id)}`;
      if (type === 'blog') {
        parts.push(el('h3', null, 'Have a question?'));
        const p = el('p', 'price-note', 'Our team is happy to help with property, travel and car rental questions.');
        parts.push(p);
      } else {
        const unit = type === 'car' ? '/ day' : type === 'travel' && post.priceUnit === 'person' ? '/ person' : type === 'property' && post.dealType === 'rent' ? '/ month' : '';
        const price = el('div', 'price-big');
        if (post.price === null || post.price === undefined) {
          price.textContent = 'Price on request';
          price.style.fontSize = '24px';
        } else {
          price.appendChild(document.createTextNode(X.fmtMoney(post.price, post.currency)));
          if (unit) { price.appendChild(document.createTextNode(' ')); price.appendChild(el('small', null, unit)); }
        }
        parts.push(price);
        const note = post.status === 'sold' ? 'This property has been sold. Ask us about similar ones.'
          : post.status === 'rented' ? 'Currently rented. Ask us about similar options.'
            : type === 'property' ? 'Contact us for a viewing or more details.'
                : 'Ask us about dates and availability.';
        parts.push(el('p', 'price-note', note));
        if (type === 'car' && (post.priceWeekly || post.priceMonthly || (post.driverOption !== 'none' && post.driverPrice))) {
          const t = el('table', 'rate-table');
          const row = (label, value) => { const tr = el('tr'); tr.append(el('td', null, label), el('td', null, value)); t.appendChild(tr); };
          if (post.price !== null && post.price !== undefined) row('Daily', X.fmtMoney(post.price, post.currency));
          if (post.priceWeekly) row('Weekly', X.fmtMoney(post.priceWeekly, post.currency));
          if (post.priceMonthly) row('Monthly', X.fmtMoney(post.priceMonthly, post.currency));
          if (post.driverOption !== 'none' && post.driverPrice) row('Driver / day', X.fmtMoney(post.driverPrice, post.currency));
          parts.push(t);
        }
      }
      const stack = el('div', 'stack');
      const msg = type === 'car'
        ? T('Hi Tablo, I would like to rent the "%1". Is it available?', pick(post.title))
        : type === 'travel'
          ? T('Hi Tablo, I am interested in the "%1" package. Could you share more details?', pick(post.title))
          : type === 'blog' ? T('Hello Tablo, I have a question.') : T('Hi Tablo, I am interested in "%1". Could you share more details?', pick(post.title));
      const wa = el('a', 'btn btn-wa btn-block');
      wa.href = X.waLink(type === 'blog' ? msg : `${msg}\n${listingUrl}`);
      wa.target = '_blank';
      wa.rel = 'noopener noreferrer';
      wa.append(svg(ICON.wa), el('span', null, type === 'car' ? 'Reserve on WhatsApp' : 'Ask on WhatsApp'));
      stack.appendChild(wa);
      const row2 = el('div', 'row2');
      const call = el('a', 'btn btn-line btn-sm');
      call.href = `tel:${X.PHONE}`;
      call.append(svg(PHONE_I), el('span', null, 'Call'));
      const share = el('button', 'btn btn-line btn-sm');
      share.type = 'button';
      share.append(svg(SHARE_I), el('span', null, 'Share'));
      share.addEventListener('click', shareLink);
      row2.append(call, share);
      stack.appendChild(row2);
      if (type !== 'blog') {
        const fav = el('button', 'btn btn-line btn-sm btn-block');
        fav.type = 'button';
        const favKey = `${type}:${post.id}`;
        const label = el('span');
        const paint = () => { label.textContent = X.isFav(favKey) ? 'Saved to favourites' : 'Save to favourites'; X.retranslate(); };
        fav.append(svg(ICON.heart), label);
        fav.addEventListener('click', () => { X.toggleFav(favKey); paint(); });
        stack.appendChild(fav);
        label.textContent = X.isFav(favKey) ? 'Saved to favourites' : 'Save to favourites';
      }
      parts.push(stack, el('hr'));
      const agent = el('div', 'agent');
      const logo = document.createElement('img');
      logo.src = type === 'car' ? 'img/logo-car.webp' : type === 'travel' ? 'img/logo-travel.webp' : 'img/logo-estate.webp';
      logo.alt = '';
      const who = el('div');
      who.append(el('b', null, type === 'car' ? 'Tablo Car Rental' : type === 'travel' ? 'Tablo Travel' : 'Tablo Real Estate'));
      const ph = el('span', 'ltr', '+964 750 265 1919');
      ph.setAttribute('data-i18n-skip', '');
      who.appendChild(ph);
      agent.append(logo, who);
      parts.push(agent);
      card.replaceChildren(...parts);
    }

    // ---------- Similar ----------
    function renderSimilar() {
      X.fetchList(type).then((list) => {
        const others = list.filter((p) => p.id !== post.id);
        const score = (p) => (p.category === post.category ? 2 : 0) + (p.dealType && p.dealType === post.dealType ? 1 : 0) + (p.featured ? 0.5 : 0);
        const pickList = others.sort((a, b) => score(b) - score(a) || b.createdAt - a.createdAt).slice(0, 3);
        const wrap = $('#dSimilarWrap');
        wrap.hidden = !pickList.length;
        if (type === 'blog') $('#dSimilarTitle').textContent = 'More articles';
        $('#dSimilar').replaceChildren(...pickList.map(X.BUILD[type]));
        X.updateFavCount();
        X.retranslate();
      });
    }

    // ---------- Meta ----------
    function setMeta() {
      const title = pick(post.title);
      document.title = `${title} | Tablo`;
      const desc = (pick(post.metaDescription) || pick(post.excerpt) || pick(post.description) || '').slice(0, 160);
      const set = (sel, attr, val) => { const m = document.querySelector(sel); if (m && val) m.setAttribute(attr, val); };
      set('meta[name="description"]', 'content', desc);
      set('meta[property="og:title"]', 'content', title);
      set('meta[property="og:description"]', 'content', desc);
      if (images[0]) set('meta[property="og:image"]', 'content', new URL(images[0], location.href).href);
    }

    function renderAll() {
      images = X.imagesOf(post);
      renderGallery();
      renderHead();
      renderSpecs();
      renderBlocks();
      renderCard();
      setMeta();
      X.retranslate();
    }

    X.fetchOne(type, key).then((p) => {
      if (!p) { notFound(); return; }
      post = p;
      renderAll();
      renderSimilar();
      document.addEventListener('tablo:lang', () => { renderAll(); renderSimilar(); });
    });
  });
})();
