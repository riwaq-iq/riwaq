/* Riwaq v94 — معاينة الخط ونشره اختيارياً */
(() => {
  'use strict';
  const root = document.documentElement;
  const fonts = {
    plex: "'IBM Plex Sans Arabic', 'Noto Sans Arabic', Tahoma, sans-serif",
    tahoma: "Tahoma, 'Noto Sans Arabic', sans-serif",
    arial: "Arial, 'Noto Sans Arabic', sans-serif",
    system: "system-ui, 'Noto Sans Arabic', sans-serif"
  };
  const apply = (key) => {
    if (fonts[key]) root.style.setProperty('--riwaq-font-family', fonts[key]);
    else root.style.removeProperty('--riwaq-font-family');
  };
  const select = document.getElementById('riwaq-font-choice');
  const status = document.getElementById('riwaq-font-status');
  if (select) {
    document.getElementById('riwaq-font-preview-btn')?.addEventListener('click', () => {
      apply(select.value);
      const preview = document.getElementById('riwaq-font-preview');
      if (preview) preview.style.fontFamily = fonts[select.value];
      if (status) status.textContent = 'هذه معاينة محلية لك فقط، ولم يُنشر التغيير.';
    });
    document.getElementById('riwaq-font-reset')?.addEventListener('click', () => {
      select.value = 'plex'; apply('plex');
      const preview = document.getElementById('riwaq-font-preview');
      if (preview) preview.style.fontFamily = '';
      if (status) status.textContent = 'أُلغيت المعاينة وعاد الخط الحالي.';
    });
    document.getElementById('riwaq-font-publish')?.addEventListener('click', async (event) => {
      const button = event.currentTarget;
      if (!confirm('سيُعتمد الخط المختار لجميع مستخدمي رواق. هل تريد المتابعة؟')) return;
      button.disabled = true;
      try {
        const db = window.RiwaqDb?.get();
        if (!db) throw new Error('تعذّر الاتصال بقاعدة البيانات.');
        const current = await db.from('site_settings').select('settings').eq('id', 1).maybeSingle();
        if (current.error) throw current.error;
        const settings = current.data?.settings || {};
        const { error } = await db.from('site_settings').upsert({
          id: 1,
          settings: { ...settings, typography: { ...(settings.typography || {}), font: select.value, updated_at: new Date().toISOString() } },
          updated_at: new Date().toISOString()
        });
        if (error) throw error;
        apply(select.value);
        if (status) status.textContent = 'تم نشر الخط لجميع المستخدمين.';
      } catch (error) {
        if (status) status.textContent = 'لم يُنشر الخط: ' + (error.message || 'تحقق من الصلاحيات والاتصال.');
      } finally { button.disabled = false; }
    });
  }
  // تطبيق الخط المنشور على الصفحات العامة
  const cfg = window.PORTAL_CONFIG || {};
  if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) return;
  fetch(cfg.SUPABASE_URL.replace(/\/$/, '') + '/rest/v1/site_settings?select=settings&id=eq.1', {
    headers: { apikey: cfg.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + cfg.SUPABASE_ANON_KEY }
  }).then((response) => response.ok ? response.json() : [])
    .then((rows) => apply(rows[0]?.settings?.typography?.font))
    .catch(() => {});
})();