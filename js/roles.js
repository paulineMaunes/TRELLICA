/**
 * TRELLICA roles — Firebase-backed (with local fallback)
 * Roles: superadmin | program_head | instructor | student
 * Domains: @laverdad.edu.ph and @student.laverdad.edu.ph only
 * All @student.laverdad.edu.ph → student automatically
 */
const Roles = (() => {
  const SUPERADMIN = 'joanepauline.maunes@laverdad.edu.ph';

  const ROLE = {
    SUPERADMIN: 'superadmin',
    PROGRAM_HEAD: 'program_head',
    INSTRUCTOR: 'instructor',
    STUDENT: 'student'
  };

  const ROLE_LABELS = {
    superadmin: 'Super Admin',
    program_head: 'Program Head',
    instructor: 'Instructor',
    student: 'Student'
  };

  const DEFAULT_DOMAINS = ['student.laverdad.edu.ph', 'laverdad.edu.ph'];

  /** Built-in seed roles */
  const BUILTIN = {
    'joanepauline.maunes@laverdad.edu.ph': ROLE.SUPERADMIN
  };

  /** Explicit test accounts outside domain (student simulation only) */
  const TEST_ACCOUNTS = {
    'maunes.pauline@gmail.com': ROLE.STUDENT
  };

  function norm(email) {
    return String(email || '').trim().toLowerCase();
  }

  function domainOf(email) {
    const e = norm(email);
    const i = e.lastIndexOf('@');
    return i >= 0 ? e.slice(i + 1) : '';
  }

  function isDomainAllowed(email) {
    const d = domainOf(email);
    return DEFAULT_DOMAINS.some((x) => d === x || d.endsWith('.' + x));
  }

  /** Only institutional domains — no external / Gmail accounts */
  function isAllowedEmail(email) {
    const e = norm(email);
    if (!e || !e.includes('@')) return false;
    if (TEST_ACCOUNTS[e]) return true;
    return isDomainAllowed(e);
  }

  function labelOf(role) {
    return ROLE_LABELS[role] || role || '—';
  }

  function isStaff(role) {
    return (
      role === ROLE.SUPERADMIN ||
      role === ROLE.PROGRAM_HEAD ||
      role === ROLE.INSTRUCTOR
    );
  }

  function canManageRoles(role) {
    return role === ROLE.SUPERADMIN || role === ROLE.PROGRAM_HEAD;
  }

  /**
   * Default role from email domain (no Firestore yet)
   * student.* → student; laverdad.edu.ph → instructor unless built-in
   */
  function roleOfSync(email) {
    const e = norm(email);
    if (!e) return null;
    if (TEST_ACCOUNTS[e]) return TEST_ACCOUNTS[e];
    if (BUILTIN[e]) return BUILTIN[e];
    if (!isDomainAllowed(e)) return null;
    if (e.endsWith('@student.laverdad.edu.ph')) return ROLE.STUDENT;
    if (e.endsWith('@laverdad.edu.ph')) return ROLE.INSTRUCTOR;
    return null;
  }

  async function localMembersMap() {
    const map = { ...BUILTIN };
    try {
      if (window.BCDB && BCDB.getAll) {
        const settings = await BCDB.getAll('settings');
        const s = settings.find((x) => x.key === 'app') || settings[0];
        if (s && Array.isArray(s.members)) {
          s.members.forEach((m) => {
            if (m.email && m.role) map[norm(m.email)] = m.role;
          });
        }
      }
    } catch (_) {}
    map[SUPERADMIN] = ROLE.SUPERADMIN;
    return map;
  }

  async function firebaseRole(email) {
    const e = norm(email);
    if (!e) return null;
    try {
      if (window.TrellicaFirebase && TrellicaFirebase.getUserRole) {
        return await TrellicaFirebase.getUserRole(e);
      }
    } catch (err) {
      console.warn('[Roles] Firebase getUserRole', err);
    }
    return null;
  }

  /**
   * Resolve role: domain student always student;
   * else Firebase roles/{email} → local members → domain default
   */
  async function roleOf(email) {
    const e = norm(email);
    if (!e) return null;
    // Hard rules first — cannot be overridden by Firestore or local members
    if (TEST_ACCOUNTS[e]) return TEST_ACCOUNTS[e];
    if (e.endsWith('@student.laverdad.edu.ph')) return ROLE.STUDENT;
    if (BUILTIN[e]) return BUILTIN[e];
    if (!isDomainAllowed(e)) return null;

    const fromFb = await firebaseRole(e);
    // Never promote student-domain or test accounts (already returned)
    if (fromFb && fromFb !== ROLE.STUDENT) {
      // staff roles from cloud OK for @laverdad.edu.ph
      return fromFb;
    }
    if (fromFb) return fromFb;

    try {
      const map = await localMembersMap();
      if (map[e] && map[e] !== ROLE.STUDENT) return map[e];
      if (map[e]) return map[e];
    } catch (_) {}

    return roleOfSync(e);
  }

  async function getMembersMap() {
    const map = await localMembersMap();
    try {
      if (window.TrellicaFirebase && TrellicaFirebase.listRoles) {
        const remote = await TrellicaFirebase.listRoles();
        (remote || []).forEach((r) => {
          if (r.email && r.role) map[norm(r.email)] = r.role;
        });
      }
    } catch (_) {}
    map[SUPERADMIN] = ROLE.SUPERADMIN;
    return map;
  }

  async function persistLocalMember(email, role) {
    const e = norm(email);
    if (!window.BCDB || !BCDB.getAll) return;
    const settings = await BCDB.getAll('settings');
    let s = settings.find((x) => x.key === 'app') || settings[0];
    if (!s) s = { id: 1, key: 'app' };
    if (!Array.isArray(s.members)) s.members = [];
    const i = s.members.findIndex((m) => norm(m.email) === e);
    if (i >= 0) s.members[i] = { email: e, role };
    else s.members.push({ email: e, role });
    await BCDB.put('settings', s);
  }

  /**
   * Assign role (Super Admin / Program Head).
   * Cannot change student-domain users away from student.
   * Cannot demote the built-in superadmin.
   */
  async function addMember(email, role, actorEmail) {
    const e = norm(email);
    if (!e) throw new Error('Email required');
    if (!isAllowedEmail(e)) {
      throw new Error('Only @laverdad.edu.ph and @student.laverdad.edu.ph are allowed');
    }
    if (e.endsWith('@student.laverdad.edu.ph') && role !== ROLE.STUDENT) {
      throw new Error('@student.laverdad.edu.ph accounts are always Student');
    }
    const allowed = [ROLE.PROGRAM_HEAD, ROLE.INSTRUCTOR, ROLE.STUDENT, ROLE.SUPERADMIN];
    if (!allowed.includes(role)) throw new Error('Invalid role');
    if (e === SUPERADMIN && role !== ROLE.SUPERADMIN) {
      throw new Error('Cannot change the primary Super Admin');
    }

    await persistLocalMember(e, role);

    try {
      if (window.TrellicaFirebase && TrellicaFirebase.setUserRole) {
        await TrellicaFirebase.setUserRole(e, role, actorEmail || '');
      }
    } catch (err) {
      console.warn('[Roles] Firebase setUserRole failed (local still saved)', err);
    }

    return getMembersMap();
  }

  async function removeMember(email) {
    const e = norm(email);
    if (e === SUPERADMIN) throw new Error('Cannot remove Super Admin');
    if (!window.BCDB) return [];
    const settings = await BCDB.getAll('settings');
    let s = settings.find((x) => x.key === 'app') || settings[0];
    if (!s || !Array.isArray(s.members)) return [];
    s.members = s.members.filter((m) => norm(m.email) !== e);
    await BCDB.put('settings', s);
    try {
      if (window.TrellicaFirebase && TrellicaFirebase.setUserRole) {
        // Reset to domain default
        const fallback = roleOfSync(e);
        await TrellicaFirebase.setUserRole(e, fallback || ROLE.INSTRUCTOR, '');
      }
    } catch (_) {}
    return getMembersMap();
  }

  /** Ensure Firestore profile exists after login */
  async function ensureCloudProfile(session) {
    if (!session || !session.email) return;
    const e = norm(session.email);
    if (!isAllowedEmail(e)) return;
    const role = session.role || (await roleOf(e));
    try {
      if (window.TrellicaFirebase && TrellicaFirebase.ensureUserProfile) {
        await TrellicaFirebase.ensureUserProfile({
          email: e,
          role,
          displayName: session.name || e,
          picture: session.picture || ''
        });
      }
    } catch (err) {
      console.warn('[Roles] ensureCloudProfile', err);
    }
  }

  return {
    SUPERADMIN,
    ROLE,
    ROLE_LABELS,
    DEFAULT_DOMAINS,
    norm,
    domainOf,
    isAllowedEmail,
    isDomainAllowed,
    roleOf,
    roleOfSync,
    isStaff,
    canManageRoles,
    labelOf,
    getMembersMap,
    addMember,
    removeMember,
    ensureCloudProfile
  };
})();
window.Roles = Roles;
