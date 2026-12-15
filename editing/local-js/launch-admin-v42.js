(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const cfg = window.PORTAL_CONFIG || {};
  let db,
    active = {};
  function status(s) {
    $('launch-save-status').textContent = s;
  }
  function val(id) {
    return $(id).value.trim();
  }
  function getForm() {
    return {
      maintenance_enabled: $('maintenance-enabled').checked,
      maintenance_message: val('maintenance-message'),
      urgent_enabled: $('urgent-enabled').checked,
      urgent_title: val('urgent-title'),
      urgent_message: val('urgent-message'),
      urgent_link_label: val('urgent-link-label'),
      urgent_link_url: val('urgent-link-url'),
      urgent_expires_at: $('urgent-expiry-day').value
        ? new Date($('urgent-expiry-day').value + 'T' + $('urgent-expiry-time').value).toISOString()
        : null,
      popup_enabled: $('popup-enabled').checked,
      popup_title: val('popup-title'),
      popup_message: val('popup-message'),
      popup_page: val('popup-page'),
      popup_link_label: val('popup-link-label'),
      popup_link_url: val('popup-link-url'),
    };
  }
  function preview() {
    const f = getForm(),
      txt = [
        'وضع الصيانة: ' + (f.maintenance_enabled ? 'مفعّل' : 'متوقف'),
        f.maintenance_message || '',
        'الإعلان الطارئ: ' + (f.urgent_enabled ? 'سيظهر' : 'مخفي'),
        f.urgent_title,
        f.urgent_message,
        f.urgent_expires_at
          ? 'ينتهي: ' + new Date(f.urgent_expires_at).toLocaleString('ar-IQ')
          : '',
      ];
    $('urgent-preview').textContent = txt.filter(Boolean).join('\n');
  }
  async function audit() {
    const host = $('launch-audit-results');
    host.replaceChildren();
    const checks = [];
    for (const [name, table] of [
      ['المواد', 'subjects'],
      ['الملازم', 'notes'],
      ['الجداول', 'weekly_schedule_slots'],
      ['المواعيد', 'schedule_events'],
      ['إعدادات الموقع', 'site_settings'],
      ['حسابات الطلاب', 'profiles'],
    ]) {
      try {
        const r = await db.from(table).select('id').limit(1);
        checks.push([name, !r.error, r.error?.message || 'القراءة متاحة']);
      } catch (e) {
        checks.push([name, false, e.message]);
      }
    }
    try {
      const r = await fetch('../public/manifest.webmanifest', { cache: 'no-store' });
      checks.push(['ملف PWA', r.ok, r.status]);
    } catch (e) {
      checks.push(['ملف PWA', false, e.message]);
    }
    for (const [name, ok, info] of checks) {
      const p = document.createElement('p');
      p.textContent = (ok ? '✓ ' : '⚠ ') + name + ' — ' + (ok ? 'يعمل' : info);
      host.append(p);
    }
    const p = document.createElement('p');
    p.textContent = 'النجاح هنا لا يثبت أمان RLS أو إمكانية استرجاع نسخة احتياطية كاملة.';
    host.append(p);
  }
  async function init() {
    if (!window.supabase || !cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY)
      throw Error('أكمل إعداد config.js أولًا.');
    db = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
    const r = await db.auth.getUser();
    if (r.error || !r.data?.user) throw Error('سجّل الدخول بحساب المسؤول في لوحة الإدارة أولًا.');
    const prof = await db.rpc('riwaq_is_owner');
    if (prof.error || prof.data !== true) throw Error('هذه الصفحة للمسؤول المصرح له فقط.');
    const settings = await db.from('site_settings').select('settings').eq('id', 1).maybeSingle();
    if (settings.error) throw settings.error;
    active = settings.data?.settings || {};
    $('maintenance-enabled').checked = active.maintenance_enabled === true;
    $('maintenance-message').value = active.maintenance_message || '';
    $('urgent-enabled').checked = active.urgent_enabled === true;
    $('urgent-title').value = active.urgent_title || '';
    $('urgent-message').value = active.urgent_message || '';
    if (active.urgent_expires_at) {
      const date = new Date(active.urgent_expires_at);
      if (!isNaN(date)) {
        const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
        $('urgent-expiry-day').value = local.toISOString().slice(0, 10);
        $('urgent-expiry-time').value = local.toISOString().slice(11, 16);
        if (!$('urgent-expiry-time').value) $('urgent-expiry-time').value = '23:59';
      }
    }
    $('urgent-link-label').value = active.urgent_link_label || '';
    $('urgent-link-url').value = active.urgent_link_url || '';
    $('popup-enabled').checked = !!active.popup_enabled;
    $('popup-title').value = active.popup_title || '';
    $('popup-message').value = active.popup_message || '';
    $('popup-page').value = active.popup_page || 'home';
    $('popup-link-label').value = active.popup_link_label || '';
    $('popup-link-url').value = active.popup_link_url || '';
    $('clear-urgent-expiry').onclick = () => {
      $('urgent-expiry-day').value = '';
      $('urgent-expiry-time').value = '23:59';
      preview();
    };
    $('clear-urgent').onclick = () => {
      $('urgent-enabled').checked = false;
      $('urgent-title').value = '';
      $('urgent-message').value = '';
      $('urgent-expiry-day').value = '';
      $('urgent-expiry-time').value = '23:59';
      $('urgent-link-label').value = '';
      $('urgent-link-url').value = '';
      preview();
    };
    $('launch-auth-status').textContent =
      'تم التحقق من صلاحية المسؤول. هذه الإعدادات عامة لجميع زوار الموقع.';
    $('launch-admin-tools').hidden = false;
    preview();
    $('preview-launch').onclick = preview;
    $('launch-audit-run').onclick = audit;
    $('save-launch').onclick = async () => {
      const b = $('save-launch');
      b.disabled = true;
      status('جارٍ الحفظ...');
      try {
        const f = getForm();
        if (f.popup_enabled && (!f.popup_title || !f.popup_message))
          throw Error('أدخل عنوان الإعلان المنبثق ونصه.');
        if (
          (f.popup_link_url || f.urgent_link_url) &&
          [f.popup_link_url, f.urgent_link_url].some((u) => u && !/^https:\/\/[^\s]+$/i.test(u))
        )
          throw Error('رابط الإعلان يجب أن يبدأ بـ HTTPS.');
        if (f.urgent_enabled && (!f.urgent_title || !f.urgent_message))
          throw Error('أدخل عنوان الإعلان ونصه قبل النشر.');
        if (f.urgent_expires_at && new Date(f.urgent_expires_at).getTime() <= Date.now())
          throw Error('اختر موعد انتهاء مستقبليًا.');
        const current = await db.from('site_settings').select('settings').eq('id', 1).maybeSingle();
        if (current.error) throw current.error;
        const combined = { ...(current.data?.settings || {}), ...f };
        const save = await db
          .from('site_settings')
          .upsert({ id: 1, settings: combined, updated_at: new Date().toISOString() });
        if (save.error) throw save.error;
        active = combined;
        status('تم حفظ الإعدادات. حدّث الصفحة الرئيسية للتحقق.');
        preview();
      } catch (e) {
        status('تعذر حفظ الإعدادات: ' + e.message);
      } finally {
        b.disabled = false;
      }
    };
  }
  init().catch((e) => {
    $('launch-auth-status').textContent = 'تعذر فتح مركز الإطلاق: ' + e.message;
  });
})();
