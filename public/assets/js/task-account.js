/* ملفات المهام محلية. تحتفظ قائمة الضيف بمفتاحها القديم، ولكل حساب قائمة مستقلة. */
(() => {
  const legacyKey = 'riwaq-personal-tasks-v31';
  const db = window.RiwaqDb.get();
  const inPreview = new URLSearchParams(location.search).get('preview') === '1';
  let resolveReady, current, currentUserId = null;
  const ready = new Promise(resolve => { resolveReady = resolve; });
  function setAccount(id) {
    const next = inPreview ? 'riwaq-preview-tasks' : id ? legacyKey + ':' + id : legacyKey;
    if (next === current) return;
    const initial = current === undefined;
    current = next;
    currentUserId = id || null;
    if (id && !inPreview) {
      try {
        const legacy = JSON.parse(localStorage.getItem(legacyKey) || '[]');
        const target = JSON.parse(localStorage.getItem(next) || '[]');
        const marker = 'riwaq-task-legacy-imported:' + id;
        if (!localStorage.getItem(marker) && Array.isArray(legacy) && legacy.length) {
          const known = new Set((Array.isArray(target) ? target : []).map(item => String(item.id)));
          const merged = [...(Array.isArray(target) ? target : []), ...legacy.filter(item => item && !known.has(String(item.id)))];
          localStorage.setItem(next, JSON.stringify(merged));
          localStorage.setItem(marker, '1');
        }
      } catch { /* يبقى التخزين المحلي كما هو عند تعذر القراءة */ }
    }
    resolveReady();
    if (!initial) {
      if (document.querySelector('[data-riwaq-tasks],#hub-tasks')) location.reload();
      else document.dispatchEvent(new Event('riwaq:task-account'));
    }
  }
  window.RiwaqTaskAccount = {ready, key: () => current, userId: () => currentUserId};
  if (db && !inPreview) {
    db.auth.onAuthStateChange((event,session) => setAccount(session?.user?.id));
  } else setAccount(null);
})();
