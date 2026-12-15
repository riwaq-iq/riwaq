/* ملفات المهام محلية. تحتفظ قائمة الضيف بمفتاحها القديم، ولكل حساب قائمة مستقلة. */
(() => {
  const legacyKey = 'riwaq-personal-tasks-v31';
  const db = window.RiwaqDb.get();
  const inPreview = new URLSearchParams(location.search).get('preview') === '1';
  let resolveReady, current;
  const ready = new Promise(resolve => { resolveReady = resolve; });
  function setAccount(id) {
    const next = inPreview ? 'riwaq-preview-tasks' : id ? legacyKey + ':' + id : legacyKey;
    if (next === current) return;
    const initial = current === undefined;
    current = next;
    resolveReady();
    if (!initial) {
      if (document.querySelector('[data-riwaq-tasks],#hub-tasks')) location.reload();
      else document.dispatchEvent(new Event('riwaq:task-account'));
    }
  }
  window.RiwaqTaskAccount = {ready, key: () => current};
  if (db && !inPreview) {
    db.auth.onAuthStateChange((event,session) => setAccount(session?.user?.id));
  } else setAccount(null);
})();
