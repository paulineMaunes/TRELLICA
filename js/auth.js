/**
 * TRELLICA Auth — Google sign-in, domain allow-list, explicit session binding
 * Session is NEVER restored across full page loads (always land on login).
 */
const Auth = (() => {
  const STORAGE_KEY = 'trellica_session_v1';
  const LEGACY_KEYS = ['beepcheck_user', 'trellica_user', 'trellica_session'];
  let user = null;

  function getClientId() {
    return window.BEEPCHECK_GOOGLE_CLIENT_ID || window.TRELLICA_GOOGLE_CLIENT_ID || '';
  }

  function clearAllSessions() {
    user = null;
    try {
      localStorage.removeItem(STORAGE_KEY);
      LEGACY_KEYS.forEach((k) => localStorage.removeItem(k));
      sessionStorage.removeItem('trellica_drive_token');
      sessionStorage.removeItem('trellica_session_v1');
    } catch (_) {}
  }

  function saveUser(u) {
    user = u;
    try {
      if (u) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(u));
        // purge legacy so nothing can show the wrong person
        LEGACY_KEYS.forEach((k) => localStorage.removeItem(k));
      } else {
        clearAllSessions();
      }
    } catch (_) {}
  }

  function currentUser() {
    if (user) return user;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        user = JSON.parse(raw);
        return user;
      }
    } catch (_) {}
    return null;
  }

  function getUser() {
    return currentUser();
  }

  function showLogin() {
    document.getElementById('login-screen')?.classList.remove('hidden');
    const shell = document.getElementById('app-shell');
    if (shell) {
      shell.classList.add('hidden');
      shell.style.display = 'none';
    }
  }

  function showApp() {
    document.getElementById('login-screen')?.classList.add('hidden');
    const shell = document.getElementById('app-shell');
    if (shell) {
      shell.classList.remove('hidden');
      shell.style.display = 'contents';
    }
    updateUserChip();
  }

  function updateUserChip() {
    const u = currentUser();
    const chip = document.getElementById('user-chip');
    if (!chip) return;
    const img = chip.querySelector('img');
    const strong = chip.querySelector('strong');
    const span = chip.querySelector('.email');
    if (!u) {
      if (strong) strong.textContent = '—';
      if (span) span.textContent = '';
      if (img) img.style.display = 'none';
      return;
    }
    if (img) {
      if (u.picture) {
        img.src = u.picture;
        img.alt = u.name || u.email || '';
        img.style.display = 'block';
        img.style.width = '28px';
        img.style.height = '28px';
        img.style.borderRadius = '50%';
        img.style.objectFit = 'cover';
      } else {
        img.style.display = 'none';
      }
    }
    if (strong) strong.textContent = u.name || (u.email ? u.email.split('@')[0] : 'User');
    if (span) {
      span.textContent = u.email || (u.mode === 'offline' ? 'Local only' : '');
      span.title = (u.email || '') + (u.role ? ' · ' + u.role : '');
    }
  }

  function decodeJwt(token) {
    try {
      const payload = token.split('.')[1];
      const json = atob(payload.replace(/-/g, '+').replace(/_/g, '/'));
      return JSON.parse(json);
    } catch {
      return null;
    }
  }

  async function resolveRole(email) {
    const e = String(email || '').toLowerCase().trim();
    if (window.Roles) {
      try { return await Roles.roleOf(e); } catch (_) {
        if (Roles.roleOfSync) return Roles.roleOfSync(e);
      }
    }
    if (e.endsWith('@student.laverdad.edu.ph')) return 'student';
    if (e === 'joanepauline.maunes@laverdad.edu.ph') return 'superadmin';
    if (e.endsWith('@laverdad.edu.ph')) return 'instructor';
    return null;
  }

  async function isAllowedEmail(email) {
    if (window.Roles && Roles.isAllowedEmail) return Roles.isAllowedEmail(email);
    const e = String(email || '').toLowerCase();
    const d = e.split('@')[1] || '';
    return d === 'laverdad.edu.ph' || d === 'student.laverdad.edu.ph';
  }

  async function finishLogin(session) {
    // Always overwrite previous session completely
    clearAllSessions();
    saveUser(session);
    console.log('[Trellica auth] signed in as', session.email, 'role=', session.role);
    showApp();
    const errEl = document.getElementById('login-error');
    if (errEl) {
      errEl.style.color = 'var(--success, #059669)';
      errEl.textContent = 'Signed in as ' + session.email + ' (' + session.role + ')';
    }
    if (window.toast) toast('Signed in as ' + session.email + ' · ' + (session.role || ''), 'success');
    try { if (window.Roles && Roles.ensureCloudProfile) await Roles.ensureCloudProfile(session); } catch (_) {}
    if (window.App && App.onLogin) await App.onLogin();
  }

  async function handleCredential(response) {
    const errEl = document.getElementById('login-error');
    if (errEl) {
      errEl.textContent = '';
      errEl.style.color = '';
    }
    const payload = decodeJwt(response.credential);
    if (!payload || !payload.email) {
      if (errEl) errEl.textContent = 'Could not read Google account.';
      return;
    }
    const email = String(payload.email).toLowerCase().trim();
    if (!(await isAllowedEmail(email))) {
      if (errEl) {
        errEl.textContent =
          'Account not allowed: ' + email + '. Use @laverdad.edu.ph / @student.laverdad.edu.ph Only institutional domains are accepted.';
      }
      try {
        if (window.google?.accounts?.id) google.accounts.id.disableAutoSelect();
      } catch (_) {}
      return;
    }
    const role = await resolveRole(email);
    await finishLogin({
      email,
      name: payload.name || email.split('@')[0],
      picture: payload.picture || '',
      sub: payload.sub || ('google-' + email),
      mode: 'google',
      role,
      signedInAt: new Date().toISOString()
    });
  }

  function initGoogleButton() {
    const clientId = getClientId();
    const host = document.getElementById('google-btn-host');
    if (!host) return;

    // Always show account chooser helpers
    if (!clientId) {
      host.innerHTML = `
        <p class="text-muted" style="font-size:13px;margin-bottom:10px;text-align:left">
          Client ID missing — demo sign-in for testing only:
        </p>
        <button type="button" class="btn btn-primary w-full" data-demo="joanepauline.maunes@laverdad.edu.ph">Super Admin</button>
        <button type="button" class="btn btn-secondary w-full" style="margin-top:8px" data-demo="demo.head@laverdad.edu.ph">Program Head (demo)</button>
        <button type="button" class="btn btn-secondary w-full" style="margin-top:8px" data-demo="demo.teacher@laverdad.edu.ph">Instructor (demo)</button>
        <button type="button" class="btn btn-secondary w-full" style="margin-top:8px" data-demo="demo.student@student.laverdad.edu.ph">Student (demo school)</button>
        <button type="button" class="btn btn-secondary w-full" style="margin-top:8px" data-demo="maunes.pauline@gmail.com">Student test (gmail)</button>
      `;
      host.querySelectorAll('[data-demo]').forEach((btn) => {
        btn.addEventListener('click', () => demoLogin(btn.dataset.demo));
      });
      return;
    }

    if (!window.google?.accounts?.id) {
      host.innerHTML = '<p class="text-muted">Loading Google Sign-In…</p>';
      setTimeout(initGoogleButton, 400);
      return;
    }

    try {
      google.accounts.id.disableAutoSelect();
    } catch (_) {}

    google.accounts.id.initialize({
      client_id: clientId,
      callback: handleCredential,
      auto_select: false,
      cancel_on_tap_outside: true,
      context: 'signin',
      itp_support: true
    });
    host.innerHTML = '';
    google.accounts.id.renderButton(host, {
      theme: document.documentElement.getAttribute('data-theme') === 'dark' ? 'filled_black' : 'outline',
      size: 'large',
      width: 320,
      text: 'signin_with',
      shape: 'rectangular',
      logo_alignment: 'left'
    });
    // Explicit "choose account" note
    const note = document.createElement('p');
    note.className = 'text-muted';
    note.style.cssText = 'font-size:12px;margin-top:10px;text-align:center';
    note.textContent = 'Use “Choose account” if Google opens the wrong profile.';
    host.appendChild(note);
  }

  async function demoLogin(email) {
    email = String(email || '').trim().toLowerCase();
    const errEl = document.getElementById('login-error');
    if (!email) return false;
    if (!(await isAllowedEmail(email))) {
      if (errEl) errEl.textContent = 'Email not allowed: ' + email;
      return false;
    }
    const role = await resolveRole(email);
    await finishLogin({
      email,
      name: email.split('@')[0],
      picture: '',
      sub: 'demo-' + email,
      mode: 'google',
      role,
      signedInAt: new Date().toISOString()
    });
    return true;
  }

  function offlineContinue() {
    finishLogin({
      email: '',
      name: 'Offline user',
      picture: '',
      sub: 'offline',
      mode: 'offline',
      role: 'instructor',
      signedInAt: new Date().toISOString()
    });
  }

  function signOut() {
    clearAllSessions();
    try {
      if (window.google?.accounts?.id) google.accounts.id.disableAutoSelect();
    } catch (_) {}
    showLogin();
    initGoogleButton();
  }

  function forceLogout() {
    clearAllSessions();
    try {
      if (window.google?.accounts?.id) google.accounts.id.disableAutoSelect();
    } catch (_) {}
    showLogin();
    initGoogleButton();
  }

  function isGoogleUser() {
    const u = currentUser();
    if (!u) return false;
    if (u.mode === 'offline' || u.sub === 'offline') return false;
    return !!(u.email && String(u.email).includes('@'));
  }

  function isSignedIn() {
    return isGoogleUser();
  }

  function getRole() {
    const u = currentUser();
    return (u && u.role) || null;
  }

  return {
    bootstrap: forceLogout,
    currentUser,
    getUser,
    signOut,
    logout: signOut,
    initGoogleButton,
    offlineContinue,
    isGoogleUser,
    isSignedIn,
    forceLogout,
    demoLogin,
    allowedDomains: async () => ['student.laverdad.edu.ph', 'laverdad.edu.ph'],
    isAllowedEmail,
    DEFAULT_DOMAINS: ['student.laverdad.edu.ph', 'laverdad.edu.ph'],
    getRole,
    get CLIENT_ID() {
      return getClientId();
    },
    updateUserChip
  };
})();
window.Auth = Auth;
