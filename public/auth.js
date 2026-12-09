/* ===== TABLO — customer account logic (login / signup / profile) =====
   Runs on every public page (updates the header Account icon) and does the
   heavier lifting only on the pages that have the relevant forms/elements. */
(function () {
  function $(id) { return document.getElementById(id); }

  function t(str) {
    const lang = localStorage.getItem('tablo_lang');
    const dict = window.TABLO_I18N && window.TABLO_I18N[lang];
    return (dict && dict[str]) || str;
  }

  function showBox(el, text) {
    if (!el) return;
    if (text) el.textContent = t(text);
    el.style.display = 'block';
  }
  function hideBox(el) { if (el) el.style.display = 'none'; }

  // ---------- Header "Account" icon: routes to login or profile ----------
  async function updateAccountLink() {
    const link = $('accountLink');
    if (!link) return;
    try {
      const res = await fetch('/api/auth/session');
      const data = await res.json();
      link.href = data.loggedIn ? 'profile.html' : 'login.html';
    } catch {
      // API unreachable (e.g. static file preview) — leave default target.
    }
  }

  // ---------- Login page ----------
  function initLoginForm() {
    const form = $('loginForm');
    if (!form) return;
    const errEl = $('formError');
    const spinner = $('loginSpinner');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      hideBox(errEl);
      if (spinner) spinner.style.display = 'inline-block';
      try {
        const fd = new FormData(form);
        const { data } = await window.tabloApi.post('/api/auth/login', {
          json: { email: fd.get('email'), password: fd.get('password') }
        });
        if (data.ok) window.location.href = 'profile.html';
        else showBox(errEl, data.error || 'Login failed');
      } finally {
        if (spinner) spinner.style.display = 'none';
      }
    });
  }

  // ---------- Signup page ----------
  function initSignupForm() {
    const form = $('signupForm');
    if (!form) return;
    const errEl = $('formError');
    const spinner = $('signupSpinner');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      hideBox(errEl);
      const fd = new FormData(form);
      if (fd.get('password') !== fd.get('confirmPassword')) {
        showBox(errEl, 'Passwords do not match');
        return;
      }
      if (spinner) spinner.style.display = 'inline-block';
      try {
        const { data } = await window.tabloApi.post('/api/auth/signup', {
          json: {
            name: fd.get('name'),
            email: fd.get('email'),
            phone: fd.get('phone'),
            whatsapp: fd.get('whatsapp'),
            age: fd.get('age'),
            gender: fd.get('gender'),
            password: fd.get('password')
          }
        });
        if (data.ok) window.location.href = 'profile.html';
        else showBox(errEl, data.error || 'Could not create account');
      } finally {
        if (spinner) spinner.style.display = 'none';
      }
    });
  }

  // ---------- Profile page ----------
  async function initProfilePage() {
    const wrap = $('profileWrap');
    if (!wrap) return;

    const res = await fetch('/api/auth/session');
    const data = await res.json();
    if (!data.loggedIn) {
      window.location.href = 'login.html';
      return;
    }
    wrap.style.display = 'block';
    fillProfile(data.user);

    const profileForm = $('profileForm');
    profileForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      hideBox($('profileSuccess'));
      hideBox($('profileError'));
      const fd = new FormData(profileForm);
      const { data: result } = await window.tabloApi.put('/api/auth/profile', {
        json: {
          name: fd.get('name'),
          phone: fd.get('phone'),
          whatsapp: fd.get('whatsapp'),
          age: fd.get('age'),
          gender: fd.get('gender')
        }
      });
      if (result.ok) { fillProfile(result.user); showBox($('profileSuccess')); }
      else showBox($('profileError'), result.error || 'Could not update profile');
    });

    const passwordForm = $('passwordForm');
    passwordForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      hideBox($('passwordSuccess'));
      hideBox($('passwordError'));
      const fd = new FormData(passwordForm);
      const { data: result } = await window.tabloApi.put('/api/auth/password', {
        json: { currentPassword: fd.get('currentPassword'), newPassword: fd.get('newPassword') }
      });
      if (result.ok) { passwordForm.reset(); showBox($('passwordSuccess')); }
      else showBox($('passwordError'), result.error || 'Could not update password');
    });

    $('logoutBtn').addEventListener('click', async () => {
      await window.tabloApi.post('/api/auth/logout');
      window.location.href = 'index.html';
    });
  }

  function fillProfile(user) {
    $('profileName').textContent = user.name;
    $('profileEmail').textContent = user.email;
    $('profileInitial').textContent = (user.name || '?').trim().charAt(0).toUpperCase();
    const form = $('profileForm');
    form.elements.name.value = user.name || '';
    form.elements.phone.value = user.phone || '';
    form.elements.whatsapp.value = user.whatsapp || '';
    form.elements.age.value = user.age || '';
    form.elements.gender.value = user.gender || '';
  }

  document.addEventListener('DOMContentLoaded', () => {
    updateAccountLink();
    initLoginForm();
    initSignupForm();
    initProfilePage();
  });
})();
