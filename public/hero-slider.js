/* ===== TABLO — homepage hero slider =====
   Used in two places, with the same markup and CSS (hero-slider.css):
   - index.html: shows the slides the server embedded in <script id="heroData">.
   - the admin panel: TabloHero.preview() draws one slide from the edit form,
     as a live preview.

   Behaviour: autoplay (pauses on hover, touch, keyboard focus, when the tab
   is hidden or the slider is scrolled away, and with the pause button),
   swipe on touch screens, arrows + dots, right-to-left aware for Kurdish and
   Arabic, and only the first slide's media loads up front: each next slide
   loads just before it is needed. Visitors who ask for reduced motion get no
   autoplay and a still image instead of a background video. */
(function () {
  'use strict';

  const RTL_LANGS = ['ku', 'ar'];
  const MOBILE_QUERY = '(max-width: 767px)';
  const SWIPE_PX = 40;
  const TOUCH_RESUME_MS = 5000;
  const TRANSITION_MS = 750;

  const mq = (q) => (window.matchMedia ? window.matchMedia(q).matches : false);
  const saveData = !!(navigator.connection && navigator.connection.saveData);

  const ICON = {
    prev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>',
    next: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M9 18l6-6-6-6"/></svg>',
    pause: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M9 6v12M15 6v12"/></svg>',
    play: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>',
    arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>'
  };

  // ---------- Text helpers ----------
  function tr(lang, text, a, b) {
    let out = text;
    if (lang !== 'en') {
      const dict = window.TABLO_I18N && window.TABLO_I18N[lang];
      if (dict && dict[text]) out = dict[text];
    }
    return out.replace('%1', a === undefined ? '' : a).replace('%2', b === undefined ? '' : b);
  }

  // Slide text is stored per language; fall back to whichever was filled in.
  function pick(obj, lang) {
    if (!obj || typeof obj !== 'object') return '';
    return String(obj[lang] || obj.ku || obj.en || obj.ar || '').trim();
  }

  function formatPrice(listing, lang) {
    if (!listing || listing.price === null || listing.price === undefined || listing.price === '') return '';
    const n = Number(listing.price).toLocaleString('en-US', { maximumFractionDigits: 2 });
    const base = listing.currency === 'IQD' ? `${n} IQD` : `$${n}`;
    let unit = '';
    if (listing.type === 'property' && listing.dealType === 'rent') unit = '/ month';
    else if (listing.type === 'car') unit = '/ day';
    else if (listing.type === 'travel' && listing.priceUnit === 'person') unit = '/ person';
    return unit ? `${base} ${tr(lang, unit)}` : base;
  }

  // What a slide shows in a given language. Empty fields of a slide that is
  // linked to a listing come from the listing.
  function resolve(slide, lang) {
    const l = slide.listing || null;
    let title1 = pick(slide.title1, lang);
    const title2 = pick(slide.title2, lang);
    if (!title1 && !title2 && l) title1 = pick(l.title, lang);
    const link = slide.buttonLink || (l ? l.url : '');
    const isVideo = slide.mediaType === 'video' && !!slide.video;
    return {
      kicker: pick(slide.kicker, lang),
      title1,
      title2,
      subtitle: pick(slide.subtitle, lang),
      buttonLink: link,
      buttonText: link ? pick(slide.buttonText, lang) || tr(lang, 'View Details') : '',
      priceChip: pick(slide.priceChip, lang) || formatPrice(l, lang),
      image: slide.image || (l ? l.cover : ''),
      video: isVideo ? slide.video : '',
      videoMobile: isVideo ? slide.videoMobile || '' : '',
      render: slide.render || ''
    };
  }

  // Only links to this site or https links become real links.
  function safeHref(link) {
    return /^\/(?!\/)/.test(link) || /^https:\/\//i.test(link) ? link : '#';
  }
  function isExternal(href) {
    if (!/^https:\/\//i.test(href)) return false;
    try {
      return new URL(href).host !== window.location.host;
    } catch (e) {
      return true;
    }
  }

  function el(tag, cls) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    return e;
  }

  function normalizeSettings(s) {
    const o = s || {};
    const interval = Number(o.interval);
    return {
      autoplay: o.autoplay !== false,
      interval: Number.isFinite(interval) ? Math.min(30, Math.max(3, interval)) : 6,
      transition: o.transition === 'slide' ? 'slide' : 'fade'
    };
  }

  // ---------- The slider ----------
  function createSlider(container, data, opts) {
    const o = Object.assign({ lang: 'en', preview: false, mobile: null }, opts);
    const settings = normalizeSettings(data.settings);
    let slides = data.slides.slice();
    const n = slides.length;
    const reduceMotion = mq('(prefers-reduced-motion: reduce)');
    const isMobile = () => (o.mobile === null ? mq(MOBILE_QUERY) : !!o.mobile);
    let lang = o.lang;
    let index = 0;
    let running = [];
    const cleanups = [];

    const root = el('div', 'hs');
    root.setAttribute('data-i18n-skip', ''); // slide text is already per-language
    root.dataset.transition = settings.transition;
    root.style.setProperty('--hs-interval', `${settings.interval}s`);
    if (o.preview) root.classList.add('hs--preview');
    if (n > 1) root.classList.add('hs--multi');
    root.setAttribute('role', 'region');

    const viewport = el('div', 'hs-viewport');
    root.appendChild(viewport);
    const slideEls = slides.map((s, i) => buildSlide(s, i));
    viewport.append(...slideEls);
    slideEls[0].classList.add('is-active');

    // ----- one slide -----
    function buildSlide(s, i) {
      const r = resolve(s, lang);
      const slide = el('div', 'hs-slide');
      slide.setAttribute('role', 'group');
      const media = el('div', 'hs-media');
      // With reduced motion or Save-Data, a still image replaces the video.
      const useVideo = r.video && !((reduceMotion || saveData) && r.image);
      if (useVideo) {
        const v = el('video', 'hs-bg');
        v.muted = true;
        v.defaultMuted = true;
        v.loop = true;
        v.playsInline = true;
        v.setAttribute('playsinline', '');
        v.setAttribute('muted', '');
        v.setAttribute('aria-hidden', 'true');
        v.disablePictureInPicture = true;
        v.preload = 'none';
        v.dataset.src = r.video;
        if (r.videoMobile) v.dataset.srcMobile = r.videoMobile;
        if (r.image) v.dataset.poster = r.image;
        media.appendChild(v);
      } else if (r.image) {
        const img = el('img', 'hs-bg');
        img.alt = '';
        img.decoding = 'async';
        if (i === 0) img.setAttribute('fetchpriority', 'high');
        img.dataset.src = r.image;
        media.appendChild(img);
      }
      slide.append(media, el('div', 'hs-shade'), buildInner(r, false));
      if (i === 0 || o.preview) loadMedia(slide);
      return slide;
    }

    function buildInner(r, loaded) {
      const inner = el('div', 'hs-inner');
      const content = el('div', 'hs-content');
      if (r.kicker) {
        const k = el('p', 'hs-kicker');
        k.textContent = r.kicker;
        content.appendChild(k);
      }
      if (r.title1 || r.title2) {
        const h = el('h2', 'hs-title');
        if (r.title1) {
          const a = el('span', 'hs-l1');
          a.textContent = r.title1;
          h.appendChild(a);
        }
        if (r.title2) {
          const b = el('span', 'hs-l2');
          b.textContent = r.title2;
          h.appendChild(b);
        }
        content.appendChild(h);
      }
      if (r.subtitle) {
        const p = el('p', 'hs-sub');
        p.textContent = r.subtitle;
        content.appendChild(p);
      }
      const actions = el('div', 'hs-actions');
      if (r.buttonText) {
        const a = el('a', 'hs-btn');
        a.href = safeHref(r.buttonLink);
        if (isExternal(a.href)) {
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
        }
        if (o.preview) a.addEventListener('click', (e) => e.preventDefault());
        const label = el('span');
        label.textContent = r.buttonText;
        const icon = el('span', 'hs-btn-ic');
        icon.innerHTML = ICON.arrow;
        a.append(label, icon);
        actions.appendChild(a);
      }
      if (r.priceChip && !r.render) actions.appendChild(chip(r.priceChip));
      if (actions.childNodes.length) content.appendChild(actions);
      inner.appendChild(content);

      if (r.render) {
        const visual = el('div', 'hs-visual');
        const float = el('div', 'hs-float');
        const img = el('img', 'hs-render');
        img.alt = '';
        img.decoding = 'async';
        if (loaded) img.src = r.render;
        else img.dataset.src = r.render;
        float.appendChild(img);
        if (r.priceChip) float.appendChild(chip(r.priceChip, 'hs-chip--float'));
        visual.appendChild(float);
        inner.appendChild(visual);
      }
      return inner;
    }

    function chip(text, extra) {
      const c = el('div', `hs-chip${extra ? ` ${extra}` : ''}`);
      const dot = el('span', 'hs-chip-dot');
      const t = el('span');
      t.textContent = text;
      c.append(dot, t);
      return c;
    }

    function loadMedia(slide) {
      if (slide.dataset.loaded) return;
      slide.dataset.loaded = '1';
      slide.querySelectorAll('[data-src]').forEach((m) => {
        if (m.tagName === 'VIDEO') {
          if (m.dataset.poster) m.poster = m.dataset.poster;
          m.src = (isMobile() && m.dataset.srcMobile) || m.dataset.src;
          m.preload = 'auto';
        } else {
          m.src = m.dataset.src;
        }
        m.removeAttribute('data-src');
      });
    }

    function videoOf(slide) {
      return slide.querySelector('video.hs-bg');
    }
    function playVideo(slide) {
      const v = videoOf(slide);
      if (!v || reduceMotion) return;
      const p = v.play();
      if (p && p.catch) p.catch(() => {}); // autoplay refused: the poster stays
    }
    function pauseVideo(slide) {
      const v = videoOf(slide);
      if (v) v.pause();
    }

    // ----- language -----
    function applyLang() {
      root.lang = lang;
      root.dir = RTL_LANGS.includes(lang) ? 'rtl' : 'ltr';
      root.setAttribute('aria-roledescription', tr(lang, 'Slideshow'));
      root.setAttribute('aria-label', tr(lang, 'Highlights'));
      slideEls.forEach((s, i) => {
        // The label already says "Slide 2 of 3", so no separate "slide" role
        // description (screen readers would say "slide" twice).
        s.setAttribute('aria-label', tr(lang, 'Slide %1 of %2', i + 1, n));
      });
      if (controls) controls.label();
    }

    function update(newSlides, newLang) {
      if (newSlides) slides = newSlides.slice(0, n);
      if (newLang) lang = newLang;
      slideEls.forEach((s, i) => {
        const inner = buildInner(resolve(slides[i], lang), !!s.dataset.loaded);
        s.replaceChild(inner, s.querySelector('.hs-inner'));
      });
      applyLang();
    }

    // ----- navigation -----
    function finishRunning() {
      running.forEach((a) => {
        try {
          a.finish();
        } catch (e) { /* already done */ }
      });
      running = [];
    }

    function go(target, dir) {
      if (n < 2) return;
      const next = ((target % n) + n) % n;
      if (next === index) return;
      finishRunning();
      const from = slideEls[index];
      const to = slideEls[next];
      loadMedia(to);
      from.classList.remove('is-active');
      from.classList.add('is-leaving');
      to.classList.add('is-active');
      from.setAttribute('aria-hidden', 'true');
      to.removeAttribute('aria-hidden');

      const timing = { duration: reduceMotion ? 200 : TRANSITION_MS, easing: 'cubic-bezier(.65,.05,.36,1)' };
      if (to.animate) {
        if (settings.transition === 'slide' && !reduceMotion) {
          const x = (root.dir === 'rtl' ? -1 : 1) * dir * 100;
          running = [
            to.animate([{ transform: `translateX(${x}%)` }, { transform: 'translateX(0)' }], timing),
            from.animate([{ transform: 'translateX(0)' }, { transform: `translateX(${-x}%)` }], timing)
          ];
        } else {
          running = [to.animate([{ opacity: 0 }, { opacity: 1 }], timing)];
        }
      }
      const done = () => {
        from.classList.remove('is-leaving');
        pauseVideo(from);
      };
      if (running.length) Promise.all(running.map((a) => a.finished)).then(done, done);
      else done();

      index = next;
      playVideo(to);
      // Load the slide after this one now, so it's ready when its turn comes.
      loadMedia(slideEls[(index + 1) % n]);
      if (controls) controls.sync();
      restartTimer();
    }

    // ----- autoplay -----
    const pausedBy = new Set();
    let timer = 0;
    let remaining = settings.interval * 1000;
    let startedAt = 0;
    let touchTimer = 0;
    const autoplay = settings.autoplay && n > 1 && !o.preview;
    if (!autoplay) root.classList.add('hs--static');
    if (autoplay && reduceMotion) pausedBy.add('user');

    function schedule() {
      clearTimeout(timer);
      timer = 0;
      if (!autoplay || pausedBy.size) return;
      startedAt = Date.now();
      timer = setTimeout(() => go(index + 1, 1), remaining);
    }
    function restartTimer() {
      remaining = settings.interval * 1000;
      if (controls) controls.restartProgress();
      schedule();
    }
    function pause(reason) {
      if (!autoplay || pausedBy.has(reason)) return;
      if (!pausedBy.size && timer) {
        clearTimeout(timer);
        timer = 0;
        remaining = Math.max(400, remaining - (Date.now() - startedAt));
      }
      pausedBy.add(reason);
      syncPaused();
    }
    function resume(reason) {
      if (!pausedBy.delete(reason)) return;
      syncPaused();
      schedule();
    }
    function syncPaused() {
      root.classList.toggle('is-paused', pausedBy.size > 0);
      // Screen readers announce slide changes only when nothing moves on its own.
      viewport.setAttribute('aria-live', autoplay && !pausedBy.size ? 'off' : 'polite');
      if (controls) controls.label();
    }

    // ----- controls -----
    let controls = null;
    if (n > 1 && !o.preview) controls = buildControls();

    function buildControls() {
      const bar = el('div', 'hs-controls');
      const dotsWrap = el('div', 'hs-dots');
      const dots = slides.map((_, i) => {
        const b = el('button', 'hs-dot');
        b.type = 'button';
        b.appendChild(el('span', 'hs-dot-fill'));
        b.addEventListener('click', () => go(i, i > index ? 1 : -1));
        dotsWrap.appendChild(b);
        return b;
      });
      const count = el('div', 'hs-count');
      count.setAttribute('aria-hidden', 'true');
      count.dir = 'ltr'; // keeps "01 / 03" in order on Kurdish/Arabic pages
      const spacer = el('div', 'hs-spacer');
      const prev = el('button', 'hs-arrow hs-prev');
      prev.type = 'button';
      prev.innerHTML = ICON.prev;
      prev.addEventListener('click', () => go(index - 1, -1));
      const next = el('button', 'hs-arrow hs-next');
      next.type = 'button';
      next.innerHTML = ICON.next;
      next.addEventListener('click', () => go(index + 1, 1));
      const pauseBtn = el('button', 'hs-pause');
      pauseBtn.type = 'button';
      pauseBtn.addEventListener('click', () => {
        if (pausedBy.has('user')) resume('user');
        else pause('user');
      });
      if (!autoplay) pauseBtn.hidden = true;
      bar.append(dotsWrap, count, spacer, prev, next, pauseBtn);
      root.appendChild(bar);
      if (n > 6) root.classList.add('hs--many');

      const pad = (x) => String(x).padStart(2, '0');
      return {
        sync() {
          dots.forEach((d, i) => {
            d.classList.toggle('is-active', i === index);
            if (i === index) d.setAttribute('aria-current', 'true');
            else d.removeAttribute('aria-current');
          });
          count.textContent = `${pad(index + 1)} / ${pad(n)}`;
        },
        restartProgress() {
          // Re-trigger the CSS progress animation on the active dot.
          const fill = dots[index].querySelector('.hs-dot-fill');
          fill.style.animation = 'none';
          void fill.offsetWidth; // eslint-disable-line no-void
          fill.style.animation = '';
        },
        label() {
          prev.setAttribute('aria-label', tr(lang, 'Previous slide'));
          next.setAttribute('aria-label', tr(lang, 'Next slide'));
          dots.forEach((d, i) => d.setAttribute('aria-label', tr(lang, 'Go to slide %1', i + 1)));
          const userPaused = pausedBy.has('user');
          pauseBtn.innerHTML = userPaused ? ICON.play : ICON.pause;
          pauseBtn.setAttribute('aria-label', tr(lang, userPaused ? 'Play slideshow' : 'Pause slideshow'));
        }
      };
    }

    // ----- input -----
    function on(target, type, fn, options) {
      target.addEventListener(type, fn, options);
      cleanups.push(() => target.removeEventListener(type, fn, options));
    }

    if (!o.preview && n > 1) {
      on(root, 'pointerenter', (e) => { if (e.pointerType === 'mouse') pause('hover'); });
      on(root, 'pointerleave', (e) => { if (e.pointerType === 'mouse') resume('hover'); });
      on(root, 'focusin', () => pause('focus'));
      on(root, 'focusout', (e) => { if (!root.contains(e.relatedTarget)) resume('focus'); });
      on(document, 'visibilitychange', () => (document.hidden ? pause('hidden') : resume('hidden')));

      // Swipe. touch-action: pan-y (CSS) leaves vertical scrolling to the
      // browser and sends horizontal moves here.
      let start = null;
      const resumeTouchLater = () => {
        clearTimeout(touchTimer);
        touchTimer = setTimeout(() => resume('touch'), TOUCH_RESUME_MS);
      };
      on(viewport, 'pointerdown', (e) => {
        if (e.pointerType === 'mouse') return;
        start = { x: e.clientX, y: e.clientY };
        clearTimeout(touchTimer);
        pause('touch');
      });
      on(viewport, 'pointerup', (e) => {
        if (!start) return;
        const dx = e.clientX - start.x;
        const dy = e.clientY - start.y;
        start = null;
        resumeTouchLater();
        if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < Math.abs(dy) * 1.2) return;
        const forward = root.dir === 'rtl' ? dx > 0 : dx < 0;
        if (forward) go(index + 1, 1);
        else go(index - 1, -1);
      });
      on(viewport, 'pointercancel', () => {
        start = null;
        resumeTouchLater();
      });

      on(root, 'keydown', (e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        const forward = (e.key === 'ArrowRight') !== (root.dir === 'rtl');
        e.preventDefault();
        if (forward) go(index + 1, 1);
        else go(index - 1, -1);
      });

      if ('IntersectionObserver' in window) {
        const io = new IntersectionObserver((entries) => {
          const visible = entries[0].isIntersecting;
          if (visible) {
            resume('offscreen');
            playVideo(slideEls[index]);
          } else {
            pause('offscreen');
            pauseVideo(slideEls[index]);
          }
        }, { threshold: 0.15 });
        io.observe(root);
        cleanups.push(() => io.disconnect());
      }
    }

    // Gentle 3D tilt of the render image, for mouse users.
    if (!reduceMotion && mq('(hover: hover) and (pointer: fine)')) {
      let raf = 0;
      let last = null;
      on(root, 'pointermove', (e) => {
        last = e;
        if (raf) return;
        raf = requestAnimationFrame(() => {
          raf = 0;
          const rect = root.getBoundingClientRect();
          const x = (last.clientX - rect.left) / rect.width - 0.5;
          const y = (last.clientY - rect.top) / rect.height - 0.5;
          root.style.setProperty('--hs-ry', `${(x * 10).toFixed(2)}deg`);
          root.style.setProperty('--hs-rx', `${(-y * 8).toFixed(2)}deg`);
        });
      });
      on(root, 'pointerleave', () => {
        root.style.setProperty('--hs-ry', '0deg');
        root.style.setProperty('--hs-rx', '0deg');
      });
    }

    // ----- start -----
    slideEls.forEach((s, i) => { if (i) s.setAttribute('aria-hidden', 'true'); });
    container.replaceChildren(root);
    applyLang();
    syncPaused();
    if (controls) controls.sync();
    playVideo(slideEls[0]);
    if (n > 1) {
      // The second slide loads once the page has finished loading.
      const preloadSecond = () => loadMedia(slideEls[1]);
      if (document.readyState === 'complete') setTimeout(preloadSecond, 300);
      else on(window, 'load', () => setTimeout(preloadSecond, 300), { once: true });
    }
    restartTimer();

    return {
      root,
      go: (i) => go(i, i > index ? 1 : -1),
      next: () => go(index + 1, 1),
      prev: () => go(index - 1, -1),
      setLang: (l) => update(null, l),
      update,
      destroy() {
        clearTimeout(timer);
        clearTimeout(touchTimer);
        finishRunning();
        cleanups.forEach((fn) => fn());
        slideEls.forEach(pauseVideo);
        root.remove();
      }
    };
  }

  // ---------- Admin live preview ----------
  // Rebuilds the media only when it changes, so typing doesn't restart a video.
  function preview(container) {
    let ctl = null;
    let key = '';
    return {
      render(slide, opts) {
        const o = opts || {};
        const r = resolve(slide, o.lang || 'en');
        const k = [r.image, r.video, r.videoMobile, !!o.mobile].join('|');
        if (!ctl || k !== key) {
          if (ctl) ctl.destroy();
          ctl = createSlider(container, { settings: { autoplay: false }, slides: [slide] }, {
            lang: o.lang || 'en',
            preview: true,
            mobile: !!o.mobile
          });
          key = k;
        } else {
          ctl.update([slide], o.lang || 'en');
        }
      },
      destroy() {
        if (ctl) ctl.destroy();
        ctl = null;
        key = '';
      }
    };
  }

  // ---------- Homepage ----------
  function currentLang() {
    const saved = localStorage.getItem('tablo_lang');
    return saved === 'ku' || saved === 'ar' ? saved : 'en';
  }

  function mountHomepage() {
    const hero = document.getElementById('hero');
    const mountEl = document.getElementById('heroSlider');
    const dataEl = document.getElementById('heroData');
    if (!hero || !mountEl || !dataEl) return;
    let data = null;
    try {
      data = JSON.parse(dataEl.textContent);
    } catch (e) {
      data = null;
    }
    if (!data || !Array.isArray(data.slides) || !data.slides.length) {
      hero.dataset.heroMode = 'static';
      return;
    }
    try {
      const ctl = createSlider(mountEl, data, { lang: currentLang() });
      document.addEventListener('tablo:lang', (e) => ctl.setLang(e.detail));
      if (data.preview) {
        const ribbon = el('div', 'hs-preview-ribbon');
        ribbon.setAttribute('data-i18n-skip', '');
        ribbon.textContent = 'Preview: only signed-in staff can see this page';
        hero.appendChild(ribbon);
      }
    } catch (err) {
      // Never leave visitors with an empty hero.
      hero.dataset.heroMode = 'static';
      mountEl.replaceChildren();
      if (window.console) console.error(err);
    }
  }

  window.TabloHero = { preview, resolve, formatPrice };
  mountHomepage();
})();
