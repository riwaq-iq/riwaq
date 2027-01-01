(() => {
  'use strict';
  const $ = (s) => document.querySelector(s),
    cfg = window.PORTAL_CONFIG || {};
  const form = $('#overlay-form');
  if (!form) return;
  const publication = window.RiwaqPublication;
  let db,
    owner = false,
    grants = [],
    audience,
    records = [],
    phoneRequested = () => false;
  const baghdadDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Baghdad' });
  function live(active, start, end) {
    const date = baghdadDate.format(new Date());
    return active && (!start || start <= date) && (!end || end >= date);
  }
  const status = (message) => {
    $('#status').textContent = message;
    form.querySelector('[data-save-status]').textContent = message;
  };
  publication.validateForm(form, status);
  const archiveStatus = (message) => $("#overlay-archive-status").textContent = message;
  const pages = publication.pages('overlay-list', load, archiveStatus);
  const fields = [
    'id',
    'kind',
    'page_key',
    'title',
    'body',
    'starts_on',
    'ends_on',
    'link_url',
    'link_label',
    'image_url',
    'display_limit',
  ];
  const scope = ['university_id', 'department_id', 'stage_id', 'shift', 'group_code'];
  const permitted = (row, action) => owner || grants.some((grant) =>
    grant['can_' + action] && scope.every((key) => !grant[key] || row[key] === grant[key]),
  );
  const canCreate = () => owner || grants.some((grant) => grant.can_create);

  function newOverlay() {
    form.hidden = !canCreate();
    audience.setDefault(owner ? {} : grants.find((grant) => grant.can_create));
    form.elements.active.disabled = !owner && !grants.some((grant) => grant.can_publish);
    if (form.elements.display_limit) {
      form.elements.display_limit.value = '1';
      form.elements.display_limit.closest('label').hidden = !owner;
    }
    if (form.elements.recipient_username) {
      form.elements.recipient_username.closest('label').hidden = !owner;
      form.elements.recipient_username.value = '';
    }
  }

  const HTTPS = (s) => {
    if (!s) return null;
    const u = new URL(s);
    if (u.protocol !== 'https:') throw Error('الرابط يجب أن يبدأ بـ HTTPS');
    return u.href;
  };
  function render() {
    const root = $('#overlay-list');
    root.replaceChildren();
    if (!records.length) {
      root.textContent = 'لا توجد إعلانات محفوظة.';
      return;
    }
    for (const r of records) {
      const row = document.createElement('article'),
        title = document.createElement('strong'),
        desc = document.createElement('small'),
        foot = document.createElement('footer');
      title.textContent = r.title;
      desc.textContent = `${r.kind === 'urgent' ? 'طارئ' : 'منبثق'} · ${r.page_key} · ${r.active ? 'مفعل' : 'معطل'} · الظهور: ${Number(r.display_limit) === 2 ? 'مرتان لكل مستخدم' : 'مرة واحدة لكل مستخدم'}${r.target_username ? ' · المستلم: @' + r.target_username : ''} · ${r.starts_on || 'دون بداية'} — ${r.ends_on || 'دون نهاية'}`;
      const target = document.createElement('small');
      target.textContent = 'الجمهور: ' + audience.describe(r);
      row.append(title, desc, target);
      if (r.image_url) {
        const img = document.createElement('img');
        img.src = r.image_url;
        img.alt = 'صورة الإعلان';
        img.loading = 'lazy';
        row.append(img);
      }
      const b = (txt, fn) => {
        const bt = document.createElement('button');
        bt.type = 'button';
        bt.textContent = txt;
        bt.onclick = fn;
        foot.append(bt);
        return bt;
      };
      if (permitted(r, 'update')) b('تعديل', async () => {
        form.hidden = false;
        const f = $('#overlay-form');
        for (const k of fields) {
          const el = f.elements.namedItem(k);
          if (el) el.value = r[k] ?? '';
        }
        f.elements.active.checked = r.active;
        f.elements.active.disabled = !permitted(r, r.active ? 'hide' : 'publish');
        if (f.elements.display_limit) f.elements.display_limit.value = String(r.display_limit === 2 ? 2 : 1);
        if (f.elements.recipient_username) f.elements.recipient_username.value = r.target_username || '';
        if (r.target_user_id && f.elements.recipient_username && !r.target_username) {
          const target = await db.from('profiles').select('username').eq('id', r.target_user_id).maybeSingle();
          f.elements.recipient_username.value = target.data?.username || '';
        }
        audience.set(r);
        $('#overlay-form').querySelector('details').open = Boolean(r.link_url || r.image_url);
        f.scrollIntoView({ behavior: 'smooth' });
      });
      if (permitted(r, r.active ? 'hide' : 'publish')) {
        const toggle = b(r.active ? 'إخفاء' : 'نشر', async () => {
          if (!r.active && !confirm('نشر الإعلان إلى ' + audience.describe(r) + '؟')) return;
          toggle.disabled = true;
          try {
            const result = await db.from('riwaq_overlays')
              .update({ active: !r.active, updated_at: new Date().toISOString() })
              .eq('id', r.id).eq('active', r.active).select('id').single();
            if (result.error) throw result.error;
            archiveStatus(r.active ? 'تم إخفاء الإعلان.' : 'تم نشر الإعلان.');
            await reloadAfterChange();
          } catch (error) {
            archiveStatus('تعذّر تغيير ظهور الإعلان. ' + (error.message || 'حدّث القائمة ثم حاول مجددًا.'));
          } finally {
            toggle.disabled = false;
          }
        });
      }
      if (permitted(r, 'delete')) {
        const remove = b('حذف', () => publication.remove({
          db,
          table: 'riwaq_overlays',
          id: r.id,
          button: remove,
          label: r.title,
          refresh: load,
          status: archiveStatus,
        }));
      }
      if (owner && live(r.active, r.starts_on, r.ends_on))
        publication.addPhoneButton(foot, db, 'overlay', r.id, status);
      row.append(foot);
      root.append(row);
    }
  }
  async function load() {
    const r = await pages(db, 'riwaq_overlay_archive_v73');
    if (r.error) throw r.error;
    records = r.data || [];
    if (owner && records.length) {
      const details = await db.from('riwaq_overlays').select('id,target_user_id,display_limit').in('id', records.map((row) => row.id));
      if (!details.error && details.data?.length) {
        const targetIds = [...new Set(details.data.map((row) => row.target_user_id).filter(Boolean))];
        let targetNames = new Map();
        if (targetIds.length) {
          const targets = await db.from('profiles').select('id,username').in('id', targetIds);
          if (!targets.error) targetNames = new Map((targets.data || []).map((row) => [row.id, row.username || '']));
        }
        const meta = new Map(details.data.map((row) => [row.id, row]));
        records = records.map((row) => ({ ...row, ...(meta.get(row.id) || {}), target_username: targetNames.get(meta.get(row.id)?.target_user_id) || '' }));
      }
    }
    render();
  }
  async function reloadAfterChange() {
    try {
      await load();
    } catch {
      archiveStatus('حُفظ التغيير. تعذّر تحديث القائمة تلقائيًا.');
    }
  }
  async function boot(session) {
    owner = session.owner;
    grants = (session.grants || []).filter((grant) =>
      grant.enabled && grant.permission === 'overlays'
        && (!grant.expires_at || Date.parse(grant.expires_at) > Date.now()),
    );
    if (!owner && !grants.length) throw Error('تحتاج صلاحية الإعلانات الطارئة والمنبثقة.');
    db = session.db;
    audience = await window.RiwaqAudience.mount($('#overlay-form'), db);
    form.elements.image_file.closest('label').hidden = !owner;
    form.elements.active.defaultChecked = owner;
    form.elements.active.checked = owner;
    phoneRequested = publication.phoneEditor(form, owner, () =>
      live(
        form.elements.active.checked,
        form.elements.starts_on.value,
        form.elements.ends_on.value,
      ),
    );
    newOverlay();
    $('#editor').hidden = false;
    await load();
    status('تم تحميل الإعلانات.');
  }
  for (const clear of document.querySelectorAll('[data-clear]'))
    clear.addEventListener('click', () => {
      const input = form.elements.namedItem(clear.dataset.clear);
      input.value = '';
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
  form.addEventListener('reset', () => queueMicrotask(() => {
    if (audience) newOverlay();
  }));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget,
      o = Object.fromEntries(new FormData(f).entries());
    const save = f.querySelector('[type="submit"]');
    save.disabled = true;
    try {
      const vals = {
        ...audience.read(),
        kind: o.kind,
        page_key: o.page_key,
        title: o.title.trim(),
        body: o.body.trim(),
        starts_on: o.starts_on || null,
        ends_on: o.ends_on || null,
        link_url: HTTPS(o.link_url),
        image_url: HTTPS(o.image_url),
        link_label: o.link_label.trim() || 'تفاصيل الإعلان',
        display_limit: Number(o.display_limit) === 2 ? 2 : 1,
        target_user_id: null,
        active: f.elements.namedItem('active').checked,
        updated_at: new Date().toISOString(),
      };
      const recipient = String(o.recipient_username || '').trim();
      if (recipient) {
        const target = await db.from('profiles').select('id,username').ilike('username', recipient).maybeSingle();
        if (target.error) throw target.error;
        if (!target.data) throw Error('لم نعثر على مستخدم بهذا الاسم. تحقق من اسم المستخدم.');
        vals.target_user_id = target.data.id;
      }
      const previous = o.id && records.find((record) => record.id === o.id);
      if (o.id ? (!previous || !permitted(previous, 'update') || !permitted(vals, 'update'))
        : !permitted(vals, 'create')) {
        throw Error('اختر جمهورًا ضمن النطاق الممنوح لك.');
      }
      if (vals.active && !previous?.active && !permitted(vals, 'publish')) {
        throw Error('تحتاج صلاحية النشر لهذا الجمهور. احفظ الإعلان مسوّدة.');
      }
      if (!vals.active && previous?.active && !permitted(previous, 'hide')) {
        throw Error('تحتاج صلاحية الإخفاء لهذا الجمهور.');
      }
      if (vals.starts_on && vals.ends_on && vals.ends_on < vals.starts_on)
        throw Error('نهاية الإعلان قبل بدايته');
      const imageFile = f.elements.namedItem('image_file')?.files?.[0];
      if (imageFile) {
        if (!owner) throw Error('يمكنك إرفاق صورة باستخدام رابط HTTPS.');
        const types = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
        if (!types[imageFile.type] || imageFile.size > 10 * 1024 * 1024)
          throw Error('صور PNG/JPEG/WebP فقط حتى 10MB');
        const path = crypto.randomUUID() + '.' + types[imageFile.type];
        const up = await window.RiwaqStorageUpload.upload(
          db, 'riwaq-public-media', path, imageFile, f.elements.image_file,
        );
        if (up.error) throw Error('تعذر رفع الصورة: ' + up.error.message);
        vals.image_url = db.storage.from('riwaq-public-media').getPublicUrl(path).data.publicUrl;
      }
      status('جارٍ حفظ الإعلان…');
      const savedId = await publication.save(db, 'riwaq_overlays', vals, o.id);
      const send = phoneRequested();
      f.reset();
      status(vals.active ? 'نُشر الإعلان داخل رِواق.' : 'حُفظ الإعلان مسوّدة.');
      if (send)
        status('حُفظ الإعلان داخل رِواق. ' + (await publication.phone(db, 'overlay', savedId)));
      await reloadAfterChange();
    } catch (err) {
      status('تعذر الحفظ: ' + err.message);
    } finally {
      save.disabled = false;
    }
  });
  let opening;
  const open = (session) => {
    opening ||= boot(session).catch((error) => {
      opening = null;
      status('تعذّر فتح الإعلانات: ' + error.message);
    });
  };
  if ($('#panel-overlays')) {
    document.addEventListener('riwaq:admin-panel', (event) => {
      if (event.detail.panel === 'overlays') open(event.detail);
    });
  }
})();
