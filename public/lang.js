/* ===== TABLO — language switching engine =====
   Works by caching each text node / attribute's ORIGINAL English value the
   first time it's seen, then looking that original up in TABLO_I18N[lang]
   to decide what to display. Because the lookup always goes back to the
   cached original (never to whatever is currently on screen), switching
   en -> ku -> ar -> en repeatedly is always correct.

   Content added later by script.js (admin-posted listings) or admin.js
   (the admin dashboard's own dynamic lists) is only touched if the page is
   re-translated after that content appears — see the targeted re-translate
   hook wired into script.js's search-tab switcher. Everything else added
   dynamically simply keeps whatever language it was entered in, which is
   the desired behaviour since that content doesn't have a translation. */
(function () {
  const STORAGE_KEY = 'tablo_lang';
  const RTL_LANGS = ['ku', 'ar'];
  const LANG_NAMES = { en: 'EN', ku: 'KU', ar: 'AR' };

  // First visit to the public site: start in Kurdish (most visitors are in
  // Kurdistan). Saved here, before the other scripts load, so script.js,
  // hero-slider.js and auth.js all read the same language. The admin panel
  // keeps its own default.
  try {
    if (!localStorage.getItem(STORAGE_KEY) && !/tabloadmin/.test(location.pathname)) {
      localStorage.setItem(STORAGE_KEY, 'ku');
    }
  } catch (e) { /* storage blocked: falls back to English */ }

  const originalText = new WeakMap();
  const originalAttr = new WeakMap(); // element -> { placeholder, 'aria-label', title }

  function getLang() {
    const saved = localStorage.getItem(STORAGE_KEY);
    return (saved === 'ku' || saved === 'ar') ? saved : 'en';
  }

  function setLang(lang) {
    localStorage.setItem(STORAGE_KEY, lang);
    applyLanguage(lang);
    updateSwitcherUI(lang);
    // Lets script.js re-render listings (their text is stored per language).
    document.dispatchEvent(new CustomEvent('tablo:lang', { detail: lang }));
  }

  function translateTextNode(node, lang) {
    if (!originalText.has(node)) originalText.set(node, node.textContent);
    const orig = originalText.get(node);
    const trimmed = orig.trim();
    if (!trimmed) return;
    if (lang === 'en') { node.textContent = orig; return; }
    const dict = window.TABLO_I18N && window.TABLO_I18N[lang];
    const translation = dict && dict[trimmed];
    if (translation) node.textContent = orig.replace(trimmed, translation);
  }

  function translateAttr(el, attr, lang) {
    if (!el.hasAttribute(attr)) return;
    if (!originalAttr.has(el)) originalAttr.set(el, {});
    const cache = originalAttr.get(el);
    // A script may have set a new English value since we last translated it.
    const current = el.getAttribute(attr);
    if (!(attr in cache) || current !== cache['set:' + attr]) cache[attr] = current;
    const orig = cache[attr];
    const trimmed = orig.trim();
    let next = orig;
    if (trimmed && lang !== 'en') {
      const dict = window.TABLO_I18N && window.TABLO_I18N[lang];
      const translation = dict && dict[trimmed];
      if (translation) next = orig.replace(trimmed, translation);
    }
    el.setAttribute(attr, next);
    cache['set:' + attr] = next;
  }

  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'SVG', 'PATH']);

  function translatePage(lang) {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parentTag = node.parentElement && node.parentElement.tagName;
        if (parentTag && SKIP_TAGS.has(parentTag)) return NodeFilter.FILTER_REJECT;
        if (node.parentElement && node.parentElement.closest('svg')) return NodeFilter.FILTER_REJECT;
        // Content that is already stored per language (e.g. hero slides).
        if (node.parentElement && node.parentElement.closest('[data-i18n-skip]')) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    const nodes = [];
    let n;
    while ((n = walker.nextNode())) nodes.push(n);
    nodes.forEach((node) => translateTextNode(node, lang));

    const attrTargets = (sel) => Array.from(document.querySelectorAll(sel)).filter((el) => !el.closest('[data-i18n-skip]'));
    attrTargets('[placeholder]').forEach((el) => translateAttr(el, 'placeholder', lang));
    attrTargets('[aria-label]').forEach((el) => translateAttr(el, 'aria-label', lang));
    attrTargets('[title]').forEach((el) => translateAttr(el, 'title', lang));
  }

  function applyLanguage(lang) {
    document.documentElement.lang = lang;
    document.documentElement.dir = RTL_LANGS.includes(lang) ? 'rtl' : 'ltr';
    translatePage(lang);
  }

  // ---------- Switcher UI ----------
  function buildSwitcher() {
    const wrap = document.createElement('div');
    wrap.className = 'lang-switch';
    ['en', 'ku', 'ar'].forEach((code) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'lang-btn';
      btn.dataset.lang = code;
      btn.textContent = LANG_NAMES[code];
      btn.addEventListener('click', () => setLang(code));
      wrap.appendChild(btn);
    });
    return wrap;
  }

  function updateSwitcherUI(lang) {
    document.querySelectorAll('.lang-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.lang === lang);
    });
  }

  function mountSwitcher() {
    // Admin panel: mount on the login card and the topbar.
    const loginCard = document.querySelector('.login-card');
    const topbar = document.querySelector('.topbar');
    if (loginCard || topbar) {
      if (loginCard) loginCard.insertBefore(buildSwitcher(), loginCard.firstChild);
      if (topbar) {
        const newBtn = document.getElementById('newBtn');
        const sw = buildSwitcher();
        if (newBtn) topbar.insertBefore(sw, newBtn); else topbar.appendChild(sw);
      }
      return;
    }
    // Public pages: mount in the header nav actions.
    const navActions = document.querySelector('.nav-actions');
    if (navActions) navActions.insertBefore(buildSwitcher(), navActions.firstChild);
  }

  document.addEventListener('DOMContentLoaded', () => {
    mountSwitcher();
    const lang = getLang();
    applyLanguage(lang);
    updateSwitcherUI(lang);
  });

  // Exposed so script.js can re-translate the small bit of dynamic text it
  // sets directly (the search-tab field labels/options), which would
  // otherwise stay in English after a tab switch.
  window.tabloTranslate = () => applyLanguage(getLang());
})();
