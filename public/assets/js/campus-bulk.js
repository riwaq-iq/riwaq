(() => {
  'use strict';
  const C = window.RiwaqCampus;
  const form = document.getElementById('campus-bulk-form');
  if (!C || !form) return;

  const fields = form.elements;
  const host = document.getElementById('campus-bulk-rows');
  const status = document.getElementById('campus-bulk-status');
  const commonSubjectLabel = form.querySelector('[data-bulk-common-subject]');
  let state = null;
  let files = [];
  let subjects = [];

  const tell = (message) => { status.textContent = message || ''; };
  const mode = () => fields.subject_mode.value || 'single';
  const normalize = (value) => String(value || '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLocaleLowerCase('ar');
  const subjectById = (id) => subjects.find((row) => String(row.id) === String(id));
  const needed = (action, row, module = 'notes') => Boolean(state?.owner) || Boolean(row &&
    (state?.grants || []).some((grant) => grant.enabled && grant.permission === module &&
      (!grant.expires_at || Date.parse(grant.expires_at) > Date.now()) && grant['can_' + action] === true &&
      (!grant.university_id || grant.university_id === row.university_id) &&
      (!grant.department_id || grant.department_id === row.academic_department_id) &&
      (!grant.stage_id || grant.stage_id === row.academic_stage_id) &&
      (!grant.shift || grant.shift === row.study_shift) &&
      (!grant.group_code || grant.group_code === row.group_code) &&
      (!grant.subject_id || grant.subject_id === row.id)));

  function fillSubjectSelect(select, selected = '') {
    select.replaceChildren(new Option('اختر المادة', ''),
      ...subjects.map((row) => new Option(row.name, row.id)));
    if (selected && subjects.some((row) => String(row.id) === String(selected))) select.value = selected;
  }

  function parseLinks() {
    const lines = String(fields.pdf_links.value || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    if (!lines.length) return [];
    if (lines.length > 30) throw new Error('الحد الأقصى ٣٠ رابطاً في الدفعة الواحدة.');
    return lines.map((line, index) => {
      const parts = line.split('|').map(part => part.trim());
      let subject, title, url, sortRaw;
      if (mode() === 'single') {
        if (parts.length < 2 || parts.length > 3) throw new Error('السطر ' + (index + 1) + ': استخدم عنوان الملزمة | الرابط | ترتيب الظهور (اختياري).');
        subject = subjectById(fields.subject.value);
        [title, url, sortRaw] = parts;
      } else {
        if (parts.length < 3 || parts.length > 4) throw new Error('السطر ' + (index + 1) + ': استخدم اسم المادة | عنوان الملزمة | الرابط | ترتيب الظهور (اختياري).');
        const subjectName = normalize(parts[0]);
        const matches = subjects.filter(row => normalize(row.name) === subjectName);
        if (matches.length !== 1) throw new Error('اسم المادة في السطر ' + (index + 1) + ' غير موجود أو غير فريد؛ اكتب اسم المادة كما تظهر في القائمة.');
        subject = matches[0];
        [, title, url, sortRaw] = parts;
      }
      let parsed;
      try { parsed = new URL(url); } catch { throw new Error('الرابط في السطر ' + (index + 1) + ' غير صحيح.'); }
      const sort_order = sortRaw ? Number(sortRaw) : index + 1;
      if (!subject || !title || title.length > 160 || parsed.protocol !== 'https:' || parsed.href.length > 2048 || parsed.username || parsed.password || !Number.isInteger(sort_order) || sort_order < 0) {
        throw new Error('تحقق من العنوان ورابط HTTPS وترتيب الظهور في السطر ' + (index + 1) + '.');
      }
      const file_type = parsed.pathname.toLowerCase().endsWith('.pdf') ? 'PDF' :
        ['drive.google.com','docs.google.com'].includes(parsed.hostname) ? 'Drive' : 'Link';
      return { subject_id: subject.id, title, url: parsed.href, file_type, sort_order, subject };
    });
  }

  function fileSelections() {
    if (!files.length) return [];
    return files.map((file, index) => {
      const title = host.querySelector(`[data-bulk-title="${index}"]`)?.value.trim() || '';
      const subjectId = mode() === 'single'
        ? fields.subject.value
        : host.querySelector(`[data-bulk-subject="${index}"]`)?.value || '';
      return { file, title, subject: subjectById(subjectId) };
    });
  }

  function selectedSubjects() {
    if (files.length) return fileSelections().map((item) => item.subject).filter(Boolean);
    if (String(fields.pdf_links.value || '').trim()) {
      try { return parseLinks().map((item) => item.subject); } catch { return []; }
    }
    const common = subjectById(fields.subject.value);
    return common ? [common] : [];
  }

  function syncPermissions() {
    const rows = selectedSubjects();
    const complete = files.length
      ? fileSelections().every((item) => item.title && item.subject)
      : String(fields.pdf_links.value || '').trim()
        ? (() => { try { return parseLinks().length > 0; } catch { return false; } })()
        : Boolean(subjectById(fields.subject.value));
    const unique = [...new Map(rows.map((row) => [String(row.id), row])).values()];
    const canPublish = complete && unique.length > 0 && unique.every((row) => needed('publish', row));
    fields.publish.disabled = !canPublish;
    if (!canPublish) fields.publish.checked = false;
    const canOffline = files.length > 0 && complete && unique.length > 0 &&
      unique.every((row) => needed('create', row, 'campus_file')) &&
      (!fields.publish.checked || unique.every((row) => needed('publish', row, 'campus_file')));
    fields.offline.disabled = !canOffline;
    if (!canOffline) fields.offline.checked = false;
  }

  function renderFileRows() {
    const priorTitles = [...host.querySelectorAll('[data-bulk-title]')].map((input) => input.value);
    const priorSubjects = [...host.querySelectorAll('[data-bulk-subject]')].map((select) => select.value);
    host.replaceChildren();
    files.forEach((file, index) => {
      const row = document.createElement('div');
      row.className = 'campus-bulk-item';
      const titleLabel = document.createElement('label');
      titleLabel.append(document.createTextNode('عنوان الملزمة · ' + file.name));
      const title = document.createElement('input');
      title.type = 'text';
      title.required = true;
      title.maxLength = 160;
      title.dataset.bulkTitle = String(index);
      title.value = priorTitles[index] || file.name.replace(/\.pdf$/i, '').slice(0, 160);
      titleLabel.append(title);
      row.append(titleLabel);
      if (mode() === 'per_item') {
        const subjectLabel = document.createElement('label');
        subjectLabel.append(document.createTextNode('المادة التابعة لها'));
        const select = document.createElement('select');
        select.required = true;
        select.dataset.bulkSubject = String(index);
        fillSubjectSelect(select, priorSubjects[index] || '');
        subjectLabel.append(select);
        row.append(subjectLabel);
      }
      host.append(row);
    });
    syncPermissions();
  }

  async function reload() {
    if (!state) return;
    const scope = window.RiwaqAdminScope?.get();
    if (!scope) return;
    try {
      const all = await C.query(state.db.from('subjects').select('*')
        .eq('academic_department_id', scope.academic_department_id)
        .eq('academic_stage_id', scope.academic_stage_id)
        .eq('study_shift', scope.study_shift).order('name'));
      subjects = (all || []).filter((row) => needed('create', row));
      fillSubjectSelect(fields.subject);
      form.closest('details').hidden = !subjects.length;
      fields.subject.required = mode() === 'single';
      if (!subjects.length) tell('لا توجد مادة ضمن نطاقك تملك صلاحية إضافة الملازم إليها.');
      renderFileRows();
      syncPermissions();
    } catch (error) { tell(error.message || 'تعذر تحميل المواد.'); }
  }

  document.addEventListener('riwaq:admin-panel', (event) => {
    if (event.detail?.panel === 'notes') { state = event.detail; reload(); }
  });
  document.addEventListener('riwaq:scope-changed', () => {
    if (!document.getElementById('panel-notes')?.hidden) reload();
  });

  fields.subject_mode.addEventListener('change', () => {
    const perItem = mode() === 'per_item';
    commonSubjectLabel.hidden = perItem;
    fields.subject.required = !perItem;
    document.getElementById('campus-bulk-link-help').textContent = perItem
      ? 'كل سطر: اسم المادة | عنوان الملزمة | رابط HTTPS | ترتيب الظهور (اختياري). استخدم اسم المادة كما تظهر في القائمة.'
      : 'كل سطر: عنوان الملزمة | رابط HTTPS | ترتيب الظهور (اختياري). تُسند كل الروابط إلى المادة المختارة أعلاه.';
    renderFileRows();
    syncPermissions();
  });
  fields.subject.addEventListener('change', syncPermissions);
  fields.publish.addEventListener('change', syncPermissions);
  fields.pdf_links.addEventListener('input', syncPermissions);
  fields.pdfs.addEventListener('change', () => {
    files = [...fields.pdfs.files];
    if (files.length > 12) {
      files = [];
      fields.pdfs.value = '';
      host.replaceChildren();
      tell('اختر ١٢ ملفاً أو أقل في الدفعة الواحدة.');
      syncPermissions();
      return;
    }
    renderFileRows();
    tell(files.length ? 'تم اختيار ' + files.length + ' ملف؛ راجع عنوان ومادة كل ملزمة.' : '');
  });
  host.addEventListener('input', syncPermissions);
  host.addEventListener('change', syncPermissions);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const publish = fields.publish.checked;
    const offline = fields.offline.checked;
    const linkText = String(fields.pdf_links.value || '').trim();
    if (files.length && linkText) return tell('نفّذ دفعة الملفات أو دفعة الروابط بشكل منفصل حتى تبقى نتيجة الحفظ واضحة.');
    if (!files.length && !linkText) return tell('اختر ملفات PDF أو أدخل روابط الملزمات.');

    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    const uploaded = [];
    let bucket = null;
    try {
      if (linkText) {
        const links = parseLinks();
        if (!links.length) throw new Error('أدخل رابطاً واحداً على الأقل.');
        for (const item of links) {
          if (!needed('create', item.subject)) throw new Error('لا تملك صلاحية إضافة ملزمة إلى المادة: ' + item.subject.name);
          if (publish && !needed('publish', item.subject)) throw new Error('لا تملك صلاحية نشر الملزمات في المادة: ' + item.subject.name);
        }
        tell('جارٍ حفظ ' + links.length + ' رابط…');
        await C.query(state.db.rpc('riwaq_batch_note_links_multi_v127', {
          p_items: links.map(({ subject_id, title, url, file_type, sort_order }) => ({ subject_id, title, url, file_type, sort_order })),
          p_publish: publish,
        }));
        tell(publish ? 'تم حفظ ونشر دفعة الروابط.' : 'تم حفظ دفعة الروابط مخفية للمراجعة؛ لم تظهر للطلاب.');
        fields.pdf_links.value = '';
        fields.subject.value = '';
        fields.publish.checked = false;
        syncPermissions();
        document.dispatchEvent(new Event('riwaq:bulk-notes-saved'));
        return;
      }

      const selections = fileSelections();
      if (!selections.length || selections.some((item) => !item.title || !item.subject))
        throw new Error('أكمل عنوان ومادة كل ملف قبل الرفع.');
      for (const item of selections) {
        if (!needed('create', item.subject)) throw new Error('لا تملك صلاحية إضافة ملزمة إلى المادة: ' + item.subject.name);
        if (publish && !needed('publish', item.subject)) throw new Error('لا تملك صلاحية نشر الملزمات في المادة: ' + item.subject.name);
        if (offline && !needed('create', item.subject, 'campus_file')) throw new Error('لا تملك صلاحية إعداد الحفظ دون إنترنت للمادة: ' + item.subject.name);
        if (offline && publish && !needed('publish', item.subject, 'campus_file')) throw new Error('لا تملك صلاحية نشر ملفات الحفظ دون إنترنت للمادة: ' + item.subject.name);
      }

      const root = new URL(window.PORTAL_CONFIG.SUPABASE_URL).origin;
      const user = state.user.id;
      bucket = state.db.storage.from('riwaq-study-pdf');
      for (const [index, item] of selections.entries()) {
        if (item.file.size > 50 * 1048576 || await item.file.slice(0, 5).text() !== '%PDF-')
          throw new Error('كل ملف يجب أن يكون PDF حقيقياً وألا يتجاوز ٥٠ ميغابايت.');
        tell('رفع الملف ' + (index + 1) + ' من ' + selections.length + '…');
        const path = user + '/' + crypto.randomUUID() + '.pdf';
        await C.query(window.RiwaqStorageUpload.upload(
          state.db, 'riwaq-study-pdf', path, item.file, fields.pdfs,
          'رفع الملف ' + (index + 1) + ' من ' + selections.length,
        ));
        uploaded.push({
          subject_id: item.subject.id,
          path,
          title: item.title,
          size_mb: Math.round(item.file.size / 104857.6) / 10,
        });
      }
      tell('جارٍ ربط الملفات بالمواد المحددة…');
      await C.query(state.db.rpc('riwaq_batch_notes_multi_v121', {
        p_items: uploaded,
        p_root: root,
        p_publish: publish,
        p_offline: offline,
      }));
      tell(publish ? 'تم حفظ ونشر دفعة الملفات في المواد المحددة.' : 'تم حفظ دفعة الملفات مخفية للمراجعة؛ لم تظهر للطلاب.');
      files = [];
      fields.pdfs.value = '';
      fields.pdf_links.value = '';
      fields.subject.value = '';
      fields.publish.checked = false;
      fields.offline.checked = false;
      host.replaceChildren();
      syncPermissions();
      document.dispatchEvent(new Event('riwaq:bulk-notes-saved'));
    } catch (error) {
      if (uploaded.length && bucket) await bucket.remove(uploaded.map((item) => item.path)).catch(() => {});
      tell(error.message || 'تعذّر حفظ الدفعة.');
    } finally {
      button.disabled = false;
    }
  });
})();
