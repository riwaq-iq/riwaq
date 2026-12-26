(() => {
  'use strict';

  const modules = {
    materials: 'المواد الدراسية',
    notes: 'الملازم والملفات',
    timetable: 'الجدول الأسبوعي',
    exams: 'الامتحانات',
    assignments: 'الواجبات',
    rooms: 'القاعات',
    events: 'الأحداث',
    resources: 'المصادر الدراسية',
    past_papers: 'الأسئلة السابقة',
    notices: 'الإشعارات',
    announcements: 'الإعلانات العادية',
    overlays: 'الإعلانات الطارئة والمنبثقة',
    reports: 'بلاغات الطلاب واقتراحاتهم',
  };
  const campusModules = window.RiwaqCampus.permissions;
  const operations = {
    can_view: 'العرض',
    can_create: 'الإضافة',
    can_update: 'التعديل',
    can_publish: 'النشر',
    can_hide: 'الإخفاء',
    can_delete: 'الحذف',
  };
  const scopes = ['university_id', 'department_id', 'stage_id', 'shift', 'group_code'];
  const shifts = { morning: 'صباحي', evening: 'مسائي' };
  const moduleLabel = (key) => modules[key] || campusModules[key] || {
    review: 'المراجعة', services: 'الخدمات (تفويض سابق)',
    study_moderation: 'مراجعة المشاركات (تفويض سابق)',
  }[key] || 'قسم إداري سابق';
  const scopeKey = (rule) => JSON.stringify(scopes.map((key) => rule[key] || null));

  function element(tag, text = '', className = '') {
    const result = document.createElement(tag);
    result.textContent = text;
    if (className) result.className = className;
    return result;
  }

  function button(label, action, primary = false) {
    const control = element(
      'button',
      label,
      'button ' + (primary ? 'button-primary' : 'button-secondary'),
    );
    control.type = 'button';
    control.addEventListener('click', action);
    return control;
  }

  async function data(query) {
    const result = await query;
    if (result.error) throw result.error;
    return result.data;
  }

  async function readCatalog(db) {
    const [departments, stages, groups, subjects] = await Promise.all([
      data(db.from('academic_departments').select('id,name,university_id,active').order('name')),
      data(db.from('academic_stages').select('id,name,department_id,active').order('sort_order')),
      data(db.from('academic_groups').select('id,code,stage_id,shift,active').order('sort_order')),
      data(db.from('subjects').select('id,name,semester,university_id,academic_department_id,academic_stage_id,study_shift,group_code').order('name')),
    ]);
    return { departments, stages, groups, subjects };
  }

  function scopeLabel(rule, catalog) {
    const department = catalog.departments.find((item) => item.id === rule.department_id)?.name;
    const stage = catalog.stages.find((item) => item.id === rule.stage_id)?.name;
    return (
      [
        department || (rule.department_id && 'قسم محفوظ'),
        stage || (rule.stage_id && 'مرحلة محفوظة'),
        shifts[rule.shift],
        rule.group_code && 'المجموعة ' + rule.group_code,
      ]
        .filter(Boolean)
        .join(' · ') || (rule.university_id ? 'النطاق المحفوظ' : 'جميع الأقسام')
    );
  }

  const visibilityModules = new Set([
    'materials', 'notes', 'timetable', 'exams', 'assignments', 'events', 'resources', 'past_papers', 'notices', 'announcements', 'overlays',
  ]);
  function supported(key, action) {
    if (['reports','campus_missing'].includes(key))
      return ['can_view', 'can_update'].includes(action);
    if (key==='campus_term_request') return ['can_view','can_update','can_publish'].includes(action);
    if (['can_publish', 'can_hide'].includes(action)) return Boolean(campusModules[key]) || visibilityModules.has(key);
    return true;
  }

  function matchesModuleScope(key, scope) {
    if (key === 'reports') return !scopes.some((field) => scope[field]);
    if (['rooms','campus_room'].includes(key)) return !scope.stage_id && !scope.shift && !scope.group_code;
    return true;
  }

  function create(db, getCatalog, onChange) {
    const dialog = element('dialog', '', 'rv59-permission-dialog');
    dialog.setAttribute('aria-labelledby', 'rv59-editor-title');
    dialog.innerHTML = `
            <form>
                <header class="rv59-editor-header">
                    <div>
                        <h2 id="rv59-editor-title">إدارة الصلاحيات</h2>
                        <p data-editor-account></p>
                    </div>
                    <button type="button" class="button button-secondary" data-editor-close>إغلاق</button>
                </header>
                <div class="rv59-editor-body">
                    <label class="rv60-supervisor-title">تسمية المشرف (اختياري)
                        <input name="job_title" maxlength="100" placeholder="مثال: مسؤول القسم">
                    </label>
                    <fieldset>
                        <legend>نطاق الصلاحيات</legend>
                        <label>النطاق
                            <select name="scope_mode">
                                <option value="">اختر النطاق</option>
                                <option value="all">جميع الأقسام</option>
                                <option value="department">قسم دراسي محدد</option>
                                <option value="advanced">مرحلة أو دوام أو مجموعة محددة</option>
                            </select>
                        </label>
                        <div class="rv59-scope-fields">
                            <label hidden>القسم الدراسي <select name="department_id"></select></label>
                            <label hidden>المرحلة الدراسية <select name="stage_id"></select></label>
                            <label hidden>الدوام
                                <select name="shift">
                                    <option value="">الصباحي والمسائي</option>
                                    <option value="morning">صباحي</option>
                                    <option value="evening">مسائي</option>
                                </select>
                            </label>
                            <label hidden>المجموعة <select name="group_code"></select></label>
                        </div>
                    </fieldset>
                    <fieldset>
                        <legend>الأدوات المسموح للمشرف بإدارتها</legend>
                        <p>اختر الأدوات، وبعدها حدّد صلاحيات كل أداة.</p>
                        <p>النشر يجعل المحتوى ظاهرًا للطلاب. الإخفاء يسحب ظهوره ويبقيه محفوظًا في الإدارة.</p>
                        <details class="rv59-module-group" data-editor-campus>
                            <summary>أدوات مركز الدراسة</summary>
                            <div data-campus-modules class="rv59-module-list"></div>
                        </details>
                        <details class="rv59-module-group" data-editor-main>
                            <summary>بقية أقسام الإدارة</summary>
                            <div data-editor-modules class="rv59-module-list"></div>
                        </details>
                    </fieldset>
                    <p class="rv59-editor-error" data-editor-error role="alert"></p>
                </div>
                <footer class="rv59-editor-footer">
                    <span data-editor-count aria-live="polite"></span>
                    <button class="button button-primary" type="submit">حفظ الصلاحيات</button>
                </footer>
            </form>`;
    document.body.append(dialog);

    const form = dialog.querySelector('form');
    const fields = form.elements;
    const content = dialog.querySelector('[data-editor-modules]');
    const campusContent = dialog.querySelector('[data-campus-modules]');
    const error = dialog.querySelector('[data-editor-error]');
    const count = dialog.querySelector('[data-editor-count]');
    const submit = form.querySelector('button[type=submit]');
    const rows = new Map();
    let activeAccount,
      originalScope,
      scopeChanged = false,
      busy = false;

    function options(select, choices, placeholder, selected) {
      const all = [['', placeholder], ...choices];
      if (selected && !all.some(([id]) => id === selected)) all.push([selected, 'اختيار محفوظ']);
      if (
        select.options.length !== all.length ||
        all.some(
          ([id, label], index) =>
            select.options[index].value !== id || select.options[index].text !== label,
        )
      ) {
        select.replaceChildren(...all.map(([id, label]) => new Option(label, id)));
      }
      if (select.value !== (selected || '')) select.value = selected || '';
    }

    function refreshScope(selected = {}) {
      const catalog = getCatalog();
      const mode = fields.scope_mode.value;
      const advanced = mode === 'advanced';
      const department = selected.department_id ?? fields.department_id.value;
      const stage = selected.stage_id ?? fields.stage_id.value;
      const group = selected.group_code ?? fields.group_code.value;
      options(
        fields.department_id,
        catalog.departments.map((row) => [row.id, row.name]),
        'اختر القسم',
        department,
      );
      options(
        fields.stage_id,
        catalog.stages
          .filter((row) => department && row.department_id === department)
          .map((row) => [row.id, row.name]),
        'جميع المراحل',
        stage,
      );
      const groups = catalog.groups.filter(
        (row) => row.stage_id === stage && row.shift === fields.shift.value,
      );
      options(
        fields.group_code,
        groups.map((row) => [row.code, row.code]),
        'جميع المجموعات',
        group,
      );
      for (const [key, visible] of Object.entries({
        department_id: mode === 'department' || advanced,
        stage_id: advanced,
        shift: advanced,
        group_code: advanced,
      })) {
        fields[key].closest('label').hidden = !visible;
        fields[key].disabled = !visible;
      }
      fields.stage_id.disabled ||= !department;
      fields.group_code.disabled ||= !stage || !fields.shift.value || !groups.length;
      refreshNoteSubjectOptions();
    }

    function currentScope() {
      if (originalScope && !scopeChanged) {
        return Object.fromEntries(scopes.map((key) => [key, originalScope[key] || null]));
      }
      const value = (key) => (fields[key].disabled ? null : fields[key].value || null);
      const department_id = value('department_id');
      const university_id =
        getCatalog().departments.find((item) => item.id === department_id)?.university_id || null;
      return {
        university_id,
        department_id,
        stage_id: value('stage_id'),
        shift: value('shift'),
        group_code: value('group_code'),
      };
    }

    function refreshNoteSubjectOptions() {
      const row = rows.get('notes');
      if (!row?.subjectSelect) return;
      const catalog = getCatalog();
      const scope = currentScope();
      const selected = new Set([...row.subjectSelect.selectedOptions].map((option) => option.value).filter(Boolean));
      const available = (catalog.subjects || []).filter((subject) =>
        (!scope.university_id || !subject.university_id || subject.university_id === scope.university_id) &&
        (!scope.department_id || !subject.academic_department_id || subject.academic_department_id === scope.department_id) &&
        (!scope.stage_id || !subject.academic_stage_id || subject.academic_stage_id === scope.stage_id) &&
        (!scope.shift || !subject.study_shift || subject.study_shift === scope.shift) &&
        (!scope.group_code || !subject.group_code || subject.group_code === scope.group_code)
      );
      const next = available.map((subject) => {
        const option = new Option(`${subject.name}${subject.semester ? ' · الفصل ' + subject.semester : ''}`, subject.id);
        option.selected = selected.has(subject.id);
        return option;
      });
      for (const id of selected) {
        if (!next.some((option) => option.value === id)) next.push(new Option('مادة محفوظة خارج النطاق الحالي', id, false, true));
      }
      row.subjectSelect.replaceChildren(...next);
    }

    function refreshModules() {
      const scope = currentScope();
      let selected = 0;
      for (const [key, row] of rows) {
        row.controls.hidden = !row.choice.checked;
        row.notice.hidden = !row.choice.checked || matchesModuleScope(key, scope);
        if (row.choice.checked) selected++;
      }
      count.textContent = selected
        ? `الأدوات المحددة: ${selected}`
        : 'اختر أداة واحدة على الأقل.';
      submit.disabled = busy || !selected;
    }

    function addModule(key, previous) {
      const previousRows = key === 'notes' ? (Array.isArray(previous) ? previous : previous ? [previous] : []) : (previous ? [previous] : []);
      const previousPrimary = previousRows[0] || null;
      const row = element('div', '', 'rv59-module');
      const label = element('label', '', 'rv59-module-label');
      const choice = document.createElement('input');
      choice.type = 'checkbox';
      choice.checked = Boolean(previous);
      choice.disabled = Boolean(previous);
      label.append(choice, element('span', moduleLabel(key)));
      row.append(label);

      const controls = element('fieldset', '', 'rv59-operations');
      controls.append(element('legend', 'صلاحيات ' + moduleLabel(key), 'rv59-sr-only'));
      const inputs = {};
      for (const action of Object.keys(operations)) {
        if (!supported(key, action) && !previous?.[action]) continue;
        const title = operations[action];
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.checked = previousPrimary ? Boolean(previousPrimary[action]) : action === 'can_view';
        input.setAttribute('aria-label', title + ' — ' + moduleLabel(key));
        const actionLabel = element('label');
        const displayTitle = ['campus_summary','campus_session','campus_missing','campus_term_request'].includes(key)
          && action==='can_update' ? 'التعديل والرد' : key==='reports' && action==='can_update' ? 'معالجة البلاغات' : title;
        actionLabel.append(input, element('span', displayTitle));
        controls.append(actionLabel);
        inputs[action] = input;
      }
      let subjectSelect = null;
      if (key === 'notes') {
        const subjectLabel = element('label', 'المواد المسموح بها (اختر مادة أو أكثر؛ اترك الاختيار فارغاً للسماح بكل المواد)', 'rv59-subject-scope');
        subjectSelect = document.createElement('select');
        subjectSelect.multiple = true;
        subjectSelect.size = 7;
        subjectSelect.setAttribute('aria-label', 'المواد المسموح للمشرف بإدارة ملازمها');
        const catalog = getCatalog();
        const selectedIds = new Set(previousRows.map((item) => item.subject_id).filter(Boolean));
        const scope = currentScope();
        const inScopeSubjects = (catalog.subjects || []).filter((subject) =>
          (!scope.university_id || !subject.university_id || subject.university_id === scope.university_id) &&
          (!scope.department_id || !subject.academic_department_id || subject.academic_department_id === scope.department_id) &&
          (!scope.stage_id || !subject.academic_stage_id || subject.academic_stage_id === scope.stage_id) &&
          (!scope.shift || !subject.study_shift || subject.study_shift === scope.shift) &&
          (!scope.group_code || !subject.group_code || subject.group_code === scope.group_code)
        );
        const optionsList = inScopeSubjects.map((subject) => {
          const option = new Option(`${subject.name}${subject.semester ? ' · الفصل ' + subject.semester : ''}`, subject.id);
          option.selected = selectedIds.has(subject.id);
          return option;
        });
        for (const item of previousRows) {
          if (item.subject_id && !optionsList.some((option) => option.value === item.subject_id))
            optionsList.push(new Option('مادة محفوظة', item.subject_id, false, true));
        }
        subjectSelect.replaceChildren(...optionsList);
        subjectLabel.append(subjectSelect);
        controls.append(subjectLabel);
      }
      const notice = element(
        'p',
        key === 'reports'
          ? 'البلاغات تتطلب نطاق جميع الأقسام.'
          : 'صلاحيات القاعات تقتصر على جميع الأقسام أو قسم محدد.',
        'rv59-scope-notice',
      );
      row.append(controls, notice);
      choice.addEventListener('change', refreshModules);
      rows.set(key, { choice, controls, inputs, previous: key === 'notes' ? previousRows : previousPrimary, subjectSelect, notice });
      (campusModules[key] ? campusContent : content).append(row);
    }

    function open(account, existing = []) {
      if (dialog.open || busy) return;
      form.reset();
      activeAccount = account;
      originalScope = existing[0] || null;
      scopeChanged = false;
      error.textContent = '';
      fields.job_title.value = account.job_title || '';
      fields.scope_mode.value = originalScope
        ? originalScope.stage_id || originalScope.shift || originalScope.group_code
          ? 'advanced'
          : originalScope.department_id
            ? 'department'
            : 'all'
        : '';
      fields.shift.value = originalScope?.shift || '';
      refreshScope(originalScope || {});
      content.replaceChildren();
      campusContent.replaceChildren();
      rows.clear();
      const notesPrevious = existing.filter((item) => item.permission === 'notes');
      const previous = new Map(existing.filter((item) => item.permission !== 'notes').map((item) => [item.permission, item]));
      const keys = new Set([...Object.keys(campusModules), ...Object.keys(modules), ...previous.keys(), 'notes']);
      for (const key of keys) addModule(key, key === 'notes' ? notesPrevious : previous.get(key));
      dialog.querySelector('[data-editor-campus]').open = !existing.length || existing.some((rule)=>campusModules[rule.permission]);
      dialog.querySelector('[data-editor-main]').open = existing.some((rule)=>!campusModules[rule.permission]);
      dialog.querySelector('#rv59-editor-title').textContent = existing.length
        ? 'تعديل الصلاحيات'
        : 'إضافة صلاحيات';
      dialog.querySelector('[data-editor-account]').textContent =
        account.display_name || account.email || 'حساب الطالب';
      refreshModules();
      dialog.showModal();
    }

    form.addEventListener('change', (event) => {
      const key = event.target.name;
      if (!['scope_mode', 'department_id', 'stage_id', 'shift', 'group_code'].includes(key)) return;
      scopeChanged = true;
      if (key === 'scope_mode') {
        fields.shift.value = '';
        refreshScope({ department_id: '', stage_id: '', group_code: '' });
      } else if (key === 'department_id') refreshScope({ stage_id: '', group_code: '' });
      else if (key === 'stage_id' || key === 'shift') refreshScope({ group_code: '' });
      refreshModules();
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (busy) return;
      error.textContent = '';
      try {
        const mode = fields.scope_mode.value;
        const scope = currentScope();
        if (!mode) throw Error('اختر نطاق الصلاحيات.');
        if (mode === 'department' && !scope.department_id) throw Error('اختر القسم الدراسي.');
        if (mode === 'advanced' && !scope.stage_id && !scope.shift && !scope.group_code)
          throw Error('اختر مرحلة أو دوامًا أو مجموعة، أو غيّر النطاق.');
        const rules = [];
        for (const [permission, row] of rows) {
          if (!row.choice.checked) continue;
          const previous = row.previous;
          if (!matchesModuleScope(permission, scope) && (!previous || scopeChanged))
            throw Error('النطاق المحدد لا يناسب صلاحيات ' + moduleLabel(permission) + '.');
          const flags = Object.fromEntries(
            Object.keys(operations).map((action) => [action, Boolean(row.inputs[action]?.checked)]),
          );
          if (!Object.values(flags).some(Boolean))
            throw Error('اختر عملية واحدة على الأقل في ' + moduleLabel(permission) + '.');
          if (permission === 'notes') {
            const chosen = [...(row.subjectSelect?.selectedOptions || [])].map((option) => option.value).filter(Boolean);
            const subjectIds = chosen.length ? chosen : [null];
            const priorRows = Array.isArray(row.previous) ? row.previous : [];
            const usedIds = new Set();
            for (let index = 0; index < subjectIds.length; index++) {
              const subjectId = subjectIds[index];
              let prior = priorRows.find((item) => item.subject_id === subjectId && !usedIds.has(item.id));
              if (!prior && index === 0) prior = priorRows.find((item) => !usedIds.has(item.id));
              if (!prior && !subjectId) prior = priorRows.find((item) => !usedIds.has(item.id));
              if (prior?.id) usedIds.add(prior.id);
              rules.push({
                id: prior?.id || null,
                expected: prior || null,
                rule: { permission, ...scope, subject_id: subjectId, ...flags, enabled: prior?.enabled ?? true },
              });
            }
          } else {
            rules.push({
              id: previous?.id || null,
              expected: previous || null,
              rule: { permission, ...scope, ...flags, enabled: previous?.enabled ?? true },
            });
          }
        }
        const title = fields.job_title.value.trim();
        const previousTitle = activeAccount.job_title || '';
        busy = true;
        refreshModules();
        await data(
          db.rpc('riwaq_save_delegations_v59', {
            p_user: activeAccount.id,
            p_rules: rules,
            p_title: title === previousTitle ? null : title,
            p_previous_title: previousTitle,
          }),
        );
        dialog.close();
        await refresh('حُفظت الصلاحيات.');
      } catch (failure) {
        error.textContent =
          failure.code === 'PGRST202'
            ? 'شغّل ملف ترقية قاعدة البيانات v71 قبل حفظ الصلاحيات.'
            : /[\u0600-\u06ff]/u.test(failure.message || '')
              ? failure.message
              : 'تعذّر حفظ الصلاحيات. تحقّق من الحساب والنطاق ثم حاول مجددًا.';
      } finally {
        busy = false;
        refreshModules();
      }
    });

    const presetBox=element('div','','campus-actions');
    const presets={
      'مسؤول قسم':{timetable:['can_view','can_create','can_update'],materials:['can_view','can_update'],
        notes:['can_view','can_create','can_update'],
        ...Object.fromEntries(Object.values(window.RiwaqCampus.requestPermissions)
          .map((key)=>[key,['can_view','can_update']]))},
      'مسؤول ملازم':{notes:['can_view','can_create','can_update'],materials:['can_view']},
    };
    for(const [name,items] of Object.entries(presets)) {
      presetBox.append(button('قالب '+name,()=>{
        const title=form.elements.job_title;
        if(!title.value.trim()) title.value=name;
        for(const [module,operations] of Object.entries(items)) {
          const row=rows.get(module);
          if(!row) continue;
          row.choice.checked=true;
          for(const operation of operations) if(row.inputs[operation]) row.inputs[operation].checked=true;
        }
        if (Object.keys(items).some((key)=>campusModules[key])) dialog.querySelector('[data-editor-campus]').open=true;
        dialog.querySelector('[data-editor-main]').open=true;
        refreshModules();
      }));
    }
    form.prepend(presetBox);
    dialog.addEventListener('cancel', (event) => {
      if (busy) event.preventDefault();
    });
    dialog.querySelector('[data-editor-close]').addEventListener('click', () => {
      if (!busy) dialog.close();
    });

    async function refresh(message) {
      try {
        await onChange(message);
      } catch {
        await onChange('حُفظ التغيير. حدّث الصفحة لعرض الصلاحيات الحالية.', false);
      }
    }

    function render(host, account, rights, canEdit, status) {
      host.replaceChildren();
      if (canEdit) {
        const actions = element('div', '', 'rv59-permission-actions');
        actions.append(button('إضافة صلاحيات', () => open(account), true));
        if (rights.length || account.role === 'admin')
          actions.append(
            button('إرجاع الحساب إلى طالب', async (event) => {
              if (!confirm('سحب جميع صلاحيات الحساب وإبقاؤه حساب طالب؟')) return;
              await act(
                event,
                () => db.rpc('riwaq_return_to_student_v56', { p_user: account.id }),
                'أُعيد الحساب إلى دور الطالب.',
              );
            }),
          );
        host.append(actions);
      }
      const activeModules = rights.filter(window.RiwaqCampus.currentGrant);
      if (!activeModules.length) {
        host.append(element('p', 'لا توجد صلاحيات إدارية لهذا الحساب.'));
        return;
      }
      const batches = [];
      for (const right of activeModules) {
        const matching = batches.find(
          (batch) =>
            scopeKey(batch[0]) === scopeKey(right) &&
            !batch.some((item) => item.permission === right.permission &&
              (right.permission !== 'notes' || item.subject_id === right.subject_id)),
        );
        if (matching) matching.push(right);
        else batches.push([right]);
      }
      for (const batch of batches) {
        const section = element('section', '', 'rv59-permission-scope');
        const heading = element('header', '', 'rv59-permission-actions');
        heading.append(element('h3', scopeLabel(batch[0], getCatalog())));
        if (canEdit) heading.append(button('تعديل صلاحيات هذا النطاق', () => open(account, batch)));
        section.append(heading);
        const list = element('ul');
        for (const right of batch) {
          const item = element('li');
          const text = element('div');
          const labels = Object.entries(operations)
            .filter(([key]) => right[key])
            .map(([key]) => operations[key]);
          text.append(
            element('strong', right.permission === 'notes'
              ? moduleLabel(right.permission) + ' · ' + (right.subject_id
                ? (getCatalog().subjects || []).find((subject) => subject.id === right.subject_id)?.name || 'مادة محفوظة'
                : 'جميع المواد')
              : moduleLabel(right.permission)),
            element('small', [...labels, right.enabled ? 'مفعّلة' : 'موقوفة',
              right.expires_at && (Date.parse(right.expires_at)<=Date.now()?'منتهية':'تنتهي '+new Date(right.expires_at).toLocaleString('ar-IQ',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Baghdad'}))].filter(Boolean).join(' · ')),
          );
          item.append(text);
          if (canEdit) {
            const actions = element('div', '', 'rv59-permission-actions');
            actions.append(
              button(right.enabled ? 'إيقاف' : 'تفعيل', (event) =>
                act(
                  event,
                  () =>
                    db
                      .from('riwaq_delegations')
                      .update({ enabled: !right.enabled })
                      .eq('id', right.id)
                      .eq('user_id', account.id)
                      .eq('enabled', right.enabled)
                      .select('id')
                      .single(),
                  'تغيّرت حالة الصلاحية.',
                ),
              ),
            );
            const expiryForm=element('form','','campus-fields');
            const expiryLabel=element('label','تاريخ انتهاء التفويض · بتوقيت بغداد');
            const expiry=element('input');expiry.type='date';
            if(right.expires_at) expiry.value=window.RiwaqCampus?.baghdad(new Date(right.expires_at)).day||'';
            expiryLabel.append(expiry);
            const setExpiry=button('حفظ المدة',async(event)=>{
              const value=expiry.value ? new Date(expiry.value+'T23:59:59+03:00').toISOString() : null;
              await act(event,()=>db.from('riwaq_delegations').update({expires_at:value})
                .eq('id',right.id).eq('user_id',account.id).select('id').single(),'حُفظت مدة التفويض.');
            });
            expiryForm.onsubmit=(event)=>event.preventDefault();
            expiryForm.append(expiryLabel,setExpiry);item.append(expiryForm);
            actions.append(
              button('سحب', async (event) => {
                if (!confirm('سحب صلاحية ' + moduleLabel(right.permission) + ' من هذا النطاق؟'))
                  return;
                await act(
                  event,
                  () =>
                    db
                      .from('riwaq_delegations')
                      .delete()
                      .eq('id', right.id)
                      .eq('user_id', account.id)
                      .select('id')
                      .single(),
                  'سُحبت الصلاحية.',
                );
              }),
            );
            item.append(actions);
          }
          list.append(item);
        }
        section.append(list);
        host.append(section);
      }

      async function act(event, mutation, message) {
        const control = event.currentTarget;
        control.disabled = true;
        try {
          await data(mutation());
          await refresh(message);
        } catch (failure) {
          status.textContent = failure.message || 'تعذّر تنفيذ العملية.';
        } finally {
          control.disabled = false;
        }
      }
    }

    return { render, open, close: () => dialog.close() };
  }

  window.RiwaqPermissions = { create, readCatalog };
})();
