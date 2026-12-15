(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  let db;
  const say = (t) => {
    $('univ-status').textContent = t;
  };
  function field(label, value, type = 'text') {
    const wrap = document.createElement('label');
    wrap.textContent = label;
    const input = document.createElement('input');
    input.type = type;
    input.value = value || '';
    input.maxLength = type === 'url' ? 1000 : 140;
    wrap.append(input);
    return [wrap, input];
  }
  async function refresh() {
    const r = await db
      .from('riwaq_universities')
      .select('id,name,active,image_url,icon_url,created_at')
      .order('created_at');
    if (r.error) return say('تعذر تحميل الجامعات: ' + r.error.message);
    const host = $('univ-list');
    host.replaceChildren();
    for (const u of r.data || []) {
      const row = document.createElement('article');
      row.className = 'riwaq-university-row riwaq-university-v45';
      const [nl, ni] = field('اسم الجامعة', u.name);
      const [il, ii] = field('رابط صورة الجامعة (اختياري)', u.image_url, 'url');
      const [cl, ci] = field('رابط الأيقونة (اختياري)', u.icon_url, 'url');
      const preview = document.createElement('img');
      preview.alt = 'معاينة صورة الجامعة';
      preview.loading = 'lazy';
      if (u.image_url) preview.src = u.image_url;
      else preview.hidden = true;
      const actions = document.createElement('div');
      actions.className = 'univ-actions';
      const save = document.createElement('button');
      save.textContent = 'حفظ التعديلات';
      const toggle = document.createElement('button');
      toggle.textContent = u.active ? 'تعطيل الجامعة' : 'إعادة التفعيل';
      const isPrimary = u.name === 'جامعة الشيخ الطوسي';
      toggle.disabled = isPrimary && u.active;
      const status = document.createElement('small');
      status.textContent = u.active ? 'نشطة' : 'معطلة';
      save.onclick = async () => {
        const name = ni.value.trim(),
          image_url = ii.value.trim() || null,
          icon_url = ci.value.trim() || null;
        if (name.length < 3) return say('اسم الجامعة يجب أن يكون 3 أحرف على الأقل.');
        for (const v of [image_url, icon_url])
          if (v) {
            try {
              if (new URL(v).protocol !== 'https:') throw Error();
            } catch {
              return say('روابط الصور يجب أن تبدأ بـ HTTPS.');
            }
          }
        const result = await db
          .from('riwaq_universities')
          .update({ name, image_url, icon_url })
          .eq('id', u.id);
        if (result.error) return say('تعذر الحفظ: ' + result.error.message);
        await refresh();
        say('تم تحديث بيانات الجامعة.');
      };
      toggle.onclick = async () => {
        if (!confirm('هل تريد تغيير حالة هذه الجامعة؟ لا يتم حذف أي بيانات.')) return;
        const result = await db
          .from('riwaq_universities')
          .update({ active: !u.active })
          .eq('id', u.id);
        if (result.error) return say('تعذر التغيير: ' + result.error.message);
        await refresh();
      };
      const remove = document.createElement('button');
      remove.textContent = 'حذف جامعة غير مرتبطة';
      remove.className = 'danger';
      remove.disabled = isPrimary;
      remove.onclick = async () => {
        if (
          !confirm(
            'تحذير: سيُحذف سجل هذه الجامعة فقط إذا لم تكن مرتبطة بأقسام أو منشورات أو صلاحيات أو بيانات أخرى. هل تؤكد؟',
          )
        )
          return;
        const result = await db.from('riwaq_universities').delete().eq('id', u.id);
        if (result.error) return say('منع الحذف أو تعذر تنفيذه: ' + result.error.message);
        await refresh();
        say('تم حذف الجامعة غير المرتبطة.');
      };
      actions.append(save, toggle, remove);
      row.append(nl, il, cl, preview, status, actions);
      host.append(row);
    }
    say(
      'تعديل الجامعات وتعطيلها متاحان للمالك فقط. الحذف النهائي غير مفعّل لحماية البيانات المرتبطة بالجامعة.',
    );
  }
  async function start() {
    if (!window.RiwaqDb.get())
      return say('config.js غير مهيأ.');
    db = window.RiwaqDb.get();
    const auth = await db.auth.getUser();
    if (!auth.data?.user) return say('يجب تسجيل الدخول أولًا.');
    const owner = await db.rpc('riwaq_is_owner');
    if (owner.error || owner.data !== true)
      return say('حسابك ليس المالك المصرح له أو لم يتم تشغيل SQL الخاص بالمالك.');
    $('univ-manager').hidden = false;
    $('univ-form').onsubmit = async (e) => {
      e.preventDefault();
      const name = $('univ-name').value.trim();
      if (name.length < 3) return;
      const result = await db.from('riwaq_universities').insert({ name });
      if (result.error) return say('تعذر الإضافة: ' + result.error.message);
      $('univ-form').reset();
      await refresh();
    };
    await refresh();
  }
  const open = () => start().catch((error) => say('تعذر فتح الإدارة: ' + error.message));
  if ($('panel-university')) {
    document.addEventListener('riwaq:admin-panel', (event) => {
      if (event.detail.panel === 'university' && event.detail.owner) open();
    });
  } else open();
})();
