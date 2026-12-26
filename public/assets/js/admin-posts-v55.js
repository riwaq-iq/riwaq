/* نماذج مستقلة للأحداث والمصادر والأسئلة السابقة في لوحة الإدارة. */
(() => {
  'use strict';

  const template = document.getElementById('rv60-post-template');
  const publication = window.RiwaqPublication;
  if (!template) return;

  for (const panel of document.querySelectorAll('[data-post-panel]')) createPanel(panel);

  function createPanel(panel) {
    const mode = panel.dataset.postPanel;
    const isEvent = mode === 'events';
    const kind = { events: 'event', resources: 'resource', past_papers: 'old_exam' }[mode];
    panel.append(template.content.cloneNode(true));

    let db,
      phoneRequested = () => false;
    const form = panel.querySelector('[data-post-form]');
    const output = panel.querySelector('[data-post-list]');
    const status = (message) => {
      panel.querySelector('[data-post-status]').textContent = message;
    };
    const poll = isEvent ? publication.editor(form) : null;
    if (!isEvent) form.querySelector('[data-poll-editor]').hidden = true;

    let records = [];
    let grants = [];
    let isOwner = false;
    let departments = [];
    let stages = [];
    let audience,
      subjects = [];
    let sessionId = null,
      opening = null;
    const canCreate = () =>
      isOwner ||
      grants.some((grant) => grant.enabled && grant.permission === mode && grant.can_create);

    const actions = ['can_view', 'can_create', 'can_update', 'can_hide', 'can_publish', 'can_delete'];
    const required = {
      view: 'can_view',
      create: 'can_create',
      update: 'can_update',
      hide: 'can_hide',
      publish: 'can_publish',
      delete: 'can_delete',
    };

    function match(row, grant) {
      const keys = ['university_id', 'department_id', 'stage_id', 'shift', 'group_code'];
      return keys.every((key) => !grant[key] || String(row[key] || '') === String(grant[key]));
    }
    function permitted(row, action) {
      return (
        isOwner ||
        grants.some(
          (g) =>
            g.enabled && (!g.expires_at || Date.parse(g.expires_at) > Date.now()) && g.permission === mode && g[required[action]] === true && match(row, g),
        )
      );
    }
    function secureLink(value) {
      if (!value) return null;
      const url = new URL(value);
      if (url.protocol !== 'https:') throw new Error('تقبل الروابط HTTPS فقط.');
      return url.href;
    }
    const baghdadDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Baghdad' });
    function formatDate(date, end = false, previous = null) {
      if (!date) return null;
      if (previous && date === baghdadDate.format(new Date(previous))) return previous;
      return new Date(`${date}T${end ? '23:59:59' : '00:00:00'}+03:00`).toISOString();
    }
    function optionValues(element, values, placeholder) {
      const options = [{ name: placeholder, id: '' }, ...values];
      if (
        element.options.length === options.length &&
        options.every(
          ({ id, name }, index) =>
            element.options[index].value === String(id) && element.options[index].text === name,
        )
      )
        return;
      element.replaceChildren(...options.map(({ name, id }) => new Option(name, id)));
    }
    // القسم والمرحلة والمادة المرتبطة بالمصدر
    function refreshSubjects(selection = {}) {
      const {
        subject_department: department,
        subject_stage: stage,
        subject_id: subject,
      } = form.elements;
      const departmentId = selection.department_id ?? department.value;
      const stageId = selection.stage_id ?? stage.value;
      const subjectId = selection.subject_id ?? subject.value;
      const canEdit = (sub) =>
        permitted(subjectScope(sub), 'create') || permitted(subjectScope(sub), 'update');
      const scopeOfStage = (id) => stages.find((item) => item.id === id)?.department_id;
      const availableDepartments = isOwner
        ? departments
        : departments.filter((dep) =>
            subjects.some(
              (sub) =>
                (sub.academic_department_id || scopeOfStage(sub.academic_stage_id)) === dep.id &&
                canEdit(sub),
            ),
          );
      optionValues(department, availableDepartments, 'اختر القسم');
      const currentDepartment = availableDepartments.some((dep) => dep.id === departmentId)
        ? departmentId
        : '';
      if (department.value !== currentDepartment) department.value = currentDepartment;
      const availableStages = stages.filter((item) => item.department_id === department.value);
      optionValues(stage, availableStages, department.value ? 'اختر المرحلة' : 'اختر القسم أولًا');
      const currentStage = availableStages.some((item) => item.id === stageId)
        ? stageId
        : availableStages.length === 1
          ? availableStages[0].id
          : '';
      if (stage.value !== currentStage) stage.value = currentStage;
      stage.disabled = !department.value || !availableStages.length;
      const availableSubjects = subjects.filter(
        (sub) =>
          stage.value &&
          sub.academic_stage_id === stage.value &&
          (sub.academic_department_id || scopeOfStage(sub.academic_stage_id)) ===
            department.value &&
          canEdit(sub),
      );
      optionValues(
        subject,
        availableSubjects.map((sub) => ({
          id: sub.id,
          name: [
            sub.name,
            sub.semester && 'فصل ' + sub.semester,
            { morning: 'صباحي', evening: 'مسائي' }[sub.study_shift],
            sub.group_code,
          ]
            .filter(Boolean)
            .join(' · '),
        })),
        stage.value ? 'اختر المادة' : 'اختر المرحلة أولًا',
      );
      subject.value = availableSubjects.some((item) => item.id === subjectId) ? subjectId : '';
      subject.disabled = !availableSubjects.length;
      form.querySelector('[data-subject-hint]').textContent =
        stage.value && !availableSubjects.length
          ? 'لا توجد مواد متاحة لهذه المرحلة. تأكد من ربط المادة بالقسم والمرحلة في المواد الدراسية.'
          : department.value && !availableStages.length
            ? 'لا توجد مراحل لهذا القسم. أضف المرحلة من الهيكل الدراسي.'
            : '';
    }
    function subjectScope(sub) {
      return {
        subject_id: sub.id,
        university_id: sub.university_id,
        department_id: sub.academic_department_id,
        stage_id: sub.academic_stage_id,
        shift: sub.study_shift,
        group_code: sub.group_code,
        room_id: null,
      };
    }
    function setMode() {
      const resource = !isEvent;
      form.querySelector('[data-subject-scope]').hidden = !resource;
      const celebrationOption = form.querySelector('[data-celebration-option]');
      if (celebrationOption) celebrationOption.hidden = !isEvent;
      for (const field of ['subject_department', 'subject_stage', 'subject_id'])
        form.elements[field].required = resource;
      audience?.disable(resource);
    }
    // إفراغ النموذج وفتح منشور للتعديل
    function reset() {
      form.reset();
      form.elements.id.value = '';
      if (form.elements.is_celebration) form.elements.is_celebration.checked = false;
      poll?.set();
      form.querySelectorAll('details').forEach((section) => {
        section.open = false;
      });
      refreshSubjects({ department_id: '', stage_id: '', subject_id: '' });
      audience?.set();
      form.elements.published.disabled = !isOwner && !grants.some((g) => g.enabled && g.can_publish);
      if (form.elements.published.disabled) form.elements.published.checked = false;
      setMode();
    }
    function startEdit(row) {
      form.hidden = false;
      form.reset();
      for (const field of [
        'id',
        'kind',
        'title',
        'body',
        'department_id',
        'shift',
        'group_code',
        'link_url',
        'link_label',
        'link_icon',
        'button_shape',
        'button_style',
        'image_url',
        'file_url',
        'is_celebration',
      ]) {
        const input = form.elements.namedItem(field);
        if (input && input.type !== 'checkbox') input.value = row[field] || '';
      }
      if (form.elements.is_celebration) form.elements.is_celebration.checked = row.is_celebration === true;
      const subject = subjects.find((item) => item.id === row.subject_id);
      refreshSubjects(subject ? subjectScope(subject) : row);
      audience.set(row);
      poll?.set(row);
      setMode();
      form.elements.namedItem('published').checked = row.published === true;
      form.elements.namedItem('published').disabled = !permitted(row, row.published ? 'hide' : 'publish');
      form.elements.namedItem('pinned').checked = row.pinned === true;
      const dates = [
        ['publish_date', row.publish_at],
        ['expires_date', row.expires_at],
      ];
      for (const [field, value] of dates) {
        form.elements.namedItem(field).value = value ? baghdadDate.format(new Date(value)) : '';
      }
      form.querySelectorAll('details').forEach((section) => {
        section.open = true;
      });
      form.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }
    function button(text, callback, className = 'button button-secondary') {
      const control = document.createElement('button');
      control.type = 'button';
      control.className = className;
      control.textContent = text;
      control.addEventListener('click', callback);
      return control;
    }
    // عرض المنشورات والأوامر المتاحة
    function render() {
      form.hidden = !canCreate() && !form.elements.id.value;
      output.replaceChildren();
      const visible = records
        .filter((row) => row.kind === kind)
        .filter((r) =>
          actions.some((flag) => {
            const action = flag.slice(4);
            return permitted(r, action);
          }),
        );
      if (!visible.length) {
        const p = document.createElement('p');
        p.textContent = isEvent ? 'لا توجد أحداث.' : kind === 'old_exam' ? 'لا توجد أسئلة سابقة.' : 'لا توجد مصادر دراسية.';
        output.append(p);
        return;
      }
      for (const row of visible) {
        const article = document.createElement('article');
        const name = document.createElement('h3');
        name.textContent = row.title;
        const meta = document.createElement('p');
        meta.textContent = `${row.is_celebration ? 'مناسبة احتفالية · ' : ''}${{ event: 'حدث', resource: 'مصدر دراسي', old_exam: 'أسئلة سابقة' }[row.kind]} · ${row.published ? 'منشور' : 'مسودة'} · ${subjects.find((item) => item.id === row.subject_id)?.name || row.group_code || 'كل المجموعات'}`;
        article.append(name, meta);
        if (row.body) {
          const summary = document.createElement('p');
          summary.textContent = row.body;
          article.append(summary);
        }
        const controls = document.createElement('div');
        controls.className = 'rv55-actions';
        if (permitted(row, 'update')) controls.append(button('تعديل', () => startEdit(row)));
        if (permitted(row, row.published ? 'hide' : 'publish'))
          controls.append(
            button(row.published ? 'إخفاء' : 'نشر', async () => {
              const result = await db
                .from('riwaq_posts')
                .update({ published: !row.published })
                .eq('id', row.id);
              if (result.error) return status(result.error.message);
              await load();
            }),
          );
        if (permitted(row, 'delete'))
          controls.append(
            button('حذف', async () => {
              if (!confirm(`حذف «${row.title}» نهائيًا؟`)) return;
              const result = await db.from('riwaq_posts').delete().eq('id', row.id);
              if (result.error) return status(result.error.message);
              await load();
            }),
          );
        if (isEvent && isOwner) {
          if (publication.live(row.published, row.publish_at, row.expires_at))
            publication.addPhoneButton(controls, db, 'event', row.id, status);
          publication.addResults(article, db, 'event', row);
        }
        article.append(controls);
        output.append(article);
      }
    }
    async function load() {
      const response = await db
        .from('riwaq_posts')
        .select('*')
        .eq('kind', kind)
        .order('created_at', { ascending: false })
        .limit(200);
      if (response.error) throw response.error;
      records = response.data || [];
      render();
    }
    form.querySelector('[data-new-post]').addEventListener('click', () => {
      reset();
      render();
    });
    for (const field of ['subject_department', 'subject_stage']) {
      form.elements[field].addEventListener('change', () =>
        refreshSubjects(
          field === 'subject_department' ? { stage_id: '', subject_id: '' } : { subject_id: '' },
        ),
      );
    }
    // التحقق من المنشور وحفظه
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const saveButton = form.querySelector('[type="submit"]');
      saveButton.disabled = true;
      try {
        const data = Object.fromEntries(new FormData(form).entries());
        const id = data.id;
        const original = id ? records.find((row) => String(row.id) === String(id)) : null;
        if (id && !original) throw new Error('المنشور المراد تعديله غير موجود.');
        const subject =
          !isEvent && subjects.find((item) => item.id === data.subject_id);
        if (!isEvent && !subject) throw Error('اختر القسم والمرحلة والمادة أولًا.');
        const payload = {
          ...poll?.read(),
          kind,
          title: String(data.title || '').trim(),
          body: String(data.body || '').trim(),
          link_url: secureLink(data.link_url),
          image_url: secureLink(data.image_url),
          file_url: secureLink(data.file_url),
          link_label: String(data.link_label || '').trim() || 'عرض التفاصيل',
          link_icon: String(data.link_icon || '').trim() || '↗',
          button_style: data.button_style || 'primary',
          button_shape: data.button_shape || 'rounded',
          ...(subject ? subjectScope(subject) : { ...audience.read(), subject_id: null }),
          published: form.elements.namedItem('published').checked,
          pinned: form.elements.namedItem('pinned').checked,
          is_celebration: isEvent && form.elements.namedItem('is_celebration')?.checked === true,
          publish_at: formatDate(data.publish_date, false, original?.publish_at),
          expires_at: formatDate(data.expires_date, true, original?.expires_at),
          updated_at: new Date().toISOString(),
        };
        if (!payload.title) throw new Error('اكتب عنوان المنشور.');
        if (payload.stage_id && !payload.department_id) throw new Error('اختر القسم قبل المرحلة.');
        if (payload.expires_at && payload.publish_at && payload.expires_at < payload.publish_at)
          throw new Error('تاريخ الانتهاء يسبق تاريخ النشر.');
        if (original) {
          for (const field of ['link_icon', 'button_style', 'button_shape'])
            payload[field] = original[field] || payload[field];
        }
        if (
          !permitted(original || payload, id ? 'update' : 'create') ||
          (id && !permitted(payload, 'update'))
        )
          throw new Error('ليس لديك صلاحية الحفظ في هذا النطاق.');
        if (payload.published !== Boolean(original?.published) &&
            !permitted(payload, payload.published ? 'publish' : 'hide')) {
          if (original) throw Error('استخدم زر النشر أو الإخفاء إذا كانت الصلاحية متاحة لحسابك.');
          payload.published = false;
        }
        // In addition to the interface, the database must verify the old and new scopes using RLS.
        const file = form.elements.namedItem('upload_file')?.files?.[0];
        if (file) {
          if (!isOwner)
            throw new Error('رفع الملفات من الجهاز يتطلب حساب المالك. استخدم رابط HTTPS.');
          const extension = {
            'image/png': 'png',
            'image/jpeg': 'jpg',
            'image/webp': 'webp',
            'application/pdf': 'pdf',
          }[file.type];
          if (!extension || file.size > 10 * 1024 * 1024)
            throw new Error('يمكن رفع صور PNG/JPG/WEBP أو PDF حتى 10 ميغابايت.');
          const name = crypto.randomUUID() + '.' + extension;
          const uploaded = await window.RiwaqStorageUpload.upload(
            db, 'riwaq-public-media', name, file, form,
          );
          if (uploaded.error) throw uploaded.error;
          const publicUrl = db.storage.from('riwaq-public-media').getPublicUrl(name).data.publicUrl;
          if (file.type === 'application/pdf') payload.file_url = publicUrl;
          else payload.image_url = publicUrl;
        }
        const query = id
          ? db.from('riwaq_posts').update(payload).eq('id', id)
          : db.from('riwaq_posts').insert(payload);
        const result = await query.select('id').single();
        if (result.error) throw result.error;
        const send = phoneRequested();
        reset();
        status('حُفظ المنشور داخل رِواق.');
        if (send)
          status(
            'حُفظ المنشور داخل رِواق. ' + (await publication.phone(db, 'event', result.data.id)),
          );
        await load();
      } catch (error) {
        status(`تعذر الحفظ: ${error.message}`);
      } finally {
        saveButton.disabled = false;
      }
    });
    // تحميل بيانات القسم عند فتحه
    async function init(session) {
      db = session.db;
      isOwner = session.owner;
      grants = session.grants.filter((grant) => grant.permission === mode);
      if (!isOwner && !grants.some((grant) => actions.some((action) => grant[action])))
        return status('حسابك لا يملك صلاحية هذا القسم.');
      if (!isEvent) await loadSubjectCatalog();
      audience = await window.RiwaqAudience.mount(form, db);
      form.elements.upload_file.closest('label').hidden = !isOwner;
      if (isEvent) {
        phoneRequested = publication.phoneEditor(form, isOwner, () =>
          publication.live(
            form.elements.published.checked,
            formatDate(form.elements.publish_date.value),
            formatDate(form.elements.expires_date.value, true),
          ),
        );
      }
      reset();
      await load();
    }
    async function loadSubjectCatalog() {
      const [lookup, selected] = await Promise.all([
        window.RiwaqAudience.load(db),
        db
          .from('subjects')
          .select(
            'id,name,semester,university_id,academic_department_id,academic_stage_id,study_shift,group_code',
          )
          .order('name'),
      ]);
      if (selected.error) throw selected.error;
      ({ departments, stages } = lookup);
      subjects = selected.data || [];
    }
    document.addEventListener('riwaq:admin-panel', (event) => {
      const session = event.detail;
      if (session.panel !== mode || opening) return;
      if (sessionId === session.user.id) {
        if (!isEvent)
          loadSubjectCatalog()
            .then(() => refreshSubjects())
            .catch((error) => status('تعذّر تحديث قائمة المواد: ' + error.message));
        return;
      }
      form.hidden = true;
      opening = init(session)
        .then(() => {
          sessionId = session.user.id;
        })
        .catch((error) => status('تعذّر فتح القسم: ' + error.message))
        .finally(() => {
          opening = null;
        });
    });
  }
})();
