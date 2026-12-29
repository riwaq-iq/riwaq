/* Riwaq v129: one visit per tab session; full page history and meaningful last page. */
(() => {
  'use strict';
  if (new URLSearchParams(location.search).get('preview') === '1') return;
  const key = 'riwaq-activity-session-v129';
  function sessionId() {
    try {
      let value = sessionStorage.getItem(key);
      if (!value || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
        value = crypto.randomUUID();
        sessionStorage.setItem(key, value);
      }
      return value;
    } catch { return null; }
  }
  async function track() {
    const db = window.RiwaqDb?.get?.();
    if (!db) return;
    const { data } = await db.auth.getSession();
    const user = data?.session?.user;
    if (!user || user.is_anonymous) return;
    const id = sessionId();
    if (!id) return;
    const page = (location.pathname.split('/').pop() || 'index.html').slice(0, 120);
    const { error } = await db.rpc('riwaq_track_activity_v129', { p_session_id: id, p_page: page });
    if (error && !/function.*not found|schema cache|does not exist/i.test(error.message || ''))
      console.warn('[Riwaq] activity tracking failed:', error.message);
  }
  if (document.readyState === 'complete') track().catch(() => {});
  else window.addEventListener('load', () => track().catch(() => {}), { once: true });
  const attachAuth = () => {
    const db = window.RiwaqDb?.get?.();
    db?.auth?.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_IN' && session?.user && !session.user.is_anonymous) track().catch(() => {});
    });
  };
  if (window.RiwaqDb?.get?.()) attachAuth();
  else window.addEventListener('load', attachAuth, { once: true });
})();
