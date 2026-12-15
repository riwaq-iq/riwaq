(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const db = window.RiwaqDb.get();
  let departments = [],
    stagesData = [],
    groupsData = [],
    students = [],
    grantsByUser = {};
  const escapeHtml = (value) =>
    String(value ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  const moduleNames = {
    courses: 'المراحل والفصل الدراسيات',
    materials: 'المواد الدراسية',
    notes: 'الملازم والملفات',
    timetable: 'الجداول',
    assignments: 'الواجبات',
    exams: 'الامتحانات',
    announcements: 'الإعلانات والإشعارات',
    events: 'الأحداث',
    resources: 'المصادر والأسئلة السابقة',
    rooms: 'القاعات',
    reports: 'البلاغات',
  };
  function showAccountContext(student) {
    const box = $('preview-account-context');
    if (!student) {
      box.hidden = true;
      box.textContent = '';
      return;
    }
    const grants = grantsByUser[student.id] || [];
    box.hidden = false;
    box.innerHTML =
      `<strong>معاينة المسار المرئي للحساب: ${escapeHtml(student.display_name || 'مستخدم')}</strong>` +
      `<span>هذه محاكاة لواجهة الطالب بحسب المسار المختار، وليست تسجيل دخول بالحساب.</span>` +
      (grants.length
        ? `<div class="v54-preview-permissions">${grants
            .map(
              (g) =>
                `<span>${escapeHtml(moduleNames[g.permission] || g.permission)}: ${[
                  'can_view',
                  'can_create',
                  'can_update',
                  'can_hide',
                  'can_delete',
                ]
                  .filter((k) => g[k])
                  .map(
                    (k) =>
                      ({
                        can_view: 'عرض',
                        can_create: 'إضافة',
                        can_update: 'تعديل',
                        can_hide: 'إخفاء',
                        can_delete: 'حذف',
                      })[k],
                  )
                  .join('، ')}</span>`,
            )
            .join(
              '',
            )}</div><small>تفويضات الإدارة للتوضيح فقط؛ معاينة الطالب لا تعرض لوحة المشرف.</small>`
        : '<small>لا توجد تفويضات إدارية ظاهرة لهذا الحساب.</small>');
  }
  function fill(id, rows, placeholder, field = 'name') {
    const el = $(id);
    el.replaceChildren(
      new Option(placeholder, ''),
      ...rows.map((x) => new Option(x[field] || '', x.id)),
    );
  }
  function stages() {
    fill(
      'preview-stage',
      stagesData.filter(
        (s) => s.department_id === $('preview-department').value && s.active !== false,
      ),
      'اختر المرحلة',
    );
    groups();
  }
  function groups() {
    fill(
      'preview-group',
      groupsData.filter(
        (g) =>
          g.stage_id === $('preview-stage').value &&
          g.shift === $('preview-shift').value &&
          g.active !== false,
      ),
      'بدون تخصيص مجموعة',
      'code',
    );
  }
  function applyStudent() {
    const student = students.find((x) => x.id === $('preview-user').value);
    if (!student) {
      showAccountContext(null);
      return;
    }
    showAccountContext(student);
    const department = departments.find((x) => x.id === student.academic_department_id);
    const stage = stagesData.find((x) => x.id === student.academic_stage_id);
    if (!department || !stage || stage.department_id !== department.id) {
      $('preview-department').value = '';
      stages();
      $('preview-user-hint').textContent =
        'المستخدم المحدد ليس لديه مسار دراسي مطابق للهيكل الحالي.';
      return;
    }
    $('preview-department').value = department.id;
    stages();
    $('preview-stage').value = stage.id;
    $('preview-shift').value = student.study_shift || 'morning';
    groups();
    $('preview-group').value = student.academic_group_id || '';
    $('preview-user-hint').textContent =
      'تُعرض التفضيلات الأكاديمية لهذا المستخدم كمعاينة فقط، دون الدخول إلى حسابه أو قراءة ملفاته الخاصة.';
  }
  async function loadStudents() {
    for (let offset = 0; ; offset += 200) {
      const result = await db
        .from('profiles')
        .select(
          'id,display_name,academic_department_id,academic_stage_id,academic_group_id,study_shift',
        )
        .order('display_name')
        .order('id')
        .range(offset, offset + 199);
      if (result.error) {
        $('preview-user-hint').textContent =
          'تعذر عرض قائمة المستخدمين. تأكد من الاتصال وصلاحية المالك.';
        break;
      }
      students.push(...(result.data || []));
      if ((result.data || []).length < 200) break;
    }
    const picker = $('preview-user');
    function filter() {
      const query = $('preview-user-search').value.trim().toLowerCase();
      const selected = picker.value;
      const shown = students.filter(
        (user) => user.id === selected || (user.display_name || '').toLowerCase().includes(query),
      );
      picker.replaceChildren(
        new Option('معاينة حسب اختياراتك أدناه', ''),
        ...shown.map(
          (user) =>
            new Option(
              (user.display_name || 'طالب مسجّل') +
                (user.academic_department_id ? '' : ' · بلا مسار'),
              user.id,
            ),
        ),
      );
      picker.value = selected;
    }
    filter();
    $('preview-user-search').oninput = filter;
    picker.onchange = async () => {
      const id = picker.value;
      applyStudent();
      if (!id || id in grantsByUser) return;
      const result = await db
        .from('riwaq_delegations')
        .select('permission,can_view,can_create,can_update,can_hide,can_delete')
        .eq('enabled', true)
        .eq('user_id', id);
      if (!result.error && picker.value === id) {
        grantsByUser[id] = (result.data || []).filter(window.RiwaqCampus.currentGrant);
        applyStudent();
      }
    };
  }
  async function start() {
    if (!db) {
      $('preview-gate').textContent = 'تأكد من اتصال Supabase.';
      return;
    }
    const {
      data: { user },
    } = await db.auth.getUser();
    if (!user) {
      $('preview-gate').textContent = 'يجب تسجيل الدخول أولًا.';
      return;
    }
    const owner = await db.rpc('riwaq_is_owner');
    if (owner.error || owner.data !== true) {
      $('preview-gate').textContent = 'هذه الصفحة للمالك الأعلى فقط.';
      return;
    }
    const [a, b, c] = await Promise.all(
      ['academic_departments', 'academic_stages', 'academic_groups'].map((t) =>
        db.from(t).select('*').order('sort_order'),
      ),
    );
    if (a.error || b.error || c.error) {
      $('preview-gate').textContent = 'تعذر قراءة الهيكل الأكاديمي.';
      return;
    }
    [departments, stagesData, groupsData] = [a.data || [], b.data || [], c.data || []];
    fill(
      'preview-department',
      departments.filter((x) => x.active !== false),
      'اختر القسم',
    );
    $('preview-department').onchange = stages;
    $('preview-stage').onchange = groups;
    $('preview-shift').onchange = groups;
    stages();
    $('preview-gate').hidden = true;
    $('preview-content').hidden = false;
    await loadStudents();
    $('preview-open').onclick = () => {
      const d = departments.find((x) => x.id === $('preview-department').value);
      const s = stagesData.find((x) => x.id === $('preview-stage').value);
      const g = groupsData.find((x) => x.id === $('preview-group').value);
      const student = students.find((x) => x.id === $('preview-user').value);
      const noPath = Boolean(student && !d);
      if (
        !noPath &&
        (!d ||
          !s ||
          s.department_id !== d.id ||
          (g && (g.stage_id !== s.id || g.shift !== $('preview-shift').value)))
      ) {
        alert('اختر القسم والمرحلة والدوام بشكل صحيح. المجموعة اختيارية.');
        return;
      }
      const preview = {
        name: student?.display_name || 'طالب تجريبي',
        university_id: d?.university_id || null,
        department_id: d?.id || null,
        department_name: d?.name,
        stage_id: s?.id || null,
        stage_name: s?.name,
        shift: noPath ? null : $('preview-shift').value,
        group_id: g?.id || null,
        group_code: g?.code || null,
      };
      sessionStorage.setItem('riwaq-admin-preview', JSON.stringify(preview));
      $('preview-frame').src = 'index.html?preview=1&t=' + Date.now();
    };
  }
  start().catch((error) => {
    $('preview-gate').textContent = 'تعذر تحميل المعاينة. راجع الاتصال.';
    window.RiwaqDebug?.error(error);
  });
})();
