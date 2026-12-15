/* سجل التحديثات للمالك فقط: أي حساب آخر أو زائر يُعاد للرئيسية. الفحص من قاعدة البيانات لا من المتصفح. */
(() => {
  const leave = () => location.replace('index.html');
  const show = () => document.documentElement.classList.remove('rq-gate');
  (async () => {
    try {
      const db = window.RiwaqDb?.get();
      if (!db) return leave();
      const { data } = await db.auth.getSession();
      if (!data?.session?.user) return leave();
      const r = await db.rpc('riwaq_is_owner');
      if (r.error || r.data !== true) return leave();
      show();
    } catch (e) { leave(); }
  })();
})();
