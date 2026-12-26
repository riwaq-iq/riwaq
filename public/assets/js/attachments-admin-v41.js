(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  let db = null,
    events = [];
  const status = (m) => {
    $('attach-status').textContent = m;
  };
  function safeURL(v) {
    try {
      const u = new URL(v);
      return u.protocol === 'https:' ? u.href : null;
    } catch {
      return null;
    }
  }
  function display(item) {
    const row = document.createElement('div');
    row.className = 'item';
    const link = document.createElement('a');
    link.href = safeURL(item.url) || '#';
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = item.label;
    const del = document.createElement('button');
    del.className = 'danger';
    del.textContent = 'حذف';
    del.onclick = async () => {
      if (!confirm('حذف المرفق من هذا الموعد؟')) return;
      del.disabled = true;
      const r = await db.from('event_attachments').delete().eq('id', item.id);
      if (r.error) {
        status(r.error.message);
        del.disabled = false;
        return;
      }
      if (item.storage_path) {
        const rem = await db.storage.from('riwaq-event-attachments').remove([item.storage_path]);
        if (rem.error) status('تم حذف الربط، لكن تعذر حذف الملف من التخزين: ' + rem.error.message);
      }
      await refresh();
    };
    row.append(link, del);
    return row;
  }
  async function refresh() {
    const id = $('event-select').value,
      host = $('attach-list');
    host.replaceChildren();
    if (!id) {
      host.textContent = 'اختر موعدًا.';
      return;
    }
    const r = await db
      .from('event_attachments')
      .select('id,event_id,label,url,storage_path')
      .eq('event_id', id)
      .order('created_at', { ascending: false });
    if (r.error) {
      host.textContent = 'تعذر تحميل المرفقات: ' + r.error.message;
      return;
    }
    if (!r.data.length) host.textContent = 'لا توجد مرفقات بعد.';
    else r.data.forEach((x) => host.append(display(x)));
  }
  async function save() {
    const eventId = $('event-select').value,
      label = $('attach-label').value.trim(),
      url = $('attach-url').value.trim(),
      file = $('attach-file').files[0],
      button = $('attach-save');
    if (!eventId || !label || (!url && !file)) {
      status('اختر الموعد واكتب اسم المرفق وأضف ملفًا أو رابطًا.');
      return;
    }
    if (url && file) {
      status('استخدم رابطًا أو ملفًا، وليس الاثنين معًا.');
      return;
    }
    button.disabled = true;
    status('جارٍ الإضافة...');
    let path = null;
    try {
      let address = safeURL(url),
        kind = 'link';
      if (file) {
        const allowed = {
          'image/jpeg': 'jpg',
          'image/png': 'png',
          'image/webp': 'webp',
          'application/pdf': 'pdf',
        };
        if (!allowed[file.type] || file.size > 10485760)
          throw Error('يُقبل PDF أو PNG أو JPEG أو WebP بحد 10MB فقط.');
        path = crypto.randomUUID() + '.' + allowed[file.type];
        const r = await window.RiwaqStorageUpload.upload(
          db, 'riwaq-event-attachments', path, file, $('attach-file'),
        );
        if (r.error) throw r.error;
        address = db.storage.from('riwaq-event-attachments').getPublicUrl(path).data.publicUrl;
        kind = file.type === 'application/pdf' ? 'pdf' : 'image';
      }
      if (!address) throw Error('الرابط يجب أن يبدأ بـ HTTPS.');
      const result = await db
        .from('event_attachments')
        .insert({ event_id: eventId, label, url: address, storage_path: path, file_type: kind });
      if (result.error) {
        if (path) await db.storage.from('riwaq-event-attachments').remove([path]);
        throw result.error;
      }
      $('attach-label').value = '';
      $('attach-url').value = '';
      $('attach-file').value = '';
      status('تمت الإضافة. يظهر المرفق مع الموعد المنشور.');
      await refresh();
    } catch (e) {
      status('تعذر الحفظ: ' + e.message);
    } finally {
      button.disabled = false;
    }
  }
  async function start() {
    if (!window.RiwaqDb.get()) {
      $('auth-warning').textContent = 'إعدادات Supabase غير متوفرة.';
      return;
    }
    db = window.RiwaqDb.get();
    const auth = await db.auth.getUser();
    if (!auth.data?.user) {
      $('auth-warning').textContent = 'يجب تسجيل الدخول بحساب مسؤول من لوحة الإدارة أولًا.';
      return;
    }
    const profile = await db.rpc('riwaq_is_owner');
    if (profile.error || profile.data !== true) {
      $('auth-warning').textContent = 'هذه الصفحة متاحة للمسؤول فقط.';
      return;
    }
    await loadEventOptions(window.RiwaqScheduleKind || '');
    $('attach-save').onclick = save;
  }
  async function loadEventOptions(activeType = '') {
    const r = await db
      .from('schedule_events')
      .select('id,title,event_type,event_at,is_visible')
      .order('event_at', { ascending: false })
      .limit(300);
    if (r.error) {
      $('auth-warning').textContent = 'تعذر تحميل المواعيد: ' + r.error.message;
      return;
    }
    events = (r.data || []).filter((item) => !activeType || item.event_type === activeType);
    const select = $('event-select');
    select.replaceChildren(new Option(activeType === 'exam' ? 'اختر امتحانًا' : activeType === 'assignment' ? 'اختر واجبًا' : activeType === 'lecture' ? 'اختر محاضرة' : 'اختر موعدًا', ''));
    events.forEach((x) => select.add(new Option(
      x.title + ' · ' + (x.event_type || 'موعد') + ' · ' +
      new Date(x.event_at).toLocaleDateString('ar-IQ', {day:'2-digit',month:'2-digit',year:'numeric',timeZone:'Asia/Baghdad'}) +
      (x.is_visible ? '' : ' · مسودة'), x.id,
    )));
    select.onchange = refresh;
    await refresh();
  }
  document.addEventListener('riwaq:attachments-open', () => {
    if (db) loadEventOptions(window.RiwaqScheduleKind || '');
  });
  start().catch((e) => {
    $('auth-warning').textContent = 'تعذر تشغيل الأداة: ' + e.message;
  });
})();
