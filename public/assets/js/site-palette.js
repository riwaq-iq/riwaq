(() => {
  'use strict';
  const defaults = { lecture: '#267b62', break: '#c96373', off: '#b99c60' };
  const keys = { lecture: '--riwaq-lecture', break: '--riwaq-break', off: '--riwaq-off' };
  const hex = (x) => /^#[a-f0-9]{6}$/i.test(String(x || ''));
  function apply(p) {
    Object.keys(keys).forEach((k) =>
      document.documentElement.style.setProperty(keys[k], hex(p?.[k]) ? p[k] : defaults[k]),
    );
  }
  const db = window.RiwaqDb.get();
  async function read() {
    if (!db) return null;
    const { data, error } = await db
      .from('site_settings')
      .select('settings')
      .eq('id', 1)
      .maybeSingle();
    return error ? null : data?.settings || {};
  }
  async function init(owner = false) {
    const settings = await read();
    apply(settings?.weekly_palette);
    const dash = document.getElementById('dashboard');
    if (
      !owner ||
      !dash ||
      !document.getElementById('panel-schedule') ||
      !db ||
      document.querySelector('.riwaq-palette-panel')
    )
      return;
    const panel = document.createElement('section');
    panel.className = 'riwaq-palette-panel';
    panel.innerHTML = `<h3>ألوان الجدول الأسبوعي الأساسية</h3><p>هذه الألوان لجميع الطلاب. ألوان المحاضرات الفردية لها الأولوية عند تحديدها في المحرر.</p><div class="riwaq-palette-fields"><label>المحاضرات<input type="color" data-palette="lecture" aria-label="لون المحاضرات"></label><label>الاستراحة<input type="color" data-palette="break" aria-label="لون الاستراحة"></label><label>OFF<input type="color" data-palette="off" aria-label="لون OFF"></label></div><div class="riwaq-palette-actions"><button type="button" data-palette-save>حفظ ألوان الجدول</button><button type="button" data-palette-reset>الألوان الأصلية</button><small role="status" data-palette-status></small></div>`;
    const section = document.getElementById('panel-schedule');
    section.insertBefore(panel, section.firstChild.nextSibling);
    const inputs = Object.fromEntries(
      [...panel.querySelectorAll('[data-palette]')].map((e) => [e.dataset.palette, e]),
    );
    const notice = panel.querySelector('[data-palette-status]');
    function fill(p) {
      for (const k in inputs) inputs[k].value = hex(p?.[k]) ? p[k] : defaults[k];
    }
    fill(settings?.weekly_palette);
    function values() {
      return Object.fromEntries(Object.entries(inputs).map(([k, v]) => [k, v.value]));
    }
    for (const input of Object.values(inputs))
      input.addEventListener('input', () => apply(values()));
    panel.querySelector('[data-palette-reset]').onclick = () => {
      fill(defaults);
      apply(defaults);
      notice.textContent = 'تمت استعادة الألوان الأصلية في المعاينة. اضغط حفظ لتطبيقها على الجميع.';
    };
    panel.querySelector('[data-palette-save]').onclick = async () => {
      notice.textContent = 'جارٍ الحفظ…';
      const user = await db.auth.getUser();
      if (!user.data?.user) {
        notice.textContent = 'سجّل الدخول بصلاحية الإدارة أولًا.';
        return;
      }
      const role = await db.rpc('riwaq_is_owner');
      if (role.error || role.data !== true) {
        notice.textContent = 'هذه العملية للمسؤول فقط.';
        return;
      }
      const current = await read();
      if (current === null) {
        notice.textContent = 'تعذر قراءة الإعدادات الحالية؛ لن نكتب فوقها.';
        return;
      }
      const next = { ...current, weekly_palette: values() };
      const r = await db
        .from('site_settings')
        .upsert({ id: 1, settings: next, updated_at: new Date().toISOString() });
      notice.textContent = r.error
        ? 'تعذر الحفظ: ' + r.error.message
        : 'تم الحفظ. ستظهر الألوان لجميع الطلاب بعد إعادة التحميل.';
    };
  }
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', () => init());
  else init();
  document.addEventListener('riwaq:admin-ready', (event) => {
    if (event.detail.owner) init(true);
    else document.querySelector('.riwaq-palette-panel')?.remove();
  });
})();
