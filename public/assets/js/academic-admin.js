(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  let db,
    departments = [],
    stages = [],
    groups = [],
    universityId = null;
  const status = (text) => ($('academic-status').textContent = text);
  const escape = (str) =>
    String(str ?? '').replace(
      /[&<>"']/g,
      (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch],
    );
  db = window.RiwaqDb.get();
  async function boot() {
    if (!db) {
      status('اضبط إعدادات Supabase أولًا.');
      return;
    }
    const sess = await db.auth.getUser();
    const user = sess.data?.user;
    if (!user) {
      status('سجّل الدخول بحساب الإدارة من لوحة التحكم أولًا.');
      return;
    }
    const p = await db.rpc('riwaq_is_owner');
    if (p.error || p.data !== true) {
      status('هذه الصفحة مخصصة للمسؤول المصرح له فقط.');
      return;
    }
    $('academic-content').hidden = false;
    await load();
  }
  function options(select, items, description) {
    select.replaceChildren(
      new Option(description, ''),
      ...items.map((x) => new Option(x.name, x.id)),
    );
  }
  async function removeEmptyDepartmentTree(department) {
    // Only delete an empty academic tree: inspect every stage and group AND content
    // before any delete request. Existing student/content records are never cascaded.
    const childStages = stages.filter((s) => s.department_id === department.id);
    const childGroups = groups.filter((g) => childStages.some((s) => s.id === g.stage_id));
    const associatedTables = [
      'profiles',
      'subjects',
      'notes',
      'weekly_schedule_slots',
      'schedule_events',
    ];
    const checks = [...associatedTables.map((t) => [t, 'academic_department_id', department.id])];
    childStages.forEach((st) => {
      associatedTables.forEach((t) => checks.push([t, 'academic_stage_id', st.id]));
    });
    childGroups.forEach((g) => {
      ['profiles', 'weekly_schedule_slots', 'schedule_events'].forEach((t) =>
        checks.push([t, 'academic_group_id', g.id]),
      );
    });
    for (const [table, column, id] of checks) {
      const r = await db.from(table).select('id', { count: 'exact', head: true }).eq(column, id);
      if (r.error)
        throw new Error('تعذر التحقق من ' + table + '، لن نحذف أي بيانات: ' + r.error.message);
      if (r.count > 0)
        throw new Error(
          'القسم يحتوي ' +
            r.count +
            ' سجلاً مرتبطاً في ' +
            table +
            '. انقل البيانات أو استخدم الأرشفة.',
        );
    }
    if (
      !confirm(
        'هذا القسم يحتوي ' +
          childStages.length +
          ' مرحلة و' +
          childGroups.length +
          ' مجموعة فارغة. هل تريد حذف الهيكل الفارغ معها نهائيًا؟',
      )
    )
      return false;
    for (const group of childGroups) {
      const r = await db.from('academic_groups').delete().eq('id', group.id).select('id');
      if (r.error || !r.data?.length)
        throw new Error('تعذر حذف المجموعة ' + group.code + '. لم تكتمل العملية.');
    }
    for (const stage of childStages) {
      const r = await db.from('academic_stages').delete().eq('id', stage.id).select('id');
      if (r.error || !r.data?.length)
        throw new Error('تعذر حذف المرحلة ' + stage.name + '. لم تكتمل العملية.');
    }
    const r = await db.from('academic_departments').delete().eq('id', department.id).select('id');
    if (r.error || !r.data?.length) throw new Error('تعذر حذف القسم. راجع ارتباطاته.');
    return true;
  }
  function record(el, label, detail, table, item) {
    const node = document.createElement('div');
    node.className = 'academic-record';
    node.innerHTML = `<span><strong>${escape(label)}</strong><small>${escape(detail)}</small></span><button type="button">${item.active ? 'أرشفة' : 'إعادة تفعيل'}</button>`;
    if (['academic_departments', 'academic_stages', 'academic_groups'].includes(table)) {
      const rename = document.createElement('button');
      rename.type = 'button';
      rename.textContent = 'تعديل الاسم';
      rename.onclick = async () => {
        const field = table === 'academic_groups' ? 'code' : 'name';
        const old = item[field];
        const name = prompt(
          'تعديل ' +
            (table === 'academic_departments'
              ? 'اسم القسم'
              : table === 'academic_stages'
                ? 'اسم المرحلة'
                : 'رمز المجموعة') +
            ':',
          old,
        );
        if (name === null) return;
        const clean = table === 'academic_groups' ? name.trim().toUpperCase() : name.trim();
        if (
          table === 'academic_groups'
            ? !/^[A-Z0-9_-]{1,15}$/.test(clean)
            : clean.length < 1 || clean.length > 110
        ) {
          status('الاسم أو رمز المجموعة غير صالح.');
          return;
        }
        const res = await db
          .from(table)
          .update({ [field]: clean })
          .eq('id', item.id);
        if (res.error) status('تعذر تعديل الاسم: ' + res.error.message);
        else await load();
      };
      node.append(rename);
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'academic-delete';
      del.textContent = 'حذف نهائي';
      del.title = 'الحذف متاح فقط عند عدم وجود بيانات مرتبطة';
      del.onclick = async () => {
        const typed = prompt(
          'الحذف النهائي لا يمكن التراجع عنه. اكتب «حذف» للتأكيد. لن يُحذف العنصر إذا كانت هناك بيانات مرتبطة به.',
        );
        if (typed !== 'حذف') return;
        if (table === 'academic_departments' && stages.some((x) => x.department_id === item.id)) {
          try {
            const done = await removeEmptyDepartmentTree(item);
            if (done) {
              await load();
              status('تم حذف القسم ومراحله ومجموعاته الفارغة بنجاح.');
            }
          } catch (e) {
            await load();
            status(e.message + ' إذا حُذف جزء من هيكل فارغ، حدّث الصفحة ثم راجع الباقي.');
          }
          return;
        }
        const field =
          table === 'academic_departments'
            ? 'academic_department_id'
            : table === 'academic_stages'
              ? 'academic_stage_id'
              : 'academic_group_id';
        const dependencies =
          table === 'academic_departments'
            ? [
                ['academic_stages', 'department_id'],
                ['profiles', field],
                ['subjects', field],
                ['notes', field],
                ['weekly_schedule_slots', field],
                ['schedule_events', field],
              ]
            : table === 'academic_stages'
              ? [
                  ['academic_groups', 'stage_id'],
                  ['profiles', field],
                  ['subjects', field],
                  ['notes', field],
                  ['weekly_schedule_slots', field],
                  ['schedule_events', field],
                ]
              : [
                  ['profiles', field],
                  ['weekly_schedule_slots', field],
                  ['schedule_events', field],
                ];
        for (const [tbl, col] of dependencies) {
          const check = await db
            .from(tbl)
            .select('id', { count: 'exact', head: true })
            .eq(col, item.id);
          if (check.error) {
            status('أُوقف الحذف لأن التحقق من ارتباط البيانات لم يكتمل. استخدم الأرشفة.');
            return;
          }
          if ((check.count || 0) > 0) {
            status(
              'لا يمكن الحذف النهائي: يوجد ' +
                check.count +
                ' سجل مرتبط في ' +
                tbl +
                '. استخدم الأرشفة حفاظًا على بيانات الطلاب.',
            );
            return;
          }
        }
        const r = await db.from(table).delete().eq('id', item.id).select('id');
        if (r.error) {
          status(
            'تعذر الحذف بسبب الصلاحيات أو بيانات مرتبطة. استخدم الأرشفة بدلًا منه: ' +
              r.error.message,
          );
          return;
        }
        if (!r.data?.length) {
          status('لم يتم الحذف: تحقق من صلاحية الحذف أو ارتباط البيانات.');
          return;
        }
        await load();
        status('تم حذف العنصر غير المرتبط بنجاح.');
      };
      node.append(del);
    }
    node.querySelector('button').onclick = async () => {
      if (
        !confirm(
          item.active
            ? 'تريد أرشفة هذا الخيار؟ سيختفي من خيارات التسجيل الجديدة، لكن تبقى السجلات القديمة.'
            : 'إعادة إظهار هذا الخيار للطلاب؟',
        )
      )
        return;
      const { error } = await db.from(table).update({ active: !item.active }).eq('id', item.id);
      if (error) status('تعذر التعديل: ' + error.message);
      else await load();
    };
    el.append(node);
  }
  async function load() {
    const us = await db
      .from('riwaq_universities')
      .select('id,name,active')
      .eq('active', true)
      .order('created_at');
    universityId = (us.data || []).find((u) => u.name === 'جامعة الشيخ الطوسي')?.id || null;
    const r = await Promise.all(
      ['academic_departments', 'academic_stages', 'academic_groups'].map((t) =>
        db.from(t).select('*').order('sort_order').limit(1000),
      ),
    );
    let error = r.find((x) => x.error);
    if (error) {
      status('تعذر قراءة الهيكل الدراسي. شغّل ملف SQL الموحّد أولًا: ' + error.error.message);
      return;
    }
    [departments, stages, groups] = r.map((x) => x.data || []);
    options(
      $('academic-stage-dep'),
      departments.filter((d) => d.active),
      'اختر القسم',
    );
    options(
      $('academic-group-stage'),
      stages
        .filter((s) => s.active)
        .map((s) => ({
          ...s,
          name: s.name + ' — ' + (departments.find((d) => d.id === s.department_id)?.name || ''),
        })),
      'اختر المرحلة',
    );
    for (const id of ['department-list', 'stage-list', 'group-list']) $(id).replaceChildren();
    departments.forEach((d) =>
      record($('department-list'), d.name, d.active ? 'نشط' : 'مؤرشف', 'academic_departments', d),
    );
    stages.forEach((s) =>
      record(
        $('stage-list'),
        s.name,
        (departments.find((d) => d.id === s.department_id)?.name || 'قسم غير معروف') +
          (s.active ? '' : ' · مؤرشف'),
        'academic_stages',
        s,
      ),
    );
    groups.forEach((g) =>
      record(
        $('group-list'),
        g.code,
        (stages.find((s) => s.id === g.stage_id)?.name || 'مرحلة') +
          ' · ' +
          (g.shift === 'morning' ? 'صباحي' : 'مسائي') +
          (g.active ? '' : ' · مؤرشف'),
        'academic_groups',
        g,
      ),
    );
    status('جاهز. التغييرات على الأقسام والمراحل والمجموعات محفوظة في قاعدة البيانات.');
    if ($('panel-university')) document.dispatchEvent(new CustomEvent('riwaq:structure-changed'));
  }
  async function create(form, table, mapper) {
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const fd = new FormData(form);
      let item = mapper(fd);
      const { error } = await db.from(table).insert(item);
      if (error) {
        status('تعذر الإضافة: ' + error.message);
        return;
      }
      form.reset();
      await load();
    });
  }
  create($('department-form'), 'academic_departments', (f) => ({
    name: String(f.get('name')).trim(),
    university_id: universityId,
  }));
  create($('stage-form'), 'academic_stages', (f) => ({
    department_id: String(f.get('department_id')),
    name: String(f.get('name')).trim(),
  }));
  create($('group-form'), 'academic_groups', (f) => ({
    stage_id: String(f.get('stage_id')),
    code: String(f.get('code')).trim().toUpperCase(),
    shift: String(f.get('shift')),
  }));
  if ($('panel-university')) {
    document.addEventListener('riwaq:admin-panel', (event) => {
      if (event.detail.panel === 'university' && event.detail.owner) {
        db = event.detail.db;
        boot().catch((error) => status(error.message));
      }
    });
  } else boot().catch((error) => status(error.message));
})();
