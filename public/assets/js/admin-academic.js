/* Riwaq academic selector: attached to the editor currently open, never a fake global filter. */
(() => {
  'use strict';
  const by = (id) => document.getElementById(id);
  const KEY = 'riwaq-admin-context-v35';
  let db = null,
    deps = [],
    stages = [],
    groups = [],
    ready = false,
    activePanel = 'subjects';
  const escape = (s) =>
    String(s ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c],
    );
  function raw() {
    return {
      academic_department_id: by('academic-context-dep')?.value || '',
      academic_stage_id: by('academic-context-stage')?.value || '',
      study_shift: by('academic-context-shift')?.value || '',
    };
  }
  function get() {
    const v = raw();
    return deps.some((x) => x.id === v.academic_department_id) &&
      stages.some(
        (x) => x.id === v.academic_stage_id && x.department_id === v.academic_department_id,
      )
      ? {
          ...v,
          university_id: deps.find((x) => x.id === v.academic_department_id)?.university_id || null,
        }
      : null;
  }
  function validGroups() {
    const s = get();
    return s
      ? groups.filter((x) => x.stage_id === s.academic_stage_id && x.shift === s.study_shift)
      : [];
  }
  function groupId(code) {
    return validGroups().find((g) => g.code === code)?.id || null;
  }
  function setOptions(el, items, placeholder, wanted) {
    if (!el) return;
    el.replaceChildren(
      new Option(placeholder, ''),
      ...items.map((x) => new Option(x.name || x.code, x.id || x.code)),
    );
    if (items.some((x) => (x.id || x.code) === wanted)) el.value = wanted;
  }
  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(raw()));
    } catch {}
  }
  function refreshGroups() {
    const allowed = validGroups();
    const old = ''; // Selection is explicit for every academic scope.
    const weekly = by('weekly-group');
    if (weekly) {
      setOptions(
        weekly,
        allowed.map((g) => ({ id: g.code, name: g.code })),
        allowed.length ? 'اختر المجموعة' : 'لا توجد مجموعات لهذا المسار',
        old,
      );
      weekly.dispatchEvent(new Event('change'));
    }
    const exam = by('exam-plan-group');
    if (exam) {
      const oldExam = exam.value;
      exam.replaceChildren(
        new Option('كل المجموعات', ''),
        ...allowed.map((g) => new Option(g.code, g.code)),
      );
      if (allowed.some((g) => g.code === oldExam)) exam.value = oldExam;
    }
    const warning = by('academic-context-error');
    if (warning)
      warning.innerHTML = !get()
        ? 'اختر القسم والمرحلة أولًا.'
        : !allowed.length
          ? 'لا توجد مجموعات لهذا المسار. راجع تبويب الجامعات والهيكل الدراسي.'
          : '';
    save();
    document.dispatchEvent(
      new CustomEvent('riwaq:scope-changed', { detail: { scope: get(), groups: allowed } }),
    );
  }
  function refreshStages(wanted) {
    const dep = by('academic-context-dep')?.value;
    const options = stages.filter((x) => x.department_id === dep);
    const preferred = options.find((x) => /الثانية|الثاني/u.test(x.name)) || options[0];
    setOptions(by('academic-context-stage'), options, 'اختر المرحلة', wanted || preferred?.id);
    if (!by('academic-context-stage').value && preferred)
      by('academic-context-stage').value = preferred.id;
    refreshGroups();
  }
  function position(panel) {
    if (!['courses', 'subjects', 'notes', 'schedule', 'campus', 'legacy-announcements'].includes(panel))
      return;
    activePanel = panel;
    const host = by('panel-' + panel);
    const root = by('riwaq-editor-context');
    if (host && root) {
      const heading = host.querySelector('.panel-heading');
      heading?.insertAdjacentElement('afterend', root);
      root.hidden = false;
      const label = root.querySelector('.riwaq-editor-context-title');
      if (label)
        label.textContent =
          {
            courses: 'الفصول',
            subjects: 'المواد الدراسية',
            notes: 'الملازم والملفات',
            schedule: 'الجداول والامتحانات والواجبات',
            'legacy-announcements': 'الإعلانات القديمة',
          }[panel] || 'المحتوى';
    }
  }
  async function boot(session) {
    const dash = by('dashboard');
    if (!dash || !session?.db) return;
    by('riwaq-editor-context')?.remove();
    const root = document.createElement('section');
    root.className = 'riwaq-academic-context';
    root.id = 'riwaq-editor-context';
    root.innerHTML = `<div class="riwaq-context-intro"><strong>المسار الدراسي: <span class="riwaq-editor-context-title">المواد الدراسية</span></strong><small>كل إضافة أو تعديل تخص القسم والمرحلة والدوام المختارة هنا. القاعة ليست المجموعة.</small></div><label>القسم <select id="academic-context-dep" aria-label="القسم"></select></label><label>المرحلة <select id="academic-context-stage" aria-label="المرحلة"></select></label><label>الدوام <select id="academic-context-shift" aria-label="الدوام"><option value="morning">صباحي</option><option value="evening">مسائي</option></select></label><div id="academic-context-error" role="status"></div>`;
    by('panel-subjects')?.querySelector('.panel-heading')?.insertAdjacentElement('afterend', root);
    db = session.db;
    const result = await Promise.all([
      db.from('academic_departments').select('id,name,active,university_id').eq('active', true),
      db.from('academic_stages').select('id,name,department_id,active').eq('active', true),
      db.from('academic_groups').select('id,code,shift,stage_id,active').eq('active', true),
    ]);
    if (result.some((x) => x.error)) {
      by('academic-context-error').textContent =
        'تعذر تحميل بيانات الأقسام من Supabase. تحقق من قاعدة البيانات والصلاحيات.';
      return;
    }
    deps = result[0].data || [];
    stages = result[1].data || [];
    groups = result[2].data || [];
    if (!session.owner) {
      const grants = session.grants;
      deps = deps.filter((department) =>
        grants.some(
          (grant) =>
            (!grant.university_id || grant.university_id === department.university_id) &&
            (!grant.department_id || grant.department_id === department.id),
        ),
      );
      stages = stages.filter(
        (stage) =>
          deps.some((department) => department.id === stage.department_id) &&
          grants.some(
            (grant) =>
              (!grant.department_id || grant.department_id === stage.department_id) &&
              (!grant.stage_id || grant.stage_id === stage.id),
          ),
      );
      groups = groups.filter(
        (group) =>
          stages.some((stage) => stage.id === group.stage_id) &&
          grants.some(
            (grant) =>
              (!grant.stage_id || grant.stage_id === group.stage_id) &&
              (!grant.shift || grant.shift === group.shift) &&
              (!grant.group_code || grant.group_code === group.code),
          ),
      );
    }
    let previous = {};
    try {
      previous = JSON.parse(localStorage.getItem(KEY) || '{}') || {};
    } catch {}
    const dep = by('academic-context-dep');
    const cyber = deps.find((x) => /الأمن السيبراني|الامن السيبراني/u.test(x.name));
    setOptions(dep, deps, 'اختر القسم', previous.academic_department_id || cyber?.id);
    if (!dep.value && cyber) dep.value = cyber.id;
    by('academic-context-shift').value = previous.study_shift || 'morning';
    refreshStages(previous.academic_stage_id);
    dep.addEventListener('change', () => refreshStages(null));
    by('academic-context-stage').addEventListener('change', refreshGroups);
    by('academic-context-shift').addEventListener('change', refreshGroups);
    ready = true;
    position(activePanel);
  }
  function isLegacyTrack() {
    const scope = get();
    const dep = deps.find((item) => item.id === scope?.academic_department_id);
    const stage = stages.find((item) => item.id === scope?.academic_stage_id);
    return (
      /الأمن السيبراني|الامن السيبراني/u.test(dep?.name || '') &&
      /^(الثانية|الثاني|2|المرحلة الثانية)$/u.test(stage?.name?.trim() || '') &&
      scope?.study_shift === 'morning'
    );
  }
  window.RiwaqAdminScope = {
    get,
    groupId,
    groups: validGroups,
    ready: () => ready && Boolean(get()),
    showIn: position,
    reload: boot,
    isLegacyTrack,
  };
})();
