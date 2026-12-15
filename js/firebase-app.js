/**
 * Optional Firebase: Firestore roles + backup mirror.
 * Loads only when TRELLICA_FIREBASE.projectId is set.
 *
 * Collections:
 *   roles/{email}  → { email, role, displayName, updatedAt, updatedBy }
 *   users/{email}  → profile + backup subcollection
 */
const TrellicaFirebase = (() => {
  let app = null;
  let db = null;
  let ready = false;

  function isConfigured() {
    const c = window.TRELLICA_FIREBASE || {};
    return !!(c.projectId && c.apiKey && c.appId);
  }

  async function init() {
    if (!isConfigured()) {
      console.info('Firebase not configured — roles use local IndexedDB only');
      return false;
    }
    if (ready) return true;
    try {
      const { initializeApp } = await import('https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js');
      const {
        getFirestore,
        doc,
        setDoc,
        getDoc,
        getDocs,
        onSnapshot,
        collection
      } = await import('https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js');

      app = initializeApp(window.TRELLICA_FIREBASE);
      db = getFirestore(app);
      ready = true;
      window.__fb = {
        app,
        db,
        doc,
        setDoc,
        getDoc,
        getDocs,
        onSnapshot,
        collection
      };
      console.info('Firebase ready (roles + backup)');
      return true;
    } catch (e) {
      console.warn('Firebase init failed', e);
      return false;
    }
  }

  function emailKey(email) {
    return String(email || '')
      .trim()
      .toLowerCase()
      .replace(/\//g, '_');
  }

  async function getUserRole(email) {
    if (!ready) await init();
    if (!ready || !email) return null;
    const { doc, getDoc } = window.__fb;
    const key = emailKey(email);
    const snap = await getDoc(doc(db, 'roles', key));
    if (snap.exists()) {
      const data = snap.data();
      return data.role || null;
    }
    return null;
  }

  async function setUserRole(email, role, updatedBy) {
    if (!ready) await init();
    if (!ready) throw new Error('Firebase not configured');
    const { doc, setDoc } = window.__fb;
    const key = emailKey(email);
    const payload = {
      email: String(email).toLowerCase().trim(),
      role,
      updatedAt: new Date().toISOString(),
      updatedBy: updatedBy || ''
    };
    await setDoc(doc(db, 'roles', key), payload, { merge: true });
    // Mirror onto users profile
    await setDoc(
      doc(db, 'users', key),
      { email: payload.email, role, updatedAt: payload.updatedAt },
      { merge: true }
    );
    return payload;
  }

  async function listRoles() {
    if (!ready) await init();
    if (!ready) return [];
    const { collection, getDocs } = window.__fb;
    const snap = await getDocs(collection(db, 'roles'));
    const out = [];
    snap.forEach((d) => {
      const data = d.data();
      if (data && data.email) out.push(data);
    });
    return out;
  }

  async function ensureUserProfile(profile) {
    if (!ready) await init();
    if (!ready || !profile || !profile.email) return false;
    const { doc, setDoc, getDoc } = window.__fb;
    const key = emailKey(profile.email);
    const ref = doc(db, 'users', key);
    const existing = await getDoc(ref);
    const base = {
      email: String(profile.email).toLowerCase().trim(),
      role: profile.role || 'instructor',
      displayName: profile.displayName || '',
      picture: profile.picture || '',
      lastLoginAt: new Date().toISOString()
    };
    if (!existing.exists()) {
      base.createdAt = new Date().toISOString();
    }
    await setDoc(ref, base, { merge: true });

    // Keep roles collection in sync (do not overwrite student domain)
    const email = base.email;
    if (email.endsWith('@student.laverdad.edu.ph')) {
      await setDoc(
        doc(db, 'roles', key),
        {
          email,
          role: 'student',
          updatedAt: base.lastLoginAt,
          updatedBy: 'system-auto'
        },
        { merge: true }
      );
    } else if (profile.role) {
      const roleSnap = await getDoc(doc(db, 'roles', key));
      if (!roleSnap.exists()) {
        await setDoc(
          doc(db, 'roles', key),
          {
            email,
            role: profile.role,
            updatedAt: base.lastLoginAt,
            updatedBy: 'system-login'
          },
          { merge: true }
        );
      }
    }
    return true;
  }

  async function pushBackup(uidOrEmail, payload) {
    if (!ready) await init();
    if (!ready) throw new Error('Firebase not ready');
    const { doc, setDoc } = window.__fb;
    const key = emailKey(uidOrEmail);
    await setDoc(
      doc(db, 'users', key, 'backup', 'latest'),
      {
        updatedAt: new Date().toISOString(),
        build: (window.TRELLICA_BUILD || {}).label || '',
        data: payload
      },
      { merge: true }
    );
  }

  async function pullBackup(uidOrEmail) {
    if (!ready) await init();
    if (!ready) return null;
    const { doc, getDoc } = window.__fb;
    const snap = await getDoc(doc(db, 'users', emailKey(uidOrEmail), 'backup', 'latest'));
    return snap.exists() ? snap.data() : null;
  }

  return {
    init,
    isConfigured,
    getUserRole,
    setUserRole,
    listRoles,
    ensureUserProfile,
    pushBackup,
    pullBackup,
    get ready() {
      return ready;
    }
  };
})();
window.TrellicaFirebase = TrellicaFirebase;
