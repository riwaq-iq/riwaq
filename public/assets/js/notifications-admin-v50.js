(() => {
  'use strict';
  const $ = (id) => document.getElementById(id),
    cfg = window.PORTAL_CONFIG || {};
  let db,
    owner = false,
    permissions = [],
    records = [],
    audience;
  const status = (message) => {
    $('rv50-status').textContent = message;
    const field = form?.querySelector('[data-save-status]');
    if (field) field.textContent = message;
  };
  const form = $('rv50-form');
  if (!form) return;
  const publication = window.RiwaqPublication;
  const poll = publication.editor(form);
  const archiveStatus = (message) => $("rv50-archive-status").textContent = message;
  let mode = 'notices';
  const selectedIds = new Set();
  const bulkToolbar = $('rv50-bulk-toolbar');
  function paintBulk(visible) {
    const allowed = visible.filter(row => selectedIds.has(row.id));
    if (bulkToolbar) {
      bulkToolbar.hidden = allowed.length === 0;
      $('rv50-selected-count').textContent = `تم تحديد ${allowed.length} إشعار`;
      for (const action of ['publish','hide','delete']) {
        const button = bulkToolbar.querySelector(`[data-bulk-notice="${action}"]`);
        if (button) button.disabled = !allowed.length || !allowed.every(row => permitted(row, action));
      }
    }
  }
  let generation = 0;
  const isAnnouncement = () => mode === 'announcements';
  const label = () => isAnnouncement() ? 'الإعلان' : 'الإشعار';
  const sectionQuery = (query) => isAnnouncement()
    ? query.eq('kind', 'announcement') : query.neq('kind', 'announcement');
  const pages = publication.pages('rv50-list', load, archiveStatus, { filter: sectionQuery });
  let phoneRequested;
  const kindNames = {
    notice: 'إشعار عام',
    announcement: 'إعلان',
    exam_alert: 'امتحان',
    assignment: 'واجب',
    event: 'حدث',
    old_exam: 'أسئلة سابقة',
    resource: 'مصدر دراسي',
  };
  function syncKind() {
    const custom = !isAnnouncement() && form.elements.kind.value === 'custom';
    form.querySelector('[data-notice-label]').hidden = !custom;
    form.elements.kind_label.disabled = !custom;
    form.elements.kind_label.required = custom;
  }
  form.elements.kind.addEventListener('change', syncKind);
  form.addEventListener('reset', () =>
    queueMicrotask(() => {
      if (!form.elements.id.value) {
        poll.set();
        if (isAnnouncement()) form.elements.kind.value = 'announcement';
      }
      syncKind();
      form.querySelector('[type="submit"]').textContent = form.elements.id.value
        ? 'حفظ التعديلات'
        : 'نشر ' + label();
    }),
  );
  publication.validateForm(form, status);
  syncKind();
  const val = (o, k) => String(o[k] || '').trim();
  const clean = (s) => {
    s = String(s || '').trim();
    if (!s) return null;
    const u = new URL(s);
    if (u.protocol !== 'https:') throw Error('الروابط يجب أن تكون HTTPS');
    return u.href;
  };
  const when = (d, t, end = false) =>
    d ? new Date(d + 'T' + (t || (end ? '23:59' : '00:00')) + ':00').toISOString() : null;
  const split = (v) => {
    if (!v) return ['', ''];
    const d = new Date(v);
    const x = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString();
    return [x.slice(0, 10), x.slice(11, 16)];
  };
  function make(tag, t) {
    const n = document.createElement(tag);
    n.textContent = t || '';
    return n;
  }
  function permitted(row, action) {
    return (
      owner ||
      permissions.some(
        (d) =>
          d.enabled &&
          d.permission === mode &&
          (!d.expires_at || Date.parse(d.expires_at) > Date.now()) &&
          d['can_' + action] &&
          (d.university_id === null || d.university_id === row.university_id) &&
          (d.department_id === null || d.department_id === row.department_id) &&
          (d.stage_id === null || d.stage_id === row.stage_id) &&
          (d.shift === null || d.shift === row.shift) &&
          (d.group_code === null || d.group_code === row.group_code),
      )
    );
  }
  function read() {
    const o = Object.fromEntries(new FormData(form));
    return {
      ...audience.read(),
      ...poll.read(),
      id: o.id || null,
      kind: isAnnouncement() ? 'announcement' : o.kind === 'custom' ? 'notice' : val(o, 'kind') || 'notice',
      kind_label: !isAnnouncement() && o.kind === 'custom' ? val(o, 'kind_label') : null,
      title: val(o, 'title'),
      body: val(o, 'body'),
      image_url: clean(o.image_url),
      file_url: clean(o.file_url),
      link_url: clean(o.link_url),
      link_label: val(o, 'link_label') || 'فتح الرابط',
      published: form.elements.published.checked,
      publish_at: when(o.publish_date, o.publish_time),
      expires_at: when(o.expires_date, o.expires_time, true),
    };
  }
  function populate(r) {
    form.hidden = false;
    form.querySelectorAll('details').forEach((section) => {
      section.open = true;
    });
    form.reset();
    for (const [k, v] of Object.entries(r)) {
      const inp = form.elements.namedItem(k);
      if (!inp || inp.type === 'file') continue;
      if (inp.type === 'checkbox') inp.checked = !!v;
      else inp.value = v ?? '';
    }
    for (const [k, prefix] of [
      ['publish_at', 'publish'],
      ['expires_at', 'expires'],
    ]) {
      const [d, t] = split(r[k]);
      form.elements.namedItem(prefix + '_date').value = d;
      form.elements.namedItem(prefix + '_time').value = t;
    }
    if (!isAnnouncement() && (r.kind_label || !kindNames[r.kind])) {
      form.elements.kind.value = 'custom';
      form.elements.kind_label.value = r.kind_label || r.kind || '';
    }
    syncKind();
    form.querySelector('[type="submit"]').textContent = 'حفظ التعديلات';
    audience.set(r);
    form.elements.published.disabled = !permitted(r, r.published ? 'hide' : 'publish');
    poll.set(r);
    form.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }
  function publicationState(row) {
    if (!row.published) return 'مسودة';
    if (row.expires_at && Date.parse(row.expires_at) <= Date.now()) return 'منتهي';
    if (row.publish_at && Date.parse(row.publish_at) > Date.now()) return 'مجدول';
    return 'منشور';
  }
  function render() {
    const host = $('rv50-list');
    const visible = records.filter((row) =>
      ['view', 'update', 'hide', 'publish', 'delete'].some((action) => permitted(row, action)),
    );
    if (!form.elements.id.value) {
      form.elements.published.disabled = !owner && !permissions.some((g) => g.enabled && g.can_publish);
      if (form.elements.published.disabled) form.elements.published.checked = false;
    }
    form.hidden =
      !owner &&
      !permissions.some((grant) => grant.enabled && grant.can_create) &&
      !form.elements.id.value;
    host.replaceChildren();
    if (!visible.length) host.append(make('p', isAnnouncement() ? 'لا توجد إعلانات عادية بعد.' : 'لا توجد إشعارات بعد.'));
    for (const r of visible) {
      const a = make('article');
      a.className = 'rv50-item';
      const pick = document.createElement('input'); pick.type = 'checkbox'; pick.className = 'rv50-select'; pick.checked = selectedIds.has(r.id); pick.setAttribute('aria-label', 'تحديد ' + r.title);
      pick.addEventListener('change', () => { if (pick.checked) selectedIds.add(r.id); else selectedIds.delete(r.id); paintBulk(visible); });
      a.append(pick, make('h3', r.title),
        make('p', r.body || 'بدون نص'),
        make('small', 'الجمهور: ' + audience.describe(r)),
        make(
          'small',
          [
            r.kind_label || kindNames[r.kind] || 'إشعار',
            publicationState(r),
            r.created_at && new Date(r.created_at).toLocaleDateString('ar-IQ', {day:'2-digit',month:'2-digit',year:'numeric',timeZone:'Asia/Baghdad'}),
          ].filter(Boolean).join(' · '),
        ),
      );
      if (r.image_url && /^https:\/\//.test(r.image_url)) {
        const im = document.createElement('img');
        im.src = r.image_url;
        im.alt = 'صورة الإشعار';
        im.loading = 'lazy';
        a.append(im);
      }
      const actions = make('div');
      actions.className = 'rv50-actions';
      if (permitted(r, 'update')) {
        const b = make('button', 'تعديل');
        b.type = 'button';
        b.onclick = () => populate(r);
        actions.append(b);
      }
      if (permitted(r, r.published ? 'hide' : 'publish')) {
        const hide = make('button', r.published ? 'إخفاء' : 'نشر');
        hide.type = 'button';
        hide.onclick = async () => {
          if (!r.published && !confirm('نشر ' + label() + ' إلى ' + audience.describe(r) + '؟')) return;
          hide.disabled = true;
          const result = await db
            .from('riwaq_notifications')
            .update({ published: !r.published, updated_at: new Date().toISOString() })
            .eq('id', r.id);
          if (result.error) status(result.error.message);
          else await load();
          hide.disabled = false;
        };
        actions.append(hide);
      }
      if (permitted(r, 'delete')) {
        const del = make('button', 'حذف');
        del.type = 'button';
        del.className = 'rv50-danger';
        del.onclick = () => publication.remove({
          db,
          table: 'riwaq_notifications',
          id: r.id,
          button: del,
          label: r.title,
          refresh: load,
          status: archiveStatus,
        });
        actions.append(del);
      }
      if (owner) {
        if (publication.live(r.published, r.publish_at, r.expires_at))
          publication.addPhoneButton(actions, db, 'notification', r.id, status);
        publication.addResults(a, db, 'notification', r);
      }
      a.append(actions);
      host.append(a);
    }
    for (const id of [...selectedIds]) if (!visible.some(row => row.id === id)) selectedIds.delete(id);
    paintBulk(visible);
  }
  bulkToolbar?.addEventListener('click', async event => {
    const button = event.target.closest('[data-bulk-notice]');
    if (!button) return;
    const action = button.dataset.bulkNotice;
    if (action === 'clear') { selectedIds.clear(); render(); return; }
    const selected = records.filter(row => selectedIds.has(row.id));
    if (!selected.length || !selected.every(row => permitted(row, action))) { status('لا تملك الصلاحية لتنفيذ العملية على كل العناصر المحددة.'); return; }
    const verb = action === 'delete' ? 'حذف نهائياً' : action === 'hide' ? 'إخفاء' : 'نشر';
    if (!confirm(`هل تريد ${verb} ${selected.length} ${label()}؟`)) return;
    button.disabled = true;
    try {
      const results = await Promise.all(selected.map(row => action === 'delete'
        ? db.from('riwaq_notifications').delete().eq('id', row.id)
        : db.from('riwaq_notifications').update({ published: action === 'publish', updated_at: new Date().toISOString() }).eq('id', row.id)));
      const failed = results.filter(result => result.error);
      if (failed.length) status(`نجحت العملية على ${results.length - failed.length} من ${results.length}. بعض العناصر تحتاج مراجعة الصلاحيات.`);
      else status(`تم ${verb} العناصر المحددة بنجاح.`);
      selectedIds.clear(); await load();
    } catch (error) { status(error.message || 'تعذرت العملية الجماعية.'); }
    finally { button.disabled = false; }
  });

  async function load() {
    const request = ++generation;
    const result = owner
      ? await pages(db, 'riwaq_notifications')
      : await sectionQuery(db.from('riwaq_notifications').select('*'))
        .order('created_at', { ascending: false }).limit(100);
    if (request !== generation) return;
    if (result.error) throw result.error;
    records = (result.data || []).filter((row) => (row.kind === 'announcement') === isAnnouncement());
    render();
  }
  async function upload(file) {
    if (!owner) throw Error('رفع ملفات الإعلام متاح للمالك فقط؛ يمكن للمشرف استخدام رابط HTTPS');
    if (file.size > 10 * 1024 * 1024) throw Error('حجم الملف يتجاوز 10 ميغابايت');
    const ext = {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
      'application/pdf': 'pdf',
    }[file.type];
    if (!ext) throw Error('الملف يجب أن يكون JPG أو PNG أو WEBP أو PDF');
    const path = 'notifications/' + crypto.randomUUID() + '.' + ext;
    const x = await window.RiwaqStorageUpload.upload(
      db, 'riwaq-public-media', path, file, form.elements.asset,
    );
    if (x.error) throw x.error;
    return db.storage.from('riwaq-public-media').getPublicUrl(path).data.publicUrl;
  }
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = form.querySelector('button[type=submit]');
    button.disabled = true;
    const startedMode = mode;
    const kindLabel = label();
    try {
      const data = read(),
        id = data.id;
      delete data.id;
      if (!data.title || data.title.length < 2) throw Error('العنوان مطلوب');
      if (data.expires_at && data.publish_at && data.expires_at <= data.publish_at)
        throw Error('الانتهاء قبل النشر');
      const original = id ? records.find((row) => row.id === id) : null;
      if (data.published !== Boolean(original?.published) &&
          !permitted(data, data.published ? 'publish' : 'hide')) {
        if (original) throw Error('لا تملك صلاحية تغيير ظهور هذا الإشعار.');
        data.published = false;
      }
      if (
        !permitted(data, id ? 'update' : 'create') ||
        (id && (!original || !permitted(original, 'update')))
      )
        throw Error('ليس لديك تفويض لهذا النطاق');
      const file = form.elements.asset.files?.[0];
      if (file) {
        const url = await upload(file);
        if (file.type === 'application/pdf') data.file_url = url;
        else data.image_url = url;
      }
      if (startedMode === mode) status('جارٍ حفظ ' + kindLabel + '…');
      const savedId = await publication.save(
        db,
        'riwaq_notifications',
        id ? { ...data, updated_at: new Date().toISOString() } : data,
        id,
      );
      if (startedMode !== mode) return;
      const send = phoneRequested?.();
      form.reset();
      const saved = data.published ? 'نُشر ' + kindLabel + ' داخل رِواق.' : 'حُفظت مسودة ' + kindLabel + '.';
      status(saved);
      try {
        await load();
      } catch {
        status(saved + ' تعذّر تحديث القائمة، أعد فتح القسم.');
      }
      if (send) status(saved + ' ' + (await publication.phone(db, 'notification', savedId)));
    } catch (err) {
      status('تعذر الحفظ: ' + err.message);
    } finally {
      button.disabled = false;
    }
  });
  let activeUser;
  let openRequest = 0;
  async function open(session) {
    const current = ++openRequest;
    ++generation;
    mode = session.route === 'announcements' ? 'announcements' : 'notices';
    selectedIds.clear();
    db = session.db;
    owner = session.owner;
    permissions = session.grants.filter((grant) => grant.permission === mode);
    $('rv50-private').hidden = true;
    status('جارٍ تحميل القسم…');
    try {
      if (!audience || activeUser !== session.user.id) {
        audience = await window.RiwaqAudience.mount(form, db);
        activeUser = session.user.id;
      }
      if (current !== openRequest) return;
      form.reset();
      const initialScope = owner ? {} : permissions.find((grant) =>
        grant.enabled && grant.can_create && (!grant.expires_at || Date.parse(grant.expires_at) > Date.now()),
      );
      audience.setDefault(initialScope);
      form.elements.id.value = '';
      form.elements.kind.querySelector('[value="announcement"]').hidden = !isAnnouncement();
      form.elements.kind.closest('label').hidden = isAnnouncement();
      form.elements.kind.value = isAnnouncement() ? 'announcement' : 'notice';
      form.elements.asset.closest('label').hidden = !owner;
      $('rv72-legacy-link').hidden = !isAnnouncement() || !owner;
      $('rv72-publication-title').textContent = isAnnouncement() ? 'الإعلانات العادية' : 'الإشعارات';
      $('rv72-publication-form-title').textContent = isAnnouncement() ? 'إضافة إعلان' : 'إضافة إشعار';
      $('rv72-publication-list-title').textContent = isAnnouncement() ? 'الإعلانات المحفوظة' : 'الإشعارات المحفوظة';
      form.querySelector('[type="reset"]').textContent = isAnnouncement() ? 'إعلان جديد' : 'إشعار جديد';
      if (!phoneRequested) {
        const inputs = form.elements;
        phoneRequested = publication.phoneEditor(form, true, () => owner && publication.live(
          inputs.published.checked,
          when(inputs.publish_date.value, inputs.publish_time.value),
          when(inputs.expires_date.value, inputs.expires_time.value, true),
        ));
      }
      const phoneField = form.querySelector('[data-phone-editor]');
      phoneField.hidden = !owner;
      syncKind();
      pages.reset();
      records = [];
      await load();
      if (current !== openRequest) return;
      $('rv50-private').hidden = false;
      status('');
    } catch (error) {
      if (current === openRequest) status('تعذّر فتح القسم: ' + error.message);
    }
  }
  document.addEventListener('riwaq:admin-panel', (event) => {
    if (event.detail.panel === 'notifications') open(event.detail);
  });
  document.addEventListener('riwaq:permission-session-ended', () => {
    ++openRequest;
    ++generation;
    activeUser = null;
    records = [];
    $('rv50-private').hidden = true;
    $('rv50-list').replaceChildren();
  });
})();
