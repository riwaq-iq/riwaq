/* v130: guest account registry, history, and deleted-account invalidation. */
(() => {
  'use strict';
  if (new URLSearchParams(location.search).get('preview') === '1') return;
  const ID_KEY = 'riwaq-guest-id', FIRST_KEY = 'riwaq-guest-first-seen';
  const SENT_KEY = 'riwaq-guest-sent', PREF_KEY = 'riwaq-study-preferences';
  const THROTTLE = 30 * 60 * 1000;
  let running = false;

  const read = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const write = (k, v) => { try { localStorage.setItem(k, v); } catch { /* تجاهل */ } };
  function newId() {
    if (crypto?.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      return (c === 'x' ? r : (r & 3) | 8).toString(16);
    });
  }
  function guestId() {
    let id = read(ID_KEY);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id || '')) {
      id = newId();
      write(ID_KEY, id);
    }
    return id;
  }
  function prefs() {
    try { return JSON.parse(read(PREF_KEY) || 'null') || {}; } catch { return {}; }
  }
  // أول ظهور: للزائر القديم نستخدم تاريخ حفظ مساره الدراسي، وللجديد الآن.
  function firstSeen(p) {
    let v = read(FIRST_KEY);
    if (!v) {
      const old = p.saved_at && !Number.isNaN(Date.parse(p.saved_at)) ? p.saved_at : null;
      v = new Date(Math.min(Date.now(), old ? Date.parse(old) : Date.now())).toISOString();
      write(FIRST_KEY, v);
    }
    return v;
  }

  async function touch(force) {
    if (running) return { ok: false, reason: 'busy' };
    if (navigator.onLine === false) return { ok: false, reason: 'offline' };
    const db = window.RiwaqDb?.get?.();
    if (!db) return { ok: false, reason: 'no-client' };
    running = true;
    try {
      try {
        const { data } = await db.auth.getSession();
        const user = data?.session?.user;
        if (user && !user.is_anonymous) return { ok: true, reason: 'real-account' };
      } catch { /* نكمل كزائر */ }
      const p = prefs();
      const complete = String(p.name || '').trim().length >= 2 && p.department_id && p.stage_id &&
        p.group_id && ['morning', 'evening'].includes(p.shift);
      if (!complete) return { ok: false, reason: 'incomplete' }; // لا نسجّل زائراً بلا اسم ومسار
      const payload = {
        name: p.name, university_id: p.university_id, department_id: p.department_id,
        department_name: p.department_name, stage_id: p.stage_id, stage_name: p.stage_name,
        group_id: p.group_id, group_code: p.group_code, shift: p.shift, first_seen: firstSeen(p),
      };
      const page = location.pathname.split('/').pop() || 'index.html';
      const sig = JSON.stringify({ payload, page });
      let last = {};
      try { last = JSON.parse(read(SENT_KEY) || '{}'); } catch { /* تجاهل */ }
      if (!force && last.sig === sig && Date.now() - (last.t || 0) < THROTTLE) return { ok: true, reason: 'recent' };
      const submittedId = guestId();
      const { data: canonical, error } = await db.rpc('riwaq_guest_touch_v129',
        { p_guest_id: submittedId, p_prefs: payload, p_page: page });
      // A null result for a complete profile means this browser ID was deleted/tombstoned.
      if (!error && canonical === null) {
        try { localStorage.removeItem(ID_KEY); localStorage.removeItem(FIRST_KEY); localStorage.removeItem(SENT_KEY); localStorage.removeItem(PREF_KEY); } catch {}
        if (!location.pathname.toLowerCase().endsWith('/study-setup.html') && !location.pathname.toLowerCase().endsWith('study-setup.html')) location.replace('study-setup.html?account-reset=1');
        return { ok: false, reason: 'deleted-account-reset' };
      }
      if (!error && typeof canonical === 'string' && /^[0-9a-f-]{36}$/i.test(canonical)) write(ID_KEY, canonical);
      if (error) {
        console.warn('[Riwaq] guest sync failed:', error.message);
        return { ok: false, reason: error.message };
      }
      write(SENT_KEY, JSON.stringify({ sig, t: Date.now() }));
      return { ok: true, reason: 'sent' };
    } catch (e) {
      console.warn('[Riwaq] guest sync error:', e?.message || e);
      return { ok: false, reason: String(e?.message || e) };
    } finally { running = false; }
  }

  try { navigator.storage?.persist?.(); } catch { /* تجاهل */ } // يقلل حذف Safari للبيانات
  window.RiwaqGuests = { touch: () => touch(true), id: guestId, reset: () => { try { localStorage.removeItem(ID_KEY); localStorage.removeItem(FIRST_KEY); localStorage.removeItem(SENT_KEY); localStorage.removeItem(PREF_KEY); } catch {} } };
  const soft = () => touch(false).catch(() => {});
  window.addEventListener('load', () => setTimeout(soft, 800), { once: true });
  window.addEventListener('online', () => setTimeout(() => touch(true).catch(() => {}), 500)); // رجع النت
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') soft(); });
})();
