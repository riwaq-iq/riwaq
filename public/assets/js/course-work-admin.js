(() => {
  'use strict';

  const kinds = { assignment: 'واجب', report: 'تقرير', research: 'بحث', software: 'برنامج المادة' };
  const states = { draft: 'مسودة', review: 'للمراجعة', published: 'منشور' };

  function text(tag, value, className) {
    const item = document.createElement(tag);
    item.textContent = value;
    if (className) item.className = className;
    return item;
  }

  function button(label, action, className = '') {
    const item = text('button', label, 'course-button ' + className);
    item.type = 'button';
    item.addEventListener('click', action);
    return item;
  }

  async function mount(host, state = {}) {
    const db = state.db || window.RiwaqDb?.get();
    if (!db) {
      host.replaceChildren(text('p', 'اتصال رِواق غير مهيأ.', 'course-status'));
      return;
    }
    host.innerHTML = `
      <p class="course-status" role="status" data-course-status></p>
      <div class="course-filters">
        <label>المادة<select data-course-subject></select></label>
        <button class="course-button primary" type="button" data-course-new>إضافة متطلب أو برنامج</button>
      </div>
      <form class="course-editor" data-course-form hidden>
        <div class="course-editor-grid">
          <label>النوع<select name="kind">
            <option value="assignment">واجب</option><option value="report">تقرير</option>
            <option value="research">بحث</option><option value="software">برنامج المادة</option>
          </select></label>
          <label>الجمهور<select name="group_id"><option value="">كل مجموعات المادة</option></select></label>
        </div>
        <label>العنوان<input name="title" maxlength="160" minlength="2" required></label>
        <label><span data-course-requirements-label>المطلوب والتعليمات</span>
          <textarea name="requirements" maxlength="6000" rows="5" required></textarea>
        </label>
        <div class="course-editor-grid">
          <label data-course-due>موعد التسليم بتوقيت بغداد<input name="due_at" type="datetime-local"></label>
          <label><span data-course-link-label>رابط التعليمات أو التسليم (اختياري)</span>
            <input name="official_url" type="url" maxlength="2048" placeholder="https://">
          </label>
        </div>
        <label data-course-install hidden>خطوات التثبيت والاستخدام (اختياري)
          <textarea name="install_notes" maxlength="6000" rows="5"></textarea>
        </label>
        <label>الحالة<select name="status"><option value="draft">مسودة</option>
          <option value="review">إرسال للمراجعة</option><option value="published">منشور</option>
        </select></label>
        <div class="course-actions">
          <button class="course-button primary" type="submit" data-course-save>حفظ</button>
          <button class="course-button" type="button" data-course-cancel>إلغاء</button>
        </div>
      </form>
      <div class="course-list course-admin-list" data-course-entries></div>`;
    const find = (selector) => host.querySelector(selector);
    const status = find('[data-course-status]');
    const selector = find('[data-course-subject]');
    const form = find('[data-course-form]');
    const fields = form.elements;
    const newButton = find('[data-course-new]');
    const saveButton = find('[data-course-save]');
    const entriesHost = find('[data-course-entries]');
    let catalog = [];
    let entries = [];
    let editing = null;
    let revision = 0;
    let busy = false;

    function say(message, error = false) {
      status.textContent = message;
      status.classList.toggle('error', error);
    }

    function selectedSubject() {
      return catalog.find((item) => item.id === selector.value);
    }

    function canCreate() {
      const subject = selectedSubject();
      const group = subject?.groups.find((item) => item.id === fields.group_id.value);
      const scope = fields.group_id.value ? group : subject;
      return Boolean(scope?.[fields.kind.value === 'software' ? 'can_create_software' : 'can_create_work']);
    }

    function syncKind() {
      const software = fields.kind.value === 'software';
      find('[data-course-due]').hidden = software;
      find('[data-course-install]').hidden = !software;
      find('[data-course-requirements-label]').textContent = software ? 'وصف البرنامج وفائدته للمادة' : 'المطلوب والتعليمات';
      find('[data-course-link-label]').textContent = software ? 'رابط الموقع الرسمي للبرنامج' : 'رابط التعليمات أو التسليم (اختياري)';
      fields.official_url.required = software;
      fields.requirements.required = !software;
      fields.due_at.disabled = software;
      fields.install_notes.disabled = !software;
      saveButton.disabled = busy || (!editing && !canCreate());
    }

    function reset() {
      editing = null;
      form.reset();
      form.hidden = true;
      fields.kind.disabled = false;
      fields.group_id.disabled = false;
      newButton.focus({ preventScroll: true });
    }

    function open(item = null) {
      const subject = selectedSubject();
      if (!subject || busy) return;
      editing = item;
      form.reset();
      fields.group_id.replaceChildren(new Option('كل مجموعات المادة', ''),
        ...subject.groups.map((group) => new Option('المجموعة ' + group.code, group.id)));
      fields.kind.disabled = Boolean(item);
      fields.group_id.disabled = Boolean(item);
      if (item) {
        for (const name of ['kind', 'group_id', 'title', 'requirements', 'official_url', 'install_notes', 'status']) {
          fields[name].value = item[name] || '';
        }
        fields.due_at.value = item.due_at
          ? new Date(new Date(item.due_at).getTime() + 10800000).toISOString().slice(0, 16)
          : '';
      }
      form.hidden = false;
      syncKind();
      fields.title.focus();
    }

    async function load() {
      const request = ++revision;
      if (!selectedSubject()) return;
      say('جارٍ تحميل المحتوى…');
      const response = await db.rpc('rq85_course_list', {
        p_subject: selector.value, p_group: null, p_manage: true,
      });
      if (request !== revision) return;
      if (response.error) throw response.error;
      entries = response.data || [];
      render();
      say('');
    }

    function render() {
      entriesHost.replaceChildren();
      if (!entries.length) {
        entriesHost.append(text('p', 'ماكو محتوى محفوظ لهذه المادة ضمن صلاحياتك.', 'course-empty'));
      }
      for (const item of entries) {
        const row = text('article', '', 'course-card');
        row.append(text('span', kinds[item.kind], 'course-kind'), text('h2', item.title),
          text('p', [states[item.status], item.group_code ? 'المجموعة ' + item.group_code : 'كل مجموعات المادة'].join(' · '), 'course-meta'),
          text('p', item.requirements || item.install_notes));
        if (item.due_at) {
          row.append(text('p', 'التسليم ' + new Date(item.due_at).toLocaleString('ar-IQ', { day:'2-digit', month:'2-digit', year:'numeric', hour:'2-digit', minute:'2-digit', timeZone: 'Asia/Baghdad' }), 'course-meta'));
        }
        const actions = text('div', '', 'course-actions');
        if (item.can_update) actions.append(button('تعديل', () => open(item)));
        if (item.can_publish && item.status !== 'published') {
          actions.append(button('نشر', (event) => changeStatus(item, 'published', event.currentTarget), 'primary'));
        }
        if (item.can_hide && item.status === 'published') {
          actions.append(button('إخفاء', (event) => changeStatus(item, 'draft', event.currentTarget)));
        }
        if (item.can_delete && (item.status !== 'published' || item.can_hide)) {
          actions.append(button('حذف', (event) => remove(item, event.currentTarget), 'danger'));
        }
        row.append(actions);
        entriesHost.append(row);
      }
      const subject = selectedSubject();
      newButton.disabled = !subject || ![subject,...subject.groups].some((scope) =>
        scope.can_create_work || scope.can_create_software);
    }

    async function savePayload(item, payload) {
      const response = await db.rpc('rq85_course_save', {
        p_id: item?.id || null, p_payload: payload, p_expected: item?.updated_at || null,
      });
      if (response.error) throw response.error;
      return response.data;
    }

    async function changeStatus(item, state, control) {
      if (busy) return;
      busy = true;
      control.disabled = true;
      try {
        await savePayload(item, { ...item, status: state });
        await load();
        say(state === 'published' ? 'نُشر المحتوى وأُضيف إشعار للطلاب المعنيين.' : 'أُخفي المحتوى عن الطلاب.');
      } catch (error) {
        say(error.message || 'تعذّر تغيير حالة المحتوى.', true);
      } finally {
        busy = false;
        control.disabled = false;
      }
    }

    async function remove(item, control) {
      if (busy || !confirm('حذف «' + item.title + '» نهائيًا؟')) return;
      busy = true;
      control.disabled = true;
      try {
        const response = await db.rpc('rq85_course_delete', { p_id: item.id, p_expected: item.updated_at });
        if (response.error) throw response.error;
        if (editing?.id === item.id) reset();
        await load();
        say('حُذف المحتوى.');
      } catch (error) {
        say(error.message || 'تعذّر حذف المحتوى.', true);
      } finally {
        busy = false;
        control.disabled = false;
      }
    }

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (busy || (!editing && !canCreate())) return;
      busy = true;
      saveButton.disabled = true;
      selector.disabled = true;
      newButton.disabled = true;
      try {
        const software = fields.kind.value === 'software';
        const payload = {
          subject_id: selector.value, group_id: fields.group_id.value || null,
          kind: fields.kind.value, title: fields.title.value.trim(),
          requirements: fields.requirements.value.trim(),
          due_at: !software && fields.due_at.value
            ? new Date(fields.due_at.value + '+03:00').toISOString() : null,
          official_url: fields.official_url.value.trim() || null,
          install_notes: software ? fields.install_notes.value.trim() : '',
          status: fields.status.value,
        };
        await savePayload(editing, payload);
        reset();
        await load();
        say(payload.status === 'published'
          ? 'حُفظ المحتوى ونُشر للطلاب المعنيين مع إشعار.'
          : 'حُفظ المحتوى ' + (payload.status === 'review' ? 'وأُرسل للمراجعة.' : 'كمسودة.'));
      } catch (error) {
        say(error.message || 'تعذّر حفظ المحتوى.', true);
      } finally {
        busy = false;
        selector.disabled = false;
        render();
        syncKind();
      }
    });

    fields.kind.addEventListener('change', syncKind);
    fields.group_id.addEventListener('change', syncKind);
    newButton.addEventListener('click', () => open());
    find('[data-course-cancel]').addEventListener('click', () => { if (!busy) reset(); });
    selector.addEventListener('change', () => {
      if (busy) return;
      reset();
      load().catch((error) => say(error.message || 'تعذّر تحميل المحتوى.', true));
    });

    try {
      const identity = await db.auth.getUser();
      const initialId = identity.data?.user?.id || null;
      db.auth.onAuthStateChange((event,session) => {
        if ((session?.user?.id || null) !== initialId) location.reload();
      });
      if (!identity.data?.user) {
        say('سجّل الدخول من لوحة الإدارة لإدارة المحتوى.', true);
        newButton.disabled = true;
        return;
      }
      say('جارٍ التحقق من المواد والصلاحيات…');
      const response = await db.rpc('rq85_course_catalog', { p_manage: true });
      if (response.error) throw response.error;
      catalog = response.data || [];
      selector.replaceChildren(...catalog.map((item) => new Option(item.name, item.id)));
      if (!catalog.length) {
        newButton.disabled = true;
        say('لا توجد مواد ضمن الصلاحيات الممنوحة لحسابك.');
        return;
      }
      await load();
    } catch (error) {
      newButton.disabled = true;
      say(error.message || 'تعذّر تحميل الإدارة. تحقق من الاتصال وترقية قاعدة البيانات.', true);
    }
  }

  window.RiwaqCourseAdmin = { mount };
  const host = document.getElementById('course-admin-host');
  if (host) mount(host);
})();
