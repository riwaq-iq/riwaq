/* v123: تسجيل الزائر (بدون حساب) في قاعدة البيانات، دون إنشاء جلسة دخول. */
(() => {
  'use strict';
  if (new URLSearchParams(location.search).get('preview') === '1') return;
  const ID_KEY = 'riwaq-guest-id', SENT_KEY = 'riwaq-guest-sent', PREF_KEY = 'riwaq-study-preferences';
  const THROTTLE = 30 * 60 * 1000;

  function newId() {
    if (crypto?.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      return (c === 'x' ? r : (r & 3) | 8).toString(16);
    });
  }
  function guestId() {
    try {
      let id = localStorage.getItem(ID_KEY);
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id || '')) {
        id = newId();
        localStorage.setItem(ID_KEY, id);
      }
      return id;
    } catch { return null; }
  }
  function prefs() {
    try { return JSON.parse(localStorage.getItem(PREF_KEY) || 'null') || {}; } catch { return {}; }
  }
  async function touch(force) {
    const db = window.RiwaqDb?.get?.();
    const id = guestId();
    if (!db || !id) return;
    try {
      const { data } = await db.auth.getSession();
      const user = data?.session?.user;
      if (user && !user.is_anonymous) return; // صاحب حساب حقيقي موجود أصلاً في Auth
    } catch { /* نكمل كزائر */ }
    const p = prefs();
    const payload = {
      name: p.name, university_id: p.university_id, department_id: p.department_id,
      department_name: p.department_name, stage_id: p.stage_id, stage_name: p.stage_name,
      group_id: p.group_id, group_code: p.group_code, shift: p.shift,
    };
    const sig = JSON.stringify(payload);
    let last = {};
    try { last = JSON.parse(localStorage.getItem(SENT_KEY) || '{}'); } catch { /* تجاهل */ }
    if (!force && last.sig === sig && Date.now() - (last.t || 0) < THROTTLE) return;
    const page = location.pathname.split('/').pop() || 'index.html';
    const { error } = await db.rpc('riwaq_guest_touch_v123', { p_guest_id: id, p_prefs: payload, p_page: page });
    if (error) { window.RiwaqDebug?.warn('Guest registry skipped', error.message); return; }
    try { localStorage.setItem(SENT_KEY, JSON.stringify({ sig, t: Date.now() })); } catch { /* تجاهل */ }
  }
  window.RiwaqGuests = { touch: () => touch(true) };
  window.addEventListener('load', () => setTimeout(() => touch(false).catch(() => {}), 1200), { once: true });
})();
