(() => {
  'use strict';
  const $ = (s) => document.querySelector(s),
    esc = (v = '') =>
      String(v).replace(
        /[&<>"']/g,
        (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
      );
  const academicLabel = (value = '') => String(value ?? '').replace(/الكورسات/g, 'الفصول').replace(/الكورس/g, 'الفصل الدراسي');
  const db = window.RiwaqDb.get();
  const configured = Boolean(db);
  let supervisorGrants = [],
    supervisorOwner = false,
    adminUser = null;
  let dashboardLoaded = false;
  let subjects = [],
    notes = [],
    reports = [],
    users = [],
    activity = [],
    activitySessions = [],
    courses = [],
    scheduleEvents = [],
    legacyAnnouncements = [],
    weeklyRows = [],
    rooms = [],
    siteSettings = {},
    suggestions = [],
    contactMessages = [],
    editing = null,
    editType = null,
    toastTimer,
    auditSearchTimer,
    showAllNotes = false;
  const say = (m) => {
    const t = $('#admin-toast');
    t.textContent = m;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
  };
  const setMessage = (m) => ($('#login-message').textContent = m);
  function safeDrive(url) {
    try {
      const u = new URL(url);
      return (
        u.protocol === 'https:' && ['drive.google.com', 'docs.google.com'].includes(u.hostname)
      );
    } catch {
      return false;
    }
  }
  function errorText(e) {
    return e?.message || 'حدث خطأ غير متوقع. تحقق من الإعدادات وحاول مرة أخرى.';
  }
  async function checkSession() {
    if (!configured) {
      $('#setup-warning').hidden = false;
      $('#login-panel').hidden = false;
      $('#login-message').textContent = 'قاعدة البيانات غير مُعدّة بعد؛ راجع README.md.';
      return;
    }
    const { data, error } = await db.auth.getSession();
    if (error) window.RiwaqDebug?.error(error);
    if (data.session) {
      await showDashboard();
    } else {
      $('#login-panel').hidden = false;
      $('#dashboard').hidden = true;
    }
  }
  async function showDashboard() {
    try {
      const {
        data: { user },
      } = await db.auth.getUser();
      if (!user) {
        $('#login-panel').hidden = false;
        $('#dashboard').hidden = true;
        return;
      }
      adminUser = user;
      const ownership = await db.rpc('riwaq_is_owner');
      const isOwner = !ownership.error && ownership.data === true;
      if (!isOwner) {
        // Delegated assistants keep their authenticated session; never sign them out.
        const grants = await db
          .from('riwaq_delegations')
          .select(
            'permission,enabled,expires_at,can_view,can_create,can_update,can_hide,can_delete,can_publish,university_id,department_id,stage_id,shift,group_code,subject_id',
          )
          .eq('user_id', user.id)
          .eq('enabled', true);
        const currentGrants = (grants.data || []).filter((grant) => window.RiwaqCampus.currentGrant(grant) &&
          (!grant.expires_at || Date.parse(grant.expires_at) > Date.now()));
        if (
          !grants.error &&
          currentGrants.some(
            (g) => g.can_view || g.can_create || g.can_update || g.can_hide || g.can_delete || g.can_publish,
          )
        ) {
          supervisorOwner = false;
          supervisorGrants = currentGrants;
          $('#login-panel').hidden = true;
          $('#dashboard').hidden = false;
          applySupervisorSections();
          await activateDashboard();
          return;
        }
        dashboardLoaded = false;
        supervisorGrants = [];
        delegationObserver?.disconnect();
        $('#login-panel').hidden = false;
        $('#dashboard').hidden = true;
        setMessage('ليس لهذا الحساب صلاحيات إدارة. اطلب من المالك منحك تفويضًا.');
        return;
      }
      supervisorOwner = true;
      supervisorGrants = [];
      document.body.classList.remove('riwaq-delegated-admin');
      document
        .querySelectorAll(
          '[data-admin-tab], .sidebar-caption, .riwaq-owner-only:not(#link-weekly-track)',
        )
        .forEach((element) => {
          element.hidden = false;
        });
      $('#login-panel').hidden = true;
      $('#dashboard').hidden = false;
      await activateDashboard();
    } catch (err) {
      window.RiwaqDebug?.error(err);
      $('#login-panel').hidden = false;
      $('#dashboard').hidden = true;
      setMessage('تعذر تحميل لوحة الإدارة. حدّث الصفحة وتحقق من اتصال الإنترنت.');
    }
  }
  async function activateDashboard() {
    dashboardLoaded = false;
    const state = { db, owner: supervisorOwner, user: adminUser, grants: supervisorGrants };
    window.RiwaqAdminState = state;
    document.dispatchEvent(new CustomEvent('riwaq:admin-ready', { detail: state }));
    const title = $('#admin-job-title');
    if (title) {
      title.textContent = '';
      title.hidden = true;
      if (!state.owner) {
        const profile = await db
          .from('profiles')
          .select('job_title')
          .eq('id', adminUser.id)
          .maybeSingle();
        title.textContent = profile.data?.job_title || 'مشرف';
        title.hidden = false;
      }
    }
    await window.RiwaqAdminScope?.reload(state);
    if (!supervisorOwner) applySupervisorSections();
    await loadAll();
    if (supervisorOwner) await setupWeeklyScopeVisibility();
    dashboardLoaded = true;
    const target = location.hash.slice(1);
    const fallback = document.querySelector('.admin-sidebar [data-admin-tab]:not([hidden])')
      ?.dataset.adminTab;
    showPanel(
      target && document.getElementById('panel-' + panelId(target)) && supervisorHasTab(target)
        ? target
        : fallback,
    );
  }

  let checkingAccess = false;
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden || !dashboardLoaded || supervisorOwner || !adminUser || checkingAccess)
      return;
    checkingAccess = true;
    try {
      const result = await db
        .from('riwaq_delegations')
        .select(
          'permission,enabled,expires_at,can_view,can_create,can_update,can_hide,can_delete,can_publish,university_id,department_id,stage_id,shift,group_code,subject_id',
        )
        .eq('user_id', adminUser.id)
        .eq('enabled', true);
      const currentGrants = (result.data || []).filter((grant) => window.RiwaqCampus.currentGrant(grant) &&
          (!grant.expires_at || Date.parse(grant.expires_at) > Date.now()));
      const digest = (list) =>
        list
          .map((item) => JSON.stringify(item))
          .sort()
          .join('|');
      if (!result.error && digest(currentGrants) !== digest(supervisorGrants)) {
        weeklyEditorDirty = false;
        await showDashboard();
      }
    } finally {
      checkingAccess = false;
    }
  });

  const supervisorTabs = {
    courses: 'courses',
    subjects: 'materials',
    notes: 'notes',
    schedule: 'timetable',
    announcements: 'announcements',
    notifications: 'notices',
    'schedule-weekly': 'timetable',
    'schedule-exams': 'exams',
    'schedule-assignments': 'assignments',
    events: 'events',
    resources: 'resources',
    rooms: 'rooms',
    reports: 'reports',
    suggestions: 'reports',
    'change-log': 'change-log',
  };
  const eventPermission = (type) =>
    ({ exam: 'exams', assignment: 'assignments' })[type] || 'timetable';
  const grantIsCurrent = (grant) => grant.enabled === true &&
    (!grant.expires_at || Date.parse(grant.expires_at) > Date.now());

  function grantMatchesScope(grant, context = {}, group = '', strictGroup = false) {
    const department = context.academic_department_id ?? context.department_id ?? null;
    const stage = context.academic_stage_id ?? context.stage_id ?? null;
    const shift = context.study_shift ?? context.shift ?? null;
    if (grant.university_id && grant.university_id !== context.university_id) return false;
    if (grant.department_id && grant.department_id !== department) return false;
    if (grant.stage_id && grant.stage_id !== stage) return false;
    if (grant.shift && grant.shift !== shift) return false;
    if (strictGroup && grant.group_code && grant.group_code !== group) return false;
    return true;
  }

  const hasAction = (permission, action, row = null) => {
    if (supervisorOwner) return true;
    const context = row || window.RiwaqAdminScope?.get() || {};
    const strictGroup = Boolean(row) || ['timetable', 'exams', 'assignments'].includes(permission);
    const group = row ? String(row.group_code || '') : strictGroup
      ? String(document.querySelector('#weekly-group')?.value || '') : '';
    return (supervisorGrants || []).some((grant) => grantIsCurrent(grant) &&
      grant.permission === permission && grant['can_' + action] === true &&
      grantMatchesScope(grant, context, group, strictGroup));
  };

  function supervisorAllows(key, action = 'view', row = null) {
    if (supervisorOwner) return true;
    const permission =
      key === 'schedule' && row?.event_type
        ? eventPermission(row.event_type)
        : supervisorTabs[key] || key;
    if (key === 'courses') return false; // Global courses are not academic-scope bound.
    const context = row || window.RiwaqAdminScope?.get() || {};
    const strictGroup = Boolean(row) || key === 'schedule';
    const group = row ? String(row.group_code || '') : key === 'schedule'
      ? String(document.querySelector('#weekly-group')?.value || '') : '';
    return (supervisorGrants || []).some((grant) => grantIsCurrent(grant) &&
      grant.permission === permission && grant['can_' + action] === true &&
      grantMatchesScope(grant, context, group, strictGroup) &&
      !(permission === 'notes' && grant.subject_id && grant.subject_id !== (context.subject_id || context.id)));
  }
  function mayHandleFeedback(action) {
    return (
      supervisorOwner ||
      (supervisorGrants || []).some(
        (grant) =>
          grantIsCurrent(grant) &&
          grant.permission === 'reports' &&
          !grant.university_id &&
          !grant.department_id &&
          !grant.stage_id &&
          !grant.shift &&
          !grant.group_code &&
          (grant.can_update || (action === 'view' && grant.can_view)),
      )
    );
  }
  function supervisorHasTab(key) {
    if (supervisorOwner) return true;
    if (['reports', 'suggestions'].includes(key)) return mayHandleFeedback('view');
    if (
      [
        'users',
        'health',
        'attendance-management', 'appearance',
        'courses',
        'university',
        'legacy-announcements',
        'delegations',
      ].includes(key)
    )
      return false;
    const campus = window.RiwaqCampus;
    const area = campus?.areas[key];
    const types = area ? area.tools.map(campus.permissionForTool).filter(Boolean)
      : key === 'schedule' ? ['timetable', 'assignments', 'exams']
      : key === 'campus' ? Object.keys(window.RiwaqCampus?.permissions || {})
      : [supervisorTabs[key] || key];
    const context = window.RiwaqAdminScope?.get() || {};
    const strictGroup = key === 'schedule';
    const group = strictGroup ? String(document.querySelector('#weekly-group')?.value || '') : '';
    return (supervisorGrants || []).some((grant) =>
      grantIsCurrent(grant) && types.includes(grant.permission) &&
      grantMatchesScope(grant, context, group, strictGroup) &&
      ['can_view', 'can_create', 'can_update', 'can_hide', 'can_delete', 'can_publish'].some(
        (action) => grant[action] === true,
      ),
    );
  }
  let delegationObserver;
  function applySupervisorSections() {
    document.querySelectorAll('#dashboard .riwaq-owner-only').forEach((element) => {
      element.hidden = true;
    });
    document.querySelectorAll('[data-admin-tab]').forEach((button) => {
      button.hidden = !supervisorHasTab(button.dataset.adminTab);
    });
    document.querySelectorAll('.sidebar-caption').forEach((el) => {
      const next = [];
      let n = el.nextElementSibling;
      while (n && !n.classList.contains('sidebar-caption')) {
        if (n.matches('[data-admin-tab]')) next.push(n);
        n = n.nextElementSibling;
      }
      el.hidden = next.length > 0 && next.every((x) => x.hidden);
    });
    document
      .querySelectorAll(
        '#dashboard a[href*="academic-admin"],#dashboard a[href*="launch"],#dashboard a[href*="student-detail"],#dashboard a[href*="universities"]',
      )
      .forEach((a) => (a.hidden = true));
    document.body.classList.add('riwaq-delegated-admin');
    let scheduled = false;
    if (delegationObserver) delegationObserver.disconnect();
    delegationObserver = new MutationObserver(() => {
      if (scheduled) return;
      scheduled = true;
      queueMicrotask(() => {
        scheduled = false;
        refineDelegatedButtons(document);
      });
    });
    delegationObserver.observe(document.getElementById('dashboard'), {
      childList: true,
      subtree: true,
    });
    refineDelegatedButtons(document);
  }

  function refineDelegatedButtons(root = document) {
    if (supervisorOwner) return;
    const maps = [
      ['[data-edit-course]', 'courses', 'update'],
      ['[data-toggle-course]', 'courses', 'hide'],
      ['[data-delete-course]', 'courses', 'delete'],
      ['[data-edit-subject]', 'subjects', 'update'],
      ['[data-add-note-for]', 'notes', 'create'],
      ['[data-delete-subject]', 'subjects', 'delete'],
      ['[data-toggle-subject]', 'subjects', 'hide'],
      ['[data-edit-note]', 'notes', 'update'],
      ['[data-toggle-note]', 'notes', 'hide'],
      ['[data-delete-note]', 'notes', 'delete'],
      ['[data-edit-event]', 'schedule', 'update'],
      ['[data-delete-event]', 'schedule', 'delete'],
      ['#add-course', 'courses', 'create'],
      ['#add-subject', 'subjects', 'create'],
      ['#add-note', 'notes', 'create'],
      ['#add-note-batch', 'notes', 'create'],
      ['#save-weekly-table', 'schedule', 'publish'],
      ['.add-weekly-day, #add-weekly-slot-all', 'schedule', 'create'],
      ['[data-announcement-edit]', 'legacy-announcements', 'update'],
      ['[data-announcement-delete]', 'legacy-announcements', 'delete'],
      ['#add-schedule-event', 'schedule', 'create'],
      ['#delete-selected-events', 'schedule', 'delete'],
      ['[data-event-check]', 'schedule', 'delete'],
    ];
    for (const [selector, tab, action] of maps) {
      root.querySelectorAll(selector).forEach((el) => {
        const recordId =
          el.dataset.editSubject ||
          el.dataset.toggleSubject ||
          el.dataset.deleteSubject ||
          el.dataset.addNoteFor ||
          el.dataset.editNote ||
          el.dataset.toggleNote ||
          el.dataset.deleteNote ||
          el.dataset.editEvent ||
          el.dataset.deleteEvent ||
          el.dataset.eventCheck;
        const record =
          tab === 'subjects'
            ? subjects.find((x) => String(x.id) === String(recordId))
            : tab === 'notes' && selector === '[data-add-note-for]'
              ? subjects.find((x) => String(x.id) === String(recordId))
              : tab === 'notes'
                ? notes.find((x) => String(x.id) === String(recordId))
                : tab === 'schedule' && recordId
                  ? scheduleEvents.find((x) => String(x.id) === String(recordId))
                  : null;
        const operation = record && selector.startsWith('[data-toggle-')
          ? visibilityAction(record.is_visible) : action;
        let allowed = selector === '#add-note' || selector === '#add-note-batch'
          ? supervisorOwner || subjects.some((subject) => supervisorAllows('notes', 'create', { ...subject, subject_id: subject.id }))
          : supervisorAllows(tab, operation, record);
        if (selector === '#add-schedule-event' || selector === '#delete-selected-events') {
          allowed = hasAction(eventPermission(scheduleKind), action);
        } else if (tab === 'exams') {
          allowed = hasAction('exams', action);
        }
        if (el.hidden !== !allowed) el.hidden = !allowed;
      });
    }
  }

  // تحميل جميع حسابات Supabase Auth، بما فيها الحسابات القديمة التي لا تملك صفاً في profiles.
  // مصدر القائمة RPC محمي للمالك فقط، ويعيد بيانات الملف الشخصي مع تواريخ Auth الأصلية.
  async function loadUsers() {
    const data = [];
    for (let offset = 0; ; offset += 200) {
      const page = await db.rpc('riwaq_owner_list_auth_accounts_v129', {
        p_limit: 200,
        p_offset: offset,
      });
      if (page.error) return page;
      const rows = Array.isArray(page.data) ? page.data : [];
      data.push(...rows);
      if (rows.length < 200) return { data };
    }
  }

  async function loadAll() {
    const ownerData = (query) => (supervisorOwner ? query : Promise.resolve({ data: [] }));
    const loadAllRows = async (table, columns, orderColumn, extra = {}) => {
      const rows = [];
      for (let offset = 0; ; offset += 1000) {
        let query = db.from(table).select(columns).order(orderColumn, { ascending: false });
        if (extra.user_id) query = query.eq('user_id', extra.user_id);
        if (extra.event_type) query = query.eq('event_type', extra.event_type);
        query = query.range(offset, offset + 999);
        const result = await query;
        if (result.error) return { data: rows, error: result.error };
        rows.push(...(result.data || []));
        if ((result.data || []).length < 1000) return { data: rows, error: null };
      }
    };
    const loadAllActivity = () => supervisorOwner ? loadAllRows('user_activity', 'id,user_id,event_type,details,created_at', 'created_at') : Promise.resolve({data:[],error:null});
    const loadAllSessions = () => supervisorOwner ? loadAllRows('riwaq_activity_sessions', 'user_id,session_id,last_page,last_seen_at,started_at', 'last_seen_at') : Promise.resolve({data:[],error:null});
    const [s, n, r, u, a, activitySessionResult, settings, c, ev, wk, sug, rm, cm] = await Promise.all([
      db.from('subjects').select('*').order('semester').order('sort_order'),
      db.from('notes').select('*, subjects(name, semester)').order('sort_order'),
      mayHandleFeedback('view')
        ? db.from('reports').select('*').order('created_at', { ascending: false })
        : { data: [] },
      supervisorOwner ? loadUsers() : Promise.resolve({ data: [] }),
      loadAllActivity(),
      loadAllSessions(),
      db.from('site_settings').select('settings').eq('id', 1).maybeSingle(),
      db.from('courses').select('*').order('sort_order'),
      db.from('schedule_events').select('*, subjects(name)').order('event_at'),
      db
        .from('weekly_schedule_slots')
        .select('*, subjects(name)')
        .order('day_of_week')
        .order('slot_order'),
      mayHandleFeedback('view')
        ? db
            .from('student_suggestions')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(200)
        : { data: [] },
      db
        .from('riwaq_rooms')
        .select('id,name,university_id,department_id,active')
        .eq('active', true),
      ownerData(db.from('riwaq_contact_messages').select('*').order('created_at', { ascending: false }).limit(200)),
    ]);
    if ((s.error || n.error || r.error) && supervisorOwner) {
      say(errorText(s.error || n.error || r.error));
      return;
    }
    if (supervisorOwner && u.error) say('تعذّر تحميل جميع حسابات Auth: ' + errorText(u.error));
    if (supervisorOwner && a.error) say('تعذّر تحميل سجل النشاط الكامل: ' + errorText(a.error));
    if (supervisorOwner && activitySessionResult.error) say('تعذّر تحميل جلسات النشاط: ' + errorText(activitySessionResult.error));
    subjects = s.data || [];
    notes = n.data || [];
    reports = r.data || [];
    users = u.error ? [] : u.data || [];
    activity = a.error ? [] : a.data || [];
    activitySessions = activitySessionResult.error ? [] : activitySessionResult.data || [];
    siteSettings = settings.error ? {} : settings.data?.settings || {};
    paintWeeklyHomeVisibility();
    courses = c.error ? [] : c.data || [];
    scheduleEvents = ev.error ? [] : ev.data || [];
    weeklyRows = wk.error ? [] : wk.data || [];
    rooms = rm.error ? [] : rm.data || [];
    reportWeeklyScope();
    if (wk.error) {
      const status = $('#weekly-save-message');
      if (status) status.textContent = 'تعذّر تحميل بيانات الجدول: ' + errorText(wk.error);
    }
    suggestions = sug.error ? [] : sug.data || [];
    contactMessages = cm.error ? [] : cm.data || [];
    renderSuggestions();
    const activitySummary = $('#admin-activity-summary');
    if (activitySummary)
      activitySummary.textContent = `${users.length} حساب مسجل · ${activity.length} نشاط مسجل ضمن آخر 500 نشاط · ${[...reports, ...suggestions.filter(isReport)].filter((x) => !x.resolved).length} بلاغ مفتوح`;
    renderAll();
    renderV28Insights();
    const stats = $('#v20-subject-stats');
    if (stats)
      stats.innerHTML = subjects.length
        ? subjects
            .map(
              (s) =>
                `<div class="admin-row"><strong>${esc(s.name)}</strong><small>${notes.filter((n) => n.subject_id === s.id).length} ملازم</small></div>`,
            )
            .join('')
        : '<p class="muted">لا توجد مواد حتى الآن.</p>';
    renderCourses();
    renderSchedule();
    if (!$('#panel-legacy-announcements')?.hidden)
      await loadLegacyAnnouncements().catch(legacyError);
    if (!weeklyEditorDirty) renderWeeklyEditor(weeklyDraft);
    reportWeeklyScope();
    fillSettings();
    if (u.error) say('تعذر تحميل قائمة المستخدمين: ' + errorText(u.error));
  }
  async function runReadOnlyHealthCheck() {
    const host = $('#health-results');
    if (!host) return;
    host.textContent = 'جارٍ التحقق من الاتصال...';
    const tables = [
      ['المجموعات الدراسية', 'weekly_schedule_slots'],
      ['الامتحانات والواجبات', 'schedule_events'],
      ['المواد', 'subjects'],
      ['الطلاب', 'profiles'],
    ];
    const results = await Promise.all(
      tables.map(async ([name, table]) => {
        try {
          const r = await db.from(table).select('id').limit(1);
          return { name, error: r.error };
        } catch (e) {
          return { name, error: e };
        }
      }),
    );
    host.innerHTML = results
      .map(
        (x) =>
          /* HTML */ `<article class="health-result">
            <strong>${esc(x.name)}</strong
            ><small class="${x.error ? 'health-fail' : 'health-ok'}"
              >${x.error ? esc(errorText(x.error)) : 'الاتصال سليم'}</small
            >
          </article>`,
      )
      .join('');
  }
  $('#run-health-check')?.addEventListener('click', runReadOnlyHealthCheck);
  function renderV28Insights() {
    const host = $('#v28-insights');
    if (!host) return;
    const now = Date.now(),
      recent = activity.filter(
        (a) => a.created_at && now - new Date(a.created_at).getTime() <= 7 * 86400000,
      ),
      month = activity.filter(
        (a) => a.created_at && now - new Date(a.created_at).getTime() <= 30 * 86400000,
      );
    const unique = (a) => new Set(a.map((x) => x.user_id).filter(Boolean)).size;
    const opens = activity.filter((x) => x.event_type === 'open_note');
    const count = {};
    for (const a of opens) {
      count[a.details || 'ملزمة'] = (count[a.details || 'ملزمة'] || 0) + 1;
    }
    const top = Object.entries(count)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);
    const byGroup = ['A', 'B', 'C', 'D']
      .map(
        (g) =>
          `<div><strong>${g}</strong><span>${users.filter((u) => u.role === 'student' && u.group_code === g).length} طالب</span></div>`,
      )
      .join('');
    host.innerHTML = /* HTML */ `<div class="v28-stat-grid">
        <div>
          <strong>${users.filter((u) => u.role === 'student').length}</strong
          ><span>طالب مسجّل</span>
        </div>
        <div><strong>${unique(recent)}</strong><span>نشط خلال 7 أيام*</span></div>
        <div><strong>${unique(month)}</strong><span>نشط خلال 30 يومًا*</span></div>
        <div><strong>${opens.length}</strong><span>فتح ملزمة مسجّل*</span></div>
        <div>
          <strong>${notes.filter((n) => n.is_visible).length}</strong><span>ملزمة منشورة</span>
        </div>
        <div><strong>${suggestions.length}</strong><span>اقتراح / بلاغ</span></div>
      </div>
      <h4>الطلاب حسب المجموعة</h4>
      <div class="v28-stat-grid">${byGroup}</div>
      <h4>أكثر الملازم فتحًا*</h4>
      ${top.length ? `<div class="v28-rank-list">${top.map(([name, n]) => `<div><span>${esc(name)}</span><strong>${n}</strong></div>`).join('')}</div>` : '<p class="muted">لا يوجد نشاط فتح ملازم مسجّل حتى الآن.</p>'}
      <p class="muted">
        *إحصائيات مبنية على آخر ${activity.length} حدث محمّل بحد أقصى 500، وليست تاريخًا كاملًا
        لجميع الطلاب أو سجلًا لتصفحهم خارج الموقع. لا تظهر كلمات المرور أو البيانات الخاصة غير
        المقدمة للموقع.
      </p>`;
  }
  function currentScope() {
    return window.RiwaqAdminScope?.get() || null;
  }
  function inScope(item) {
    const scope = currentScope();
    return (
      !!scope &&
      item?.academic_department_id === scope.academic_department_id &&
      item?.academic_stage_id === scope.academic_stage_id &&
      item?.study_shift === scope.study_shift
    );
  }
  const visibilityAction = (isVisible) => isVisible ? 'hide' : 'publish';

  function configureVisibility(field, key, original, getScope) {
    const fields = $('#edit-fields');
    function sync() {
      const allowed = supervisorAllows(key, visibilityAction(original?.is_visible), getScope());
      field.disabled = !allowed;
      if (!allowed) field.checked = Boolean(original?.is_visible);
    }
    field.checked = original?.is_visible ?? supervisorAllows(key, 'publish', getScope());
    fields.addEventListener('change', (event) => {
      if (event.target.name === 'group_code' || event.target.name === 'event_type') sync();
    }, { signal: editFormEvents.signal });
    sync();
  }

  const canSee = (key, row) =>
    ['view', 'update', 'hide', 'publish', 'delete'].some((action) => supervisorAllows(key, action, row));
  function scopeSubjects() {
    return subjects.filter(inScope);
  }
  function scopeNotes() {
    const ids = new Set(scopeSubjects().map((x) => String(x.id)));
    return notes.filter((n) => inScope(n) && ids.has(String(n.subject_id)));
  }
  function scopeEvents() {
    return scheduleEvents.filter(inScope);
  }
  function scopeWeekly() {
    return weeklyRows.filter(inScope);
  }
  function linkableWeeklyRows(group) {
    const scope = currentScope();
    return scope
      ? scopeWeekly().filter(
          (row) =>
            row.group_code === group &&
            !row.academic_group_id &&
            (!row.university_id || row.university_id === scope.university_id),
        )
      : [];
  }
  $('#link-weekly-track')?.addEventListener('click', async () => {
    const button = $('#link-weekly-track');
    const group = $('#weekly-group').value;
    const groupId = window.RiwaqAdminScope?.groupId(group);
    const rows = linkableWeeklyRows(group);
    if (!supervisorOwner || !groupId || !rows.length) return;
    if (!confirm(`ربط ${rows.length} فترة قديمة بالمجموعة ${group} حسب المسار المسجل؟`)) return;
    button.disabled = true;
    try {
      const result = await db.rpc('riwaq_link_weekly_track_v56', {
        p_group: groupId,
        p_rows: rows.map((row) => row.id),
      });
      if (result.error) throw result.error;
      weeklyEditorDirty = false;
      await loadAll();
      say(`رُبطت ${result.data} فترة محفوظة.`);
    } catch (error) {
      say(errorText(error));
    } finally {
      button.disabled = false;
    }
  });
  function reportWeeklyScope() {
    const scope = currentScope(),
      host = $('#weekly-scope-diagnostics');
    const button = $('#link-weekly-track');
    if (button)
      button.hidden = !supervisorOwner || !linkableWeeklyRows($('#weekly-group')?.value).length;
    if (!host || !supervisorOwner || !scope) return;
    const matching = scopeWeekly();
    const counts = new Map();
    for (const row of matching) {
      const code = String(row.group_code || '?').toUpperCase();
      counts.set(code, (counts.get(code) || 0) + 1);
    }
    const legacy = weeklyRows.filter(
      (x) =>
        !x.academic_group_id || !x.academic_department_id || !x.academic_stage_id || !x.study_shift,
    );
    host.textContent =
      'الفترات المحفوظة بهذا القسم والمرحلة والدوام: ' +
      ([...counts].map(([g, n]) => `المجموعة ${g}: ${n}`).join(' · ') ||
        'لا توجد فترات مرئية في هذا النطاق') +
      (legacy.length
        ? ` · توجد ${legacy.length} فترة قديمة ناقصة الربط الأكاديمي؛ راجع فحص SQL قبل تعديلها.`
        : '');
  }
  function currentGroups() {
    return window.RiwaqAdminScope?.groups?.() || [];
  }
  function groupOptions(permission, selected, action = 'create') {
    const scope = currentScope();
    const allowed = (code) => supervisorAllows(permission, action, { ...scope, group_code: code });
    const choices = currentGroups().filter((group) => allowed(group.code));
    const options = allowed(null)
      ? '<option value="">كل المجموعات</option>'
      : `<option value="" disabled ${selected ? '' : 'selected'}>اختر المجموعة المسموحة</option>`;
    return (
      options +
      choices
        .map(
          (group) =>
            `<option value="${esc(group.code)}" ${group.code === selected ? 'selected' : ''}>المجموعة ${esc(group.code)}</option>`,
        )
        .join('')
    );
  }
  function renderAll() {
    renderSubjects();
    renderNotes();
    renderReports();
    renderUsers();
  }
  // إدارة الفصول والمواد والملازم
  function renderCourses() {
    const host = $('#admin-courses');
    if (!host) return;
    host.innerHTML = courses.length
      ? courses
          .map(
            (c) =>
              /* HTML */ `<article class="admin-row">
                <span class="subject-icon">▣</span>
                <div class="admin-row-main">
                  <strong>${esc(academicLabel(c.name))}</strong
                  ><small
                    >${esc(c.subtitle || 'بدون وصف')} ·
                    ${subjects.filter((s) => Number(s.semester) === Number(c.id)).length} مواد ·
                    ${c.is_visible ? 'ظاهر للطلاب' : 'مخفي'}</small
                  >
                </div>
                <div class="row-actions">
                  <button class="small-action" data-edit-course="${c.id}">تعديل</button
                  ><button class="small-action" data-toggle-course="${c.id}">
                    ${c.is_visible ? 'إخفاء' : 'إظهار'}</button
                  ><button class="small-action danger" data-delete-course="${c.id}">حذف</button>
                </div>
              </article>`,
          )
          .join('')
      : '<div class="admin-empty">لا توجد فصول. أضف أول فصل من الزر أعلاه.</div>';
    host
      .querySelectorAll('[data-edit-course]')
      .forEach((b) => (b.onclick = () => openCourseForm(Number(b.dataset.editCourse))));
    host
      .querySelectorAll('[data-toggle-course]')
      .forEach((b) => (b.onclick = () => toggleCourse(Number(b.dataset.toggleCourse))));
    host
      .querySelectorAll('[data-delete-course]')
      .forEach((b) => (b.onclick = () => deleteCourse(Number(b.dataset.deleteCourse))));
    const filter = $('#filter-semester');
    if (filter) {
      const selected = filter.value;
      filter.innerHTML =
        '<option value="all">كل الفصول</option>' +
        courses.map((c) => `<option value="${c.id}">${esc(academicLabel(c.name))}</option>`).join('');
      filter.value = [...filter.options].some((o) => o.value === selected) ? selected : 'all';
    }
  }
  function openCourseForm(id) {
    const c = id ? courses.find((x) => Number(x.id) === Number(id)) : null;
    openDialog(
      c ? 'تعديل الفصل الدراسي' : 'إضافة فصل',
      `<label>اسم الفصل الدراسي<input name="name" required maxlength="100" value="${esc(c?.name || '')}"></label><label>وصف مختصر<input name="subtitle" maxlength="160" value="${esc(c?.subtitle || '')}" placeholder="مثال: الفصل الدراسي الأول"></label><label>ترتيب الظهور<input name="sort_order" type="number" min="0" value="${Number(c?.sort_order ?? courses.length + 1)}"></label><label class="check-field"><input name="is_visible" type="checkbox" ${c?.is_visible !== false ? 'checked' : ''}> إظهار الفصل الدراسي للطلاب</label>`,
      'course',
      id,
    );
  }
  async function toggleCourse(id) {
    const c = courses.find((x) => Number(x.id) === id);
    if (!c) return;
    const { error } = await db
      .from('courses')
      .update({ is_visible: !c.is_visible, updated_at: new Date().toISOString() })
      .eq('id', id);
    if (error) return say(errorText(error));
    await loadAll();
    say(c.is_visible ? 'تم إخفاء الفصل الدراسي.' : 'تم إظهار الفصل الدراسي.');
  }
  async function deleteCourse(id) {
    const c = courses.find((x) => Number(x.id) === id);
    if (!c) return;
    if (subjects.some((s) => Number(s.semester) === id))
      return say(
        'لا يمكن حذف فصل يحتوي مواد. انقل المواد أو احذفها أولاً، أو أخفِ الفصل الدراسي بدلاً من حذفه.',
      );
    if (!confirm(`حذف الفصل الدراسي «${c.name}»؟`)) return;
    const { error } = await db.from('courses').delete().eq('id', id);
    if (error) return say(errorText(error));
    await loadAll();
    say('تم حذف الفصل الدراسي.');
  }
  function renderSubjects() {
    const sem = $('#filter-semester').value,
      q = $('#subject-filter').value.trim().toLocaleLowerCase('ar');
    const arr = scopeSubjects().filter(
      (s) =>
        canSee('subjects', s) &&
        (sem === 'all' || String(s.semester) === sem) &&
        (!q || s.name.toLocaleLowerCase('ar').includes(q)),
    );
    const subjectSort = $('#subject-sort')?.value || 'manual';
    arr.sort((a,b) => subjectSort === 'name-asc' ? a.name.localeCompare(b.name,'ar')
      : subjectSort === 'name-desc' ? b.name.localeCompare(a.name,'ar')
      : subjectSort === 'visible' ? Number(b.is_visible)-Number(a.is_visible) || Number(a.sort_order)-Number(b.sort_order)
      : Number(a.sort_order)-Number(b.sort_order));
    $('#admin-subjects').innerHTML = arr.length
      ? arr
          .map(
            (s) =>
              /* HTML */ `<article class="admin-row">
                <span class="subject-icon">${esc(s.icon || '▤')}</span>
                <div class="admin-row-main">
                  <strong>${esc(s.name)}</strong
                  ><small
                    >${esc(academicLabel(courses.find((c) => Number(c.id) === Number(s.semester))?.name) || 'الفصل الدراسي ' + s.semester)}
                    · ${notes.filter((n) => n.subject_id === s.id).length} ملازم ·
                    ${s.is_visible ? 'ظاهر للطلاب' : 'مخفي'}</small
                  >
                </div>
                <div class="row-actions">
                  <button class="small-action" data-edit-subject="${esc(s.id)}">تعديل</button
                  ><button class="small-action" data-add-note-for="${esc(s.id)}">＋ ملزمة</button
                  ><button class="small-action" data-toggle-subject="${esc(s.id)}">
                    ${s.is_visible ? 'إخفاء' : 'إظهار'}</button
                  ><button class="small-action danger" data-delete-subject="${esc(s.id)}">
                    حذف
                  </button>
                </div>
              </article>`,
          )
          .join('')
      : '<div class="admin-empty">لا توجد مواد تطابق البحث.</div>';
    $('#admin-subjects')
      .querySelectorAll('[data-edit-subject]')
      .forEach((b) => (b.onclick = () => openSubjectForm(b.dataset.editSubject)));
    $('#admin-subjects')
      .querySelectorAll('[data-add-note-for]')
      .forEach((b) => (b.onclick = () => openNoteForm(null, b.dataset.addNoteFor)));
    $('#admin-subjects')
      .querySelectorAll('[data-toggle-subject]')
      .forEach((b) => (b.onclick = () => toggleSubject(b.dataset.toggleSubject)));
    $('#admin-subjects')
      .querySelectorAll('[data-delete-subject]')
      .forEach((b) => (b.onclick = () => deleteSubject(b.dataset.deleteSubject)));
  }
  async function toggleSubject(id) {
    const item = subjects.find((s) => String(s.id) === String(id));
    if (!item) return;
    if (!supervisorAllows('subjects', visibilityAction(item.is_visible), item))
      return say('لا تملك صلاحية إظهار أو إخفاء المادة.');
    const res = await db
      .from('subjects')
      .update({ is_visible: !item.is_visible, updated_at: new Date().toISOString() })
      .eq('id', id);
    if (res.error) return say(errorText(res.error));
    await loadAll();
    say(item.is_visible ? 'تم إخفاء المادة.' : 'تم إظهار المادة.');
  }
  function renderNotes() {
    const q = $('#note-filter').value.trim().toLocaleLowerCase('ar');
    const semester = $('#note-semester-filter')?.value || 'all';
    const subjectSelect = $('#note-subject-filter');
    if (subjectSelect) {
      const previous = subjectSelect.value || 'all';
      const scopedSubjects = scopeSubjects().filter(subject => semester === 'all' || String(subject.semester) === semester);
      subjectSelect.replaceChildren(new Option('كل المواد', 'all'));
      scopedSubjects.forEach(subject => subjectSelect.add(new Option(subject.name, subject.id)));
      subjectSelect.value = [...subjectSelect.options].some(option => option.value === previous) ? previous : 'all';
    }
    const subjectId = subjectSelect?.value || 'all';
    const arr = scopeNotes().filter(n =>
      canSee('notes', n) &&
      (semester === 'all' || String(n.subjects?.semester || '') === semester) &&
      (subjectId === 'all' || String(n.subject_id) === subjectId) &&
      `${n.title} ${n.subjects?.name || ''}`.toLocaleLowerCase('ar').includes(q)
    );
    const noteSort = $('#note-sort')?.value || 'manual';
    arr.sort((a,b) => noteSort === 'name-asc' ? a.title.localeCompare(b.title,'ar')
      : noteSort === 'name-desc' ? b.title.localeCompare(a.title,'ar')
      : noteSort === 'newest' ? Date.parse(b.created_at||'')-Date.parse(a.created_at||'')
      : Number(a.sort_order)-Number(b.sort_order));
    const shown = showAllNotes ? arr : arr.slice(0, 20);
    $('#notes-visible-count').textContent = `المعروض ${shown.length} من ${arr.length} ملزمة`;
    const showButton = $('#notes-show-all');
    showButton.hidden = arr.length <= 20;
    showButton.textContent = showAllNotes ? 'عرض مختصر' : 'إظهار كل الملازم';
    showButton.setAttribute('aria-expanded', String(showAllNotes));
    $('#admin-notes').innerHTML = shown.length
      ? shown.map(n => `<article class="admin-row">
          <span class="file-icon">${esc((n.file_type || 'PDF').slice(0,4))}</span>
          <div class="admin-row-main"><strong>${esc(n.title)}</strong><small>${esc(n.subjects?.name || 'مادة غير معروفة')} · الفصل ${Number(n.subjects?.semester) || 'غير محدد'} · ${n.is_visible ? 'ظاهر للطلاب' : 'مخفي'}${n.drive_url ? ' · رابط مضاف' : ' · لا يوجد رابط'}</small></div>
          <div class="row-actions"><button class="small-action" data-edit-note="${esc(n.id)}">تعديل</button><button class="small-action" data-toggle-note="${esc(n.id)}">${n.is_visible ? 'إخفاء' : 'إظهار'}</button><button class="small-action danger" data-delete-note="${esc(n.id)}">حذف</button></div>
        </article>`).join('')
      : '<div class="admin-empty">لا توجد ملازم تطابق الفلاتر الحالية.</div>';
    $('#admin-notes').querySelectorAll('[data-edit-note]').forEach(b => b.onclick = () => openNoteForm(b.dataset.editNote));
    $('#admin-notes').querySelectorAll('[data-toggle-note]').forEach(b => b.onclick = () => toggleNote(b.dataset.toggleNote));
    $('#admin-notes').querySelectorAll('[data-delete-note]').forEach(b => b.onclick = () => deleteNote(b.dataset.deleteNote));
  }
  const weekDays = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  function subjectOptions(selected = '') {
    return (
      '<option value="">اختر المادة</option>' +
      scopeSubjects()
        .map(
          (s) =>
            `<option value="${esc(s.id)}" ${String(selected) === String(s.id) ? 'selected' : ''}>${esc(s.name)}</option>`,
        )
        .join('')
    );
  }
  function weeklySlotCard(day, row = {}) {
    const fragment = $('#weekly-slot-template').content.cloneNode(true);
    const card = fragment.firstElementChild;
    const input = (name) => card.querySelector('.weekly-' + name);
    card.dataset.day = day;
    card.dataset.id = row.id || '';
    input('slot-kind').value = row.slot_type || 'lecture';
    const selectedGroup = $('#weekly-group')?.value;
    const subjectsForGroup = scopeSubjects().filter(
      (subject) => !subject.group_code || subject.group_code === selectedGroup,
    );
    input('subject').append(
      ...subjectsForGroup.map((subject) => new Option(subject.name, subject.id)),
    );
    if (row.subject_id && !subjectsForGroup.some((subject) => subject.id === row.subject_id))
      input('subject').add(new Option('المادة المحفوظة سابقًا', row.subject_id));
    input('subject').value = row.subject_id || '';
    input('title').value = row.title || '';
    input('doctor').value = row.doctor_name || '';
    input('start').value = String(row.start_time || '').slice(0, 8);
    input('end').value = String(row.end_time || '').slice(0, 8);

    const context = currentScope();
    const activeRooms = rooms.filter(
      (room) =>
        (!room.university_id || room.university_id === context?.university_id) &&
        (!room.department_id || room.department_id === context?.academic_department_id),
    );
    const roomPicker = input('room');
    activeRooms.forEach((room) =>
      roomPicker.add(new Option(room.name, room.id), roomPicker.options[1]),
    );
    const savedRoom = String(row.room || row.location || '').trim();
    const registered = row.room_id && activeRooms.find((room) => room.id === row.room_id);
    roomPicker.value = registered?.id || (savedRoom ? 'other' : '');
    input('room-other').value = registered ? '' : savedRoom;
    input('room-other').hidden = roomPicker.value !== 'other';
    if (row.room_id && !registered && savedRoom) {
      roomPicker.add(new Option(savedRoom + ' (محفوظة)', row.room_id));
      roomPicker.value = row.room_id;
      input('room-other').hidden = true;
    }

    const canEdit = !row.id || supervisorAllows('schedule', 'update');
    const canDelete = !row.id || supervisorAllows('schedule', 'delete');
    card.querySelectorAll('input,select,.weekly-up,.weekly-down').forEach((control) => {
      control.disabled = !canEdit;
    });
    card.querySelector('.weekly-remove').hidden = !canDelete;
    return card;
  }
  function addWeeklySlot(day, row = {}) {
    const host = document.querySelector(`#weekly-day-${day} .weekly-day-slots`);
    if (!host) return;
    const card = weeklySlotCard(day, row);
    host.appendChild(card);
    const refresh = () => {
      [...host.querySelectorAll('.weekly-slot-card')].forEach(
        (node, i) => (node.querySelector('.slot-order-badge').textContent = `الفترة ${i + 1}`),
      );
    };
    const toggle = () => {
      const isLecture = card.querySelector('.weekly-slot-kind').value === 'lecture';
      card.querySelector('.weekly-slot-fields').hidden = !isLecture;
      card
        .querySelectorAll(
          '.weekly-title,.weekly-subject,.weekly-doctor,.weekly-start,.weekly-end,.weekly-room,.weekly-room-other',
        )
        .forEach(
          (x) =>
            (x.disabled = !isLecture || Boolean(row.id && !supervisorAllows('schedule', 'update'))),
        );
    };
    const colorPicker = card.querySelector('.weekly-color-preset'),
      customColor = card.querySelector('.weekly-color-custom');
    if (row.card_color) {
      const choices = ['#267B62', '#356DB2', '#B84F63', '#946BAA'];
      colorPicker.value = choices.includes(row.card_color) ? row.card_color : 'custom';
      customColor.value = /^#[0-9a-f]{6}$/i.test(row.card_color) ? row.card_color : '#356DB2';
      customColor.hidden = colorPicker.value !== 'custom';
    }
    colorPicker.addEventListener('change', () => {
      customColor.hidden = colorPicker.value !== 'custom';
    });
    const roomControl = card.querySelector('.weekly-room'),
      other = card.querySelector('.weekly-room-other');
    roomControl.addEventListener('change', () => {
      other.hidden = roomControl.value !== 'other';
    });
    card.querySelector('.weekly-slot-kind').addEventListener('change', toggle);
    card.querySelector('.weekly-remove').onclick = () => {
      card.remove();
      refresh();
    };
    card.querySelector('.weekly-up').onclick = () => {
      if (card.previousElementSibling) {
        host.insertBefore(card, card.previousElementSibling);
        refresh();
      }
    };
    card.querySelector('.weekly-down').onclick = () => {
      if (card.nextElementSibling) {
        host.insertBefore(card.nextElementSibling, card);
        refresh();
      }
    };
    toggle();
    refresh();
  }
  let weeklyEditorDirty = false,
    activeWeekDay = 0,
    weeklySnapshot = [],
    weeklyDraft = null;
  function showEditorDay(day) {
    activeWeekDay = day;
    document
      .querySelectorAll('.weekly-day-block')
      .forEach((el) => (el.hidden = Number(el.dataset.day) !== day));
    document.querySelectorAll('[data-editor-day]').forEach((el) => {
      const active = Number(el.dataset.editorDay) === day;
      el.classList.toggle('active', active);
      el.setAttribute('aria-pressed', String(active));
    });
  }
  // محرر الجدول الأسبوعي
  function renderWeeklyEditor(draft = null) {
    weeklyDraft = draft;
    weeklyEditorDirty = false;
    weeklySnapshot = [];
    const host = $('#weekly-editor-rows'),
      picker = $('#weekly-day-chooser');
    if (!host) return;
    const visibility = $('#weekly-visibility');
    if (visibility) visibility.hidden = true;
    const g = String($('#weekly-group')?.value || '').toUpperCase();
    if (!g) {
      host.innerHTML =
        '<p class="admin-empty">اختر مجموعة دراسية من المسار الحالي، أو أضف مجموعة جديدة.</p>';
      if (picker) picker.innerHTML = '';
      return;
    }
    host.innerHTML = weekDays
      .map(
        (day, i) =>
          `<section id="weekly-day-${i}" data-day="${i}" class="weekly-day-block v25-edit-day" hidden><div class="weekly-day-heading"><strong>محاضرات ${day}</strong><button type="button" class="small-action add-weekly-day" data-day="${i}">＋ إضافة محاضرة / فترة</button></div><div class="weekly-day-slots"></div><div class="v25-empty-day" hidden>لا توجد فترات لهذا اليوم. يمكنك تركه فارغًا.</div></section>`,
      )
      .join('');
    if (
      !['view', 'create', 'update', 'delete', 'hide', 'publish'].some((action) => supervisorAllows('schedule', action))
    ) {
      host.textContent = 'لا توجد صلاحية لهذا الجدول.';
      if (picker) picker.replaceChildren();
      refineDelegatedButtons(document);
      return;
    }
    const groupId = window.RiwaqAdminScope?.groupId(g);
    const published = groupId ? weeklyRows.filter((row) => row.academic_group_id === groupId) : [];
    if (visibility) {
      const hasVisibleRows = published.some((row) => row.is_visible);
      visibility.hidden = !published.length ||
        !supervisorAllows('schedule', visibilityAction(hasVisibleRows));
      visibility.textContent = hasVisibleRows ? 'إخفاء الجدول عن الطلاب' : 'إظهار الجدول للطلاب';
      visibility.dataset.visible = String(!hasVisibleRows);
    }
    const groupRows = draft ? draft.slots : published;
    weeklySnapshot = draft
      ? draft.expected
      : published.map(({ id, updated_at }) => ({ id, updated_at }));
    if ($('#rv58-weekly-history').open) loadWeeklyHistory();
    for (let i = 0; i < 7; i++) {
      groupRows
        .filter((row) => Number(row.day_of_week) === i)
        .sort((a, b) => a.slot_order - b.slot_order)
        .forEach((row) => addWeeklySlot(i, row));
    }
    if (picker) {
      picker.innerHTML = weekDays
        .map(
          (day, i) =>
            `<button type="button" class="v25-day-tab" data-editor-day="${i}" aria-pressed="false">${day}<small>${groupRows.filter((row) => Number(row.day_of_week) === i).length || '—'}</small></button>`,
        )
        .join('');
      picker
        .querySelectorAll('[data-editor-day]')
        .forEach((b) => (b.onclick = () => showEditorDay(Number(b.dataset.editorDay))));
    }
    host
      .querySelectorAll('.add-weekly-day')
      .forEach((b) => b.addEventListener('click', () => addWeeklySlot(Number(b.dataset.day))));
    const title = $('#editing-weekly-group-name');
    if (title) title.textContent = g;
    showEditorDay(activeWeekDay);
    refineDelegatedButtons(document);
  }
  function readWeeklySlot(card, day, index) {
    const input = (name) => card.querySelector('.weekly-' + name);
    const kind = input('slot-kind').value;
    const lecture = kind === 'lecture';
    const original = weeklyRows.find((row) => row.id === card.dataset.id);
    const start = lecture ? input('start').value : null;
    const end = lecture ? input('end').value : null;
    const title = input('title').value.trim();
    const subject = input('subject').value || null;
    if (lecture && (!start || !end || end <= start))
      throw new Error(`حدد بداية ونهاية صحيحتين لمحاضرة يوم ${weekDays[day]}.`);
    if (lecture && !subject && !title)
      throw new Error(`اختر مادة أو اكتب عنوان محاضرة يوم ${weekDays[day]}.`);
    const roomValue = input('room').value;
    const roomId = lecture && roomValue && roomValue !== 'other' ? roomValue : null;
    const selectedRoom = rooms.find((room) => room.id === roomId);
    const room = !lecture
      ? null
      : selectedRoom?.name ||
        (roomValue === 'other'
          ? input('room-other').value.trim()
          : roomId
            ? original?.room || original?.location
            : null);
    const preset = input('color-preset').value;
    return {
      id: card.dataset.id || null,
      day_of_week: day,
      slot_order: index + 1,
      slot_type: kind,
      title: lecture ? title : kind === 'break' ? 'استراحة' : 'OFF',
      subject_id: lecture ? subject : null,
      doctor_name: lecture ? input('doctor').value.trim() || null : null,
      start_time: start,
      end_time: end,
      room,
      room_id: roomId,
      card_color: lecture
        ? preset === 'custom'
          ? input('color-custom').value
          : preset || null
        : null,
    };
  }
  function collectWeeklyRows(groupId) {
    const editSaved = supervisorAllows('schedule', 'update');
    const originals = weeklyRows.filter((row) => row.academic_group_id === groupId);
    return weekDays.flatMap((_, day) => {
      let nextOrder = Math.max(
        0,
        ...originals.filter((row) => +row.day_of_week === day).map((row) => +row.slot_order),
      );
      return [...document.querySelectorAll(`#weekly-day-${day} .weekly-slot-card`)].map(
        (card, index) => {
          if (editSaved) return readWeeklySlot(card, day, index);
          const original = originals.find((row) => row.id === card.dataset.id);
          if (original)
            return {
              id: original.id,
              day_of_week: original.day_of_week,
              slot_order: original.slot_order,
              slot_type: original.slot_type,
              keep: true,
            };
          return readWeeklySlot(card, day, nextOrder++);
        },
      );
    });
  }
  const weeklyGroupId = () => window.RiwaqAdminScope?.groupId($('#weekly-group')?.value);
  function weeklyStatus(text) {
    $('#weekly-save-message').textContent = text;
  }
  async function saveWeeklyDraft() {
    const groupId = weeklyGroupId(),
      button = $('#rv58-save-draft');
    if (!groupId || !['create','update','delete'].some((action)=>supervisorAllows('schedule',action)))
      return weeklyStatus('اختر مجموعة تملك صلاحية تحرير جدولها.');
    button.disabled = true;
    try {
      const draft = {
        group_id: groupId,
        slots: collectWeeklyRows(groupId),
        expected: weeklySnapshot,
        saved_at: new Date().toISOString(),
        revision: crypto.randomUUID(),
      };
      const result = await db
        .from('riwaq_weekly_drafts')
        .upsert(draft, { onConflict: 'group_id' })
        .select('revision')
        .single();
      if (result.error) throw result.error;
      if (weeklyGroupId() === groupId) {
        weeklyDraft = draft;
        weeklyEditorDirty = false;
        weeklyStatus('حُفظت المسودة. اضغط «نشر جدول المجموعة» حتى تظهر للطلاب.');
      }
    } catch (error) {
      weeklyStatus('تعذّر حفظ المسودة: ' + errorText(error));
    } finally {
      button.disabled = false;
    }
  }
  async function openWeeklyDraft() {
    const groupId = weeklyGroupId(),
      button = $('#rv58-load-draft');
    if (!groupId || !['view','create','update','delete','hide','publish'].some((action)=>supervisorAllows('schedule',action)))
      return weeklyStatus('اختر مجموعة تملك صلاحية جدولها.');
    if (weeklyEditorDirty && !confirm('هل تريد فتح المسودة واستبدال التعديلات المفتوحة؟')) return;
    button.disabled = true;
    try {
      const result = await db
        .from('riwaq_weekly_drafts')
        .select('*')
        .eq('group_id', groupId)
        .maybeSingle();
      if (result.error) throw result.error;
      if (weeklyGroupId() !== groupId) return;
      if (!result.data) return weeklyStatus('ماكو مسودة محفوظة لهذه المجموعة.');
      renderWeeklyEditor(result.data);
      weeklyStatus('المسودة مفتوحة للمراجعة. التغييرات تظهر للطلاب بعد النشر.');
    } catch (error) {
      weeklyStatus('تعذّر فتح المسودة: ' + errorText(error));
    } finally {
      button.disabled = false;
    }
  }
  // استرجاع مسودات الجدول وإصداراته
  async function loadWeeklyHistory() {
    const host = $('#rv58-weekly-versions'),
      groupId = weeklyGroupId();
    host.replaceChildren();
    if (!groupId || !['view','create','update','delete','hide','publish'].some((action)=>supervisorAllows('schedule',action))) return;
    const result = await db
      .from('riwaq_weekly_versions')
      .select('id,saved_at')
      .eq('group_id', groupId)
      .order('saved_at', { ascending: false })
      .limit(15);
    if (weeklyGroupId() !== groupId) return;
    host.replaceChildren();
    if (result.error || !result.data?.length) {
      host.textContent = result.error ? 'تعذّر قراءة سجل الجدول.' : 'ماكو نسخة سابقة بعد.';
      return;
    }
    for (const version of result.data) {
      const row = document.createElement('div');
      row.className = 'admin-row';
      const date = document.createElement('span');
      date.textContent = new Date(version.saved_at).toLocaleString('ar-IQ',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Baghdad'});
      const restore = document.createElement('button');
      restore.type = 'button';
      restore.className = 'small-action';
      restore.textContent = 'استرجاع هذه النسخة';
      restore.hidden = !supervisorOwner;
      restore.onclick = async () => {
        if (weeklyGroupId() !== groupId) return;
        restore.disabled = true;
        clearWeeklyRoomConflicts();
        weeklyStatus('جارٍ فحص قاعات النسخة السابقة…');
        try {
          const stored = await db.from('riwaq_weekly_versions').select('slots')
            .eq('id', version.id).eq('group_id', groupId).single();
          if (stored.error) throw stored.error;
          if (weeklyGroupId() !== groupId || !await checkWeeklyRooms(groupId, stored.data.slots)) {
            weeklyStatus('راجع تعارض القاعات قبل استرجاع الجدول.');
            return;
          }
          if (weeklyGroupId() !== groupId || !confirm('استرجاع النسخة السابقة ونشرها للطلاب؟')) {
            weeklyStatus('أُلغي الاسترجاع.');
            return;
          }
          const expected = weeklyRows
            .filter((item) => item.academic_group_id === groupId)
            .map(({ id, updated_at }) => ({ id, updated_at }));
          const result = await db.rpc('riwaq_restore_weekly_v58', {
            p_version: version.id,
            p_expected: expected,
          });
          if (result.error) throw result.error;
          if (weeklyGroupId() === groupId) weeklyEditorDirty = false;
          await loadAll();
          if (weeklyGroupId() === groupId) weeklyStatus('استُرجعت النسخة ونُشرت.');
        } catch (error) {
          weeklyStatus(errorText(error));
        } finally {
          restore.disabled = false;
        }
      };
      row.append(date);
      if (supervisorOwner) row.append(restore);
      host.append(row);
    }
  }
  async function loadAdminAudit() {
    const host = $('#change-log-rows') || $('#rv58-audit-rows');
    if (!supervisorOwner || !host) return;
    host.textContent = 'جارٍ تحميل سجل التغييرات…';
    const result = await db.from('riwaq_audit_entries')
      .select('id,actor_id,table_name,operation,happened_at,before_value,after_value')
      .order('id', { ascending: false }).limit(200);
    if (result.error) { host.textContent = 'تعذّر قراءة السجل. تأكد من تطبيق ترقية قاعدة البيانات v106.'; return; }
    const accountNames = new Map(users.map((user) => [user.id, user.display_name || user.email]));
    const modules = {
      subjects:'المواد', notes:'الملازم', weekly_schedule_slots:'الجدول الأسبوعي',
      schedule_events:'الامتحانات والمواعيد', riwaq_delegations:'الصلاحيات',
      riwaq_posts:'الأحداث والمصادر', riwaq_overlays:'الإعلانات الطارئة',
      riwaq_rooms:'القاعات', riwaq_notifications:'الإشعارات',
      riwaq_study_content:'مركز الدراسة', courses:'الفصول الدراسية',
      riwaq_celebrations:'أعياد الميلاد والاحتفالات', riwaq_universities:'الجامعات',
      academic_departments:'الأقسام', academic_stages:'المراحل', academic_groups:'المجموعات',
    };
    const opFilter = $('#change-log-operation')?.value || 'all';
    const search = ($('#change-log-search')?.value || '').trim().toLocaleLowerCase('ar');
    host.replaceChildren();
    for (const entry of result.data || []) {
      const moduleName = modules[entry.table_name] || entry.table_name;
      const who = accountNames.get(entry.actor_id) || (entry.actor_id ? 'حساب إداري (' + entry.actor_id.slice(0,8) + ')' : 'النظام');
      const operation = ({INSERT:'إضافة',UPDATE:'تعديل',DELETE:'حذف'})[entry.operation] || entry.operation;
      if (opFilter !== 'all' && entry.operation !== opFilter) continue;
      if (search && !(moduleName + ' ' + entry.table_name + ' ' + who).toLocaleLowerCase('ar').includes(search)) continue;
      const row = document.createElement('article'); row.className = 'change-log-entry';
      const head = document.createElement('div'); head.className = 'change-log-entry-head';
      const title = document.createElement('strong'); title.textContent = moduleName + ' · ' + operation;
      const actor = document.createElement('span'); actor.textContent = 'بواسطة: ' + who;
      const date = document.createElement('time'); date.dateTime = entry.happened_at;
      date.textContent = new Date(entry.happened_at).toLocaleString('ar-IQ',{timeZone:'Asia/Baghdad',dateStyle:'medium',timeStyle:'short'});
      head.append(title, actor, date); row.append(head);
      const before = entry.before_value || {}, after = entry.after_value || {};
      const keys = ['title','name','description','event_at','start_time','end_time','room','status','is_visible','active','exam_plan_type'];
      const labels = {title:'العنوان',name:'الاسم',description:'الوصف',event_at:'الموعد',start_time:'البداية',end_time:'النهاية',room:'القاعة',status:'الحالة',is_visible:'الظهور',active:'التفعيل',exam_plan_type:'نوع الجدول'};
      const changed = keys.filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]) && (before[key] != null || after[key] != null));
      if (changed.length) { const detail = document.createElement('details'); const summary = document.createElement('summary'); summary.textContent='تفاصيل التغيير'; const text = document.createElement('p'); text.textContent=changed.map((key)=>labels[key]+': '+String(before[key] ?? '—')+' ← '+String(after[key] ?? '—')).join(' · '); detail.append(summary,text); row.append(detail); }
      host.append(row);
    }
    if (!host.children.length) host.textContent = 'لا توجد تغييرات تطابق البحث.';
  }
  function clearWeeklyRoomConflicts() {
    const warning = $('#weekly-room-conflicts');
    warning.hidden = true;
    warning.querySelector('ul').replaceChildren();
  }

  async function checkWeeklyRooms(groupId, rows = null) {
    const result = await db.rpc('riwaq_weekly_room_conflicts_v74', {
      p_group: groupId,
      p_rows: rows,
    });
    if (result.error) {
      if (['PGRST202', '42883'].includes(result.error.code))
        throw Error('طبّق ترقية قاعدة البيانات v74 لتفعيل فحص تعارض القاعات.');
      throw result.error;
    }
    const conflicts = result.data || [];
    if (!conflicts.length || weeklyGroupId() !== groupId) return conflicts.length === 0;
    const warning = $('#weekly-room-conflicts');
    const list = warning.querySelector('ul');
    const time = (start, end) => `${String(start).slice(0, 5)}–${String(end).slice(0, 5)}`;
    for (const item of conflicts) {
      const line = document.createElement('li');
      const reserved = item.reserved_title ? ' · ' + item.reserved_title : '';
      line.textContent = [
        weekDays[item.day_of_week],
        'القاعة ' + item.room_name,
        item.lecture_title + ' ' + time(item.lecture_start, item.lecture_end),
        'محجوزة للمجموعة ' + (item.reserved_group || 'المحددة')
          + reserved + ' ' + time(item.reserved_start, item.reserved_end),
      ].join(' · ');
      list.append(line);
    }
    warning.hidden = false;
    warning.focus({ preventScroll: true });
    return false;
  }

  async function saveWeeklyTable() {
    const msg = $('#weekly-save-message'),
      button = $('#save-weekly-table');
    const group = $('#weekly-group')?.value || '';
    const groupId = window.RiwaqAdminScope?.groupId(group);
    if (!groupId) {
      msg.textContent = 'اختر المجموعة قبل الحفظ.';
      return;
    }
    if (!weeklyDraft?.revision &&
        !['create', 'update', 'delete'].some((action) => supervisorAllows('schedule', action)))
      return say('لا تملك صلاحية تعديل الجدول مباشرة. اختر مسودة محفوظة لنشرها.');

    if (
      weeklyRows.some(
        (row) =>
          row.group_code === group &&
          !row.academic_group_id &&
          (inScope(row) ||
            (!row.academic_department_id && window.RiwaqAdminScope?.isLegacyTrack())),
      )
    ) {
      msg.textContent = 'توجد فترات قديمة بلا معرّف مجموعة. افحص الربط قبل الحفظ.';
      return;
    }

    button.disabled = true;
    clearWeeklyRoomConflicts();
    msg.textContent = 'جارٍ فحص تعارض القاعات…';
    try {
      if(!supervisorAllows('schedule','publish')) throw Error('تحتاج إذن نشر جدول هذه المجموعة.');
      if(weeklyDraft?.revision && weeklyEditorDirty)
        throw Error('احفظ التعديلات الجديدة كمسودة قبل النشر.');
      const draftRevision = weeklyDraft?.revision || null;
      const expected = draftRevision ? weeklyDraft.expected : weeklySnapshot;
      const rows = draftRevision ? weeklyDraft.slots : collectWeeklyRows(groupId);
      if (
        !rows.length &&
        weeklySnapshot.length &&
        !confirm(`هل تريد مسح جدول المجموعة ${group}؟`)
      ) {
        msg.textContent = 'أُلغي الحفظ.';
        return;
      }
      if (!await checkWeeklyRooms(groupId, rows)) {
        msg.textContent = 'لم يُنشر الجدول. راجع تعارض القاعات أو أعد اختيار المجموعة.';
        return;
      }
      if (weeklyGroupId() !== groupId || draftRevision !== (weeklyDraft?.revision || null) ||
          (draftRevision ? weeklyEditorDirty : JSON.stringify(rows) !== JSON.stringify(collectWeeklyRows(groupId)))) {
        msg.textContent = 'تغيّر الجدول أثناء الفحص. اضغط نشر لفحص آخر تعديل.';
        return;
      }
      const originals=weeklyRows.filter((item)=>item.academic_group_id===groupId && item.slot_type==='lecture');
      const summaries=[];
      for(const row of rows.filter((item)=>item.slot_type==='lecture'&&!item.keep)){
        const before=originals.find((item)=>item.id===row.id);
        const title=row.title||before?.subjects?.name||subjects.find((item)=>item.id===row.subject_id)?.name||'محاضرة';
        const oldTime=before?.start_time?.slice(0,5),newTime=row.start_time?.slice(0,5);
        if(!before) summaries.push('إضافة '+title+' · '+weekDays[row.day_of_week]+' · '+newTime);
        else {
          const updates=[];
          if(oldTime!==newTime) updates.push('من '+oldTime+' إلى '+newTime);
          if((before.room||'')!==(row.room||'')) updates.push('القاعة من '+(before.room||'—')+' إلى '+(row.room||'—'));
          if(Number(before.day_of_week)!==Number(row.day_of_week)) updates.push('من '+weekDays[before.day_of_week]+' إلى '+weekDays[row.day_of_week]);
          if(updates.length) summaries.push(title+' · '+updates.join(' · '));
        }
      }
      for(const original of originals.filter((item)=>!rows.some((row)=>row.id===item.id&&row.slot_type==='lecture')))
        summaries.push('إلغاء '+(original.title||original.subjects?.name||'محاضرة')+' · '+weekDays[original.day_of_week]);
      const notifyStudents = !$('#weekly-silent-publish')?.checked;
      if(notifyStudents && summaries.length && !confirm('سيصل إشعار إلى المجموعة '+group+' بالتغييرات التالية:\n'+summaries.slice(0,12).join('\n')+
        (summaries.length>12?'\nوتغييرات أخرى.':'')+'\nهل تريد النشر وإرسال الإشعار؟')){
        msg.textContent='لم يُنشر الجدول.';
        return;
      }
      msg.textContent = 'جارٍ حفظ جدول المجموعة…';
      const result = await db.rpc('riwaq_publish_weekly_v106', {
        p_group: groupId, p_rows: rows, p_expected: expected,
        p_draft_revision: draftRevision, p_notify: notifyStudents,
      });
      if (result.error) {
        if (['PGRST202', '42883'].includes(result.error.code))
          throw new Error(
            'دالة الحفظ غير مثبتة. راجع ملفات ترقية قاعدة البيانات في README.md.',
          );
        throw result.error;
      }

      const { data, error } = await db
        .from('weekly_schedule_slots')
        .select('*, subjects(name)')
        .order('day_of_week')
        .order('slot_order');
      weeklyEditorDirty = false;
      if (error) {
        msg.textContent = 'حُفظ الجدول. حدّث الصفحة لاستعادة آخر نسخة قبل تعديلها.';
        return;
      }
      weeklyRows = data || [];
      if ($('#weekly-group')?.value === group) renderWeeklyEditor();
      reportWeeklyScope();
      msg.textContent = (result.data ? `تم حفظ جدول المجموعة ${group}.` : 'الجدول محفوظ بالفعل.') + (notifyStudents && summaries.length ? ' تم إرسال إشعار التحديث.' : ' نُشر بصمت دون إشعار للطلاب.');
    } catch (error) {
      msg.textContent = errorText(error);
    } finally {
      button.disabled = false;
    }
  }
  const scheduleSections = {
    'schedule-weekly': ['lecture', 'الجدول الأسبوعي', 'حرّر جدول المجموعة، ثم انشره عندما يكون جاهزًا.', 'المحاضرات الإضافية', 'إضافة محاضرة'],
    'schedule-exams': ['exam', 'الامتحانات', 'أضف امتحانًا أو جهّز جدول الفصل الدراسي دفعة واحدة.', 'الامتحانات المحفوظة', 'إضافة امتحان'],
    'schedule-assignments': ['assignment', 'الواجبات', 'حدّد المادة والموعد والمجموعة عند إضافة واجب.', 'الواجبات المحفوظة', 'إضافة واجب'],
  };
  let scheduleKind = 'lecture';
  function selectScheduleSection(route) {
    const key = scheduleSections[route] ? route : Object.keys(scheduleSections).find(supervisorHasTab);
    if (!key) return;
    const [kind, title, hint, rows, add] = scheduleSections[key];
    scheduleKind = kind;
    window.RiwaqScheduleKind = kind;
    $('#rv72-schedule-title').textContent = title;
    $('#rv72-schedule-hint').textContent = hint;
    $('#rv72-schedule-list-title').textContent = rows;
    $('#add-schedule-event').textContent = add;
    const attachmentButton = document.querySelector('#schedule-events-mode .riwaq-attachments-open');
    if (attachmentButton) attachmentButton.textContent = kind === 'exam' ? 'مرفقات الامتحانات' : kind === 'assignment' ? 'مرفقات الواجبات' : 'مرفقات المحاضرات';
    $('#schedule-weekly-mode').hidden = kind !== 'lecture';
    $('#schedule-exams-mode').hidden = kind !== 'exam' || !['view', 'create', 'update'].some((action) => hasAction('exams', action));
    $('#schedule-events-mode').hidden = kind === 'exam';
    renderSchedule();
    refineDelegatedButtons();
  }
  function renderSchedule() {
    const host = $('#admin-schedule');
    if (!host) return;
    const rows = scopeEvents().filter(
      (row) =>
        row.event_type === scheduleKind && canSee('schedule', row),
    );
    const labels = { lecture: 'محاضرة', exam: 'امتحان', assignment: 'واجب', other: 'تنبيه' };
    if (scheduleKind === 'exam') host.replaceChildren();
    else host.innerHTML = rows.length
      ? rows
          .map(
            (x) =>
              /* HTML */ `<article class="admin-row">
                <label class="v25-event-check"
                  ><input
                    type="checkbox"
                    data-event-check="${esc(x.id)}"
                    aria-label="تحديد ${esc(x.title)}" /></label
                ><span class="file-icon">${x.event_type === 'exam' ? '✎' : '▦'}</span>
                <div class="admin-row-main">
                  <strong>${esc(x.title)}</strong
                  ><small
                    >${labels[x.event_type] || 'موعد'} · ${esc(x.subjects?.name || 'بدون مادة')} ·
                    ${new Date(x.event_at).toLocaleString('ar-IQ',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Baghdad'})}
                    ${x.location ? '· ' + esc(x.location) : ''} ·
                    ${x.group_code ? 'المجموعة ' + esc(x.group_code) : 'كل المجموعات'} ·
                    ${x.is_visible ? 'ظاهر للطلاب' : 'مخفي'}</small
                  >
                </div>
                <div class="row-actions">
                  <button class="small-action" data-edit-event="${esc(x.id)}">تعديل</button
                  ><button class="small-action" data-toggle-event="${esc(x.id)}">
                    ${x.is_visible ? 'إخفاء' : 'إظهار'}</button
                  ><button class="small-action danger" data-delete-event="${esc(x.id)}">حذف</button>
                </div>
              </article>`,
          )
          .join('')
      : '<div class="admin-empty">لا توجد مواعيد محفوظة لهذا النوع في المسار المحدّد.</div>';
    host
      .querySelectorAll('[data-edit-event]')
      .forEach((b) => (b.onclick = () => openScheduleForm(b.dataset.editEvent)));
    host.querySelectorAll('[data-toggle-event]').forEach((button) => {
      const event = rows.find((row) => row.id === button.dataset.toggleEvent);
      button.hidden = !supervisorAllows('schedule', visibilityAction(event.is_visible), event);
      button.addEventListener('click', async () => {
        if (!event || !supervisorAllows('schedule', visibilityAction(event.is_visible), event)) return;
        button.disabled = true;
        const result = await db
          .from('schedule_events')
          .update({ is_visible: !event.is_visible })
          .eq('id', event.id)
          .select('id')
          .single();
        if (result.error) {
          button.disabled = false;
          return say(errorText(result.error));
        }
        await loadAll();
        say('حُفظ ظهور الموعد.');
      });
    });
    host
      .querySelectorAll('[data-delete-event]')
      .forEach((b) => (b.onclick = () => deleteScheduleEvent(b.dataset.deleteEvent)));
  }
  const legacyStatus = (message) => {
    $('#legacy-archive-status').textContent = message;
  };
  const legacyError = (error) => legacyStatus('تعذّر تحميل الإعلانات القديمة. ' + errorText(error));
  let legacyPages;
  async function loadLegacyAnnouncements() {
    if (!supervisorOwner || !window.RiwaqPublication) return;
    legacyPages ||= window.RiwaqPublication.pages(
      'v27-admin-announcements',
      loadLegacyAnnouncements,
      legacyStatus,
      {
        sort: 'event_at',
        filter: (query) => query.eq('event_type', 'other').like('location', 'announcement:%'),
      },
    );
    const response = await legacyPages(db, 'schedule_events');
    legacyAnnouncements = response.data || [];
    renderAnnouncements();
  }

  function renderAnnouncements() {
    const host = $('#v27-admin-announcements');
    if (!host || !supervisorOwner) return;
    const rows = legacyAnnouncements;
    host.innerHTML = rows.length
      ? rows
          .map((x) => {
            const hasImage = String(x.location || '').startsWith('announcement:https://');
            return `<article class="admin-row v27-admin-announce"><span class="file-icon">♧</span><div class="admin-row-main"><strong>${esc(x.title)}</strong><small>${esc(x.description || 'بدون نص')} · ${x.group_code ? 'المجموعة ' + esc(x.group_code) : 'كل المجموعات'} · ${x.is_visible ? 'ظاهر' : 'مخفي'}${hasImage ? ' · معه صورة' : ''}</small></div><div class="row-actions"><button class="small-action" data-announcement-edit="${esc(x.id)}" ${inScope(x) ? '' : 'hidden'}>تعديل</button><button class="small-action danger" data-announcement-delete="${esc(x.id)}">حذف</button></div></article>`;
          })
          .join('')
      : '<div class="admin-empty">لا توجد إعلانات منشورة أو محفوظة.</div>';
    host
      .querySelectorAll('[data-announcement-edit]')
      .forEach((b) => (b.onclick = () => openAnnouncementForm(b.dataset.announcementEdit)));
    host
      .querySelectorAll('[data-announcement-delete]')
      .forEach((button) => {
        const item = findScheduleEvent(button.dataset.announcementDelete);
        if (!item) return;
        button.onclick = () => window.RiwaqPublication.remove({
          db,
          table: 'schedule_events',
          id: item.id,
          button,
          label: item.title,
          async refresh() {
            scheduleEvents = scheduleEvents.filter((event) => event.id !== item.id);
            renderSchedule();
            await loadLegacyAnnouncements();
          },
          status: legacyStatus,
        });
      });
  }

  function findScheduleEvent(id) {
    return scheduleEvents.find((item) => String(item.id) === String(id))
      || legacyAnnouncements.find((item) => String(item.id) === String(id));
  }

  function openAnnouncementForm(id) {
    const item = id ? findScheduleEvent(id) : null;
    const local = item
      ? new Date(
          new Date(item.event_at).getTime() - new Date(item.event_at).getTimezoneOffset() * 60000,
        )
          .toISOString()
          .slice(0, 16)
      : new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    const image = String(item?.location || '').startsWith('announcement:https://')
      ? String(item.location).slice('announcement:'.length)
      : '';
    openDialog(
      item ? 'تعديل الإعلان' : 'إعلان جديد',
      `<label>عنوان الإعلان<input name="title" required maxlength="180" value="${esc(item?.title || '')}" placeholder="مثال: تنبيه بخصوص دوام الأحد"></label><label>نص الإعلان<textarea name="description" maxlength="1500" rows="5" required>${esc(item?.description || '')}</textarea></label><div class="field-grid"><label>المجموعة المستهدفة<select name="group_code"><option value="">كل المجموعات</option>${['A', 'B', 'C', 'D'].map((g) => `<option value="${g}" ${item?.group_code === g ? 'selected' : ''}>المجموعة ${g}</option>`).join('')}</select></label><label>تاريخ النشر<input name="event_at" type="datetime-local" required value="${local}"></label></div><label>صورة الإعلان (اختيارية، PNG/JPEG/WebP بحد 5MB)<input name="announcement_image" type="file" accept="image/png,image/jpeg,image/webp"></label>${image ? `<img class="v27-image-preview" src="${esc(image)}" alt="صورة الإعلان الحالية"><label class="check-field"><input name="remove_image" type="checkbox"> إزالة الصورة الحالية</label>` : ''}<fieldset class="rv46-attach-inline"><legend>زر مرفق الإعلان (اختياري)</legend><label>عنوان الزر<input name="attach_label" maxlength="100" placeholder="عرض التفاصيل"></label><label>رابط HTTPS<input name="attach_url" type="url" placeholder="https://"></label><label>أو ارفع صورة / PDF<input name="attach_file" type="file" accept="image/png,image/jpeg,image/webp,application/pdf"></label><p class="muted">يُحفظ الرابط أو الملف مع الإعلان، ويظهر كزر للطلاب.</p></fieldset><label class="check-field"><input name="is_visible" type="checkbox" ${item?.is_visible !== false ? 'checked' : ''}> إظهار الإعلان للطلاب</label>`,
      'announcement',
      id,
    );
  }
  async function deleteSelectedEvents() {
    const selected = [...document.querySelectorAll('[data-event-check]:checked')]
      .map((input) => scheduleEvents.find((row) => row.id === input.dataset.eventCheck))
      .filter((row) => row && supervisorAllows('schedule', 'delete', row))
      .map((row) => row.id);
    if (!selected.length) {
      say('اختر عنصرًا واحدًا على الأقل للحذف.');
      return;
    }
    if (!confirm(`هل تريد حذف ${selected.length} عنصرًا محددًا بشكل نهائي؟`)) return;
    const { error } = await db.from('schedule_events').delete().in('id', selected);
    if (error) {
      say(errorText(error));
      return;
    }
    await loadAll();
    say(`تم حذف ${selected.length} عنصرًا.`);
  }
  const eventTypes = { lecture: 'محاضرة', exam: 'امتحان', assignment: 'واجب' };
  function openScheduleForm(id) {
    const item = id ? scheduleEvents.find((row) => row.id === id) : null;
    const visibleTypes = item
      ? [item.event_type]
      : [scheduleKind].filter((type) => hasAction(eventPermission(type), 'create'));
    if (!visibleTypes.length || (item && !supervisorAllows('schedule', 'update', item)))
      return say('لا تملك صلاحية هذه العملية.');
    const local = item
      ? new Date(Date.parse(item.event_at) + 10800000).toISOString().slice(0, 16)
      : '';
    openDialog(item ? 'تعديل الموعد' : 'إضافة موعد دراسي', '', 'schedule', id);
    const host = $('#edit-fields');
    host.replaceChildren($('#schedule-form-template').content.cloneNode(true));
    const field = (name) => host.querySelector(`[name="${name}"]`);
    field('event_type').append(
      ...visibleTypes.map((type) => new Option(eventTypes[type] || type, type)),
    );
    field('event_at').value = local;
    for (const key of ['title', 'location', 'description']) field(key).value = item?.[key] || '';
    field('subject_id').append(
      ...scopeSubjects().map((subject) => new Option(subject.name, subject.id)),
    );
    field('subject_id').value = item?.subject_id || '';
    const populateGroups = () => {
      const permission = eventPermission(field('event_type').value);
      field('group_code').innerHTML = groupOptions(
        permission,
        item?.group_code,
        item ? 'update' : 'create',
      );
    };
    populateGroups();
    const multiToggle = host.querySelector('[name="multi_group_times"]');
    const multiPanel = host.querySelector('[data-exam-multi-groups]');
    const groupLabel = host.querySelector('[data-single-event-group]');
    const timeLabel = host.querySelector('[data-single-event-time]');
    const locationLabel = host.querySelector('[data-single-event-location]');
    const attachDetails = host.querySelector('details');
    const multiToggleLabel = host.querySelector('[data-exam-multi-toggle]');
    multiToggleLabel.hidden = Boolean(item) || !visibleTypes.includes('exam');
    function buildMultiGroupRows() {
      if (multiPanel.childElementCount) return;
      for (const code of ['A', 'B', 'C', 'D']) {
        const card = document.createElement('div');
        card.className = 'exam-multi-group-row';
        card.dataset.groupCode = code;
        const title = document.createElement('strong');
        title.textContent = 'المجموعة ' + code;
        const timeLabel = document.createElement('label');
        timeLabel.textContent = 'تاريخ ووقت الامتحان';
        const timeInput = document.createElement('input');
        timeInput.type = 'datetime-local';
        timeInput.className = 'exam-multi-time';
        timeInput.required = true;
        timeLabel.append(timeInput);
        const roomLabel = document.createElement('label');
        roomLabel.textContent = 'المكان أو القاعة';
        const roomInput = document.createElement('input');
        roomInput.type = 'text';
        roomInput.className = 'exam-multi-room';
        roomInput.maxLength = 120;
        roomInput.placeholder = 'اسم القاعة أو المكان';
        roomLabel.append(roomInput);
        card.append(title, timeLabel, roomLabel);
        multiPanel.append(card);
      }
    }
    const syncMultiGroupMode = () => {
      const enabled = !item && field('event_type').value === 'exam' && multiToggle.checked;
      if (enabled) buildMultiGroupRows();
      multiPanel.hidden = !enabled;
      groupLabel.hidden = enabled;
      timeLabel.hidden = enabled;
      locationLabel.hidden = enabled;
      field('event_at').required = !enabled;
      multiPanel.querySelectorAll('.exam-multi-time').forEach((input) => { input.required = enabled; });
      if (attachDetails) attachDetails.hidden = enabled;
      if (enabled) multiPanel.querySelector('.exam-multi-time')?.focus({ preventScroll: true });
    };
    multiToggle?.addEventListener('change', syncMultiGroupMode);
    field('event_type').addEventListener('change', () => {
      populateGroups();
      syncMultiGroupMode();
    });
    configureVisibility(field('is_visible'), 'schedule', item, () => ({
      ...currentScope(), group_code: field('group_code').value || null,
      event_type: field('event_type').value,
    }));
    field('attach_file').closest('label').hidden = !supervisorOwner;
  }
  async function deleteScheduleEvent(id) {
    const item = scheduleEvents.find((x) => x.id === id);
    if (
      !item ||
      !supervisorAllows('schedule', 'delete', item) ||
      !confirm(`حذف «${item.title}» من الجدول؟`)
    )
      return;
    const result = await db.from('schedule_events').delete().eq('id', id).select('id').maybeSingle();
    if (result.error) return say(errorText(result.error));
    if (!result.data) return say('لم يُحذف السجل. تحقّق من صلاحيتك أو حدّث القائمة.');
    await loadAll();
    const announcement = item.event_type === 'other' && String(item.location || '').startsWith('announcement:');
    say(announcement ? 'تم حذف الإعلان.' : 'تم حذف الموعد.');
  }
  function renderUsers() {
    if (supervisorOwner) window.RiwaqStudentAccounts.render(db, users, activity, activitySessions);
  }
  const isReport = (entry) => String(entry.category || '').includes('بلاغ');
  // بلاغات الطلاب
  function renderReports() {
    const host = $('#admin-reports');
    const records = [
      ...reports.map((row) => ({
        ...row,
        table: 'reports',
        title: row.note_title || 'بلاغ عن رابط',
      })),
      ...suggestions
        .filter(isReport)
        .map((row) => ({ ...row, table: 'student_suggestions', title: row.category })),
    ].sort(
      (left, right) =>
        Number(left.resolved || false) - Number(right.resolved || false) ||
        Date.parse(right.created_at) - Date.parse(left.created_at),
    );
    host.replaceChildren();
    for (const report of records) {
      const row = document.createElement('article');
      row.className = 'admin-row';
      const main = document.createElement('div');
      main.className = 'admin-row-main';
      const title = document.createElement('strong');
      title.textContent = report.title;
      const message = document.createElement('p');
      message.textContent = report.message;
      const state = document.createElement('small');
      state.textContent = report.resolved ? 'تمت المعالجة' : 'مفتوح';
      main.append(title, message, state);
      if (report.screenshot_path) {
        const attachment = document.createElement('button');
        attachment.type = 'button';
        attachment.textContent = 'عرض الصورة المرفقة';
        attachment.className = 'small-action';
        attachment.addEventListener('click', () => openFeedbackPhoto(report.screenshot_path));
        main.append(attachment);
      }
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'small-action';
      button.textContent = report.resolved ? 'إعادة فتح' : 'تمت المعالجة';
      button.addEventListener('click', async () => {
        button.disabled = true;
        const { error } = await db
          .from(report.table)
          .update({ resolved: !report.resolved })
          .eq('id', report.id)
          .select('id')
          .single();
        if (error) {
          button.disabled = false;
          return say(errorText(error));
        }
        await loadAll();
        say('حُفظت حالة البلاغ.');
      });
      row.append(main);
      if (mayHandleFeedback('update')) row.append(button);
      host.append(row);
    }
    if (!records.length) host.textContent = 'لا توجد بلاغات حالياً.';
  }
  async function openFeedbackPhoto(path) {
    const result = await db.storage.from('riwaq-feedback-private').createSignedUrl(path, 90);
    if (result.error) return say('تعذّر فتح الصورة الخاصة. تحقق من صلاحيات التخزين.');
    window.open(result.data.signedUrl, '_blank', 'noopener,noreferrer');
  }
  let editFormEvents = new AbortController();
  function openDialog(title, html, type, id) {
    editFormEvents.abort();
    editFormEvents = new AbortController();
    editing = id || null;
    editType = type;
    $('#edit-title').textContent = title;
    const silentButton = $('#edit-publish-silent');
    if (silentButton) silentButton.hidden = type !== 'note';
    $('#edit-fields').innerHTML = html;
    $('#edit-message').textContent = '';
    if ((type === 'schedule' || type === 'announcement') && id) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'button button-secondary';
      button.textContent = 'عرض وتعديل مرفقات هذا العنصر';
      button.onclick = () => {
        const dialog = document.getElementById('riwaq-attachments-dialog'),
          select = document.getElementById('event-select');
        if (!dialog || !select) return say('قائمة المرفقات لم تُحمّل بعد');
        select.value = String(id);
        select.dispatchEvent(new Event('change'));
        if (!dialog.open) dialog.showModal();
      };
      $('#edit-fields').append(button);
    }
    $('#edit-dialog').showModal();
  }
  const sameId = (a, b) => String(a) === String(b);
  const existing = (type, id) =>
    type === 'subject'
      ? subjects.find((s) => sameId(s.id, id))
      : notes.find((n) => sameId(n.id, id));
  function openSubjectForm(id) {
    const subject = id ? existing('subject', id) : null;
    openDialog(subject ? 'تعديل المادة' : 'إضافة مادة', '', 'subject', id);
    const host = $('#edit-fields');
    host.replaceChildren($('#subject-form-template').content.cloneNode(true));
    const field = (name) => host.querySelector(`[name="${name}"]`);
    for (const key of ['name', 'description', 'doctor_name', 'room', 'cover_url', 'handout_note'])
      field(key).value = subject?.[key] || '';
    field('icon').value = subject?.icon || '▤';
    field('accent').value = /^#[0-9a-f]{6}$/i.test(subject?.accent || '')
      ? subject.accent
      : '#8b7cff';
    field('sort_order').value = subject?.sort_order ?? subjects.length + 1;
    field('semester').append(...courses.map((course) => new Option(academicLabel(course.name), course.id)));
    field('semester').value = subject?.semester ?? courses[0]?.id ?? '';
    field('group_code').innerHTML = groupOptions(
      'materials',
      subject?.group_code || '',
      subject ? 'update' : 'create',
    );
    configureVisibility(field('is_visible'), 'subjects', subject, () => ({
      ...currentScope(), group_code: field('group_code').value || null,
    }));
    field('cover_file').closest('label').hidden = !supervisorOwner;
  }
  function openNoteForm(id, preSubject) {
    const n = id ? existing('note', id) : null;
    const noteAction = n ? 'update' : 'create';
    const options = scopeSubjects()
      .filter((subject) => supervisorOwner || supervisorAllows('notes', noteAction, { ...subject, subject_id: subject.id }))
      .map(
        (s) =>
          `<option value="${esc(s.id)}" ${String(n?.subject_id || preSubject || '') === String(s.id) ? 'selected' : ''}>${esc(academicLabel(courses.find((c) => Number(c.id) === Number(s.semester))?.name) || 'الفصل الدراسي ' + s.semester)} — ${esc(s.name)}</option>`,
      )
      .join('');
    openDialog(
      n ? 'تعديل الملزمة' : 'إضافة ملزمة',
      `<label>اسم الملزمة<input name="title" required maxlength="180" value="${esc(n?.title || '')}"></label><label>المادة التابعة لها<select name="subject_id" required>${options}</select></label><label>رابط Google Drive<input name="drive_url" type="url" required placeholder="https://drive.google.com/file/d/..." value="${esc(n?.drive_url || '')}"></label><label>وصف أو رقم المحاضرة<textarea name="description" maxlength="400">${esc(n?.description || '')}</textarea></label><div class="field-grid"><label>ترتيب الظهور<input name="sort_order" type="number" min="0" value="${Number(n?.sort_order ?? notes.length + 1)}"></label><label>نوع الملف<select name="file_type"><option value="PDF" ${!n?.file_type || n.file_type === 'PDF' ? 'selected' : ''}>PDF</option><option value="Drive" ${n?.file_type === 'Drive' ? 'selected' : ''}>ملف Drive آخر</option></select></label></div><label>المجموعة المستهدفة<select name="group_code">${groupOptions('notes', n?.group_code || '', n ? 'update' : 'create')}</select></label><label>صورة غلاف الملزمة (رابط HTTPS، اختياري)<input name="cover_url" type="url" value="${esc(n?.cover_url || '')}" placeholder="https://..."></label><label>أو ارفع صورة غلاف الملزمة من جهازك (للمالك الأعلى)<input name="cover_file" type="file" accept="image/png,image/jpeg,image/webp"></label><label class="check-field"><input name="is_visible" type="checkbox" ${n?.is_visible !== false ? 'checked' : ''}> إظهار الملزمة للطلاب</label>`,
      'note',
      id,
    );
    const host = $('#edit-fields');
    configureVisibility(host.querySelector('[name="is_visible"]'), 'notes', n, () => ({
      ...currentScope(), group_code: host.querySelector('[name="group_code"]').value || null,
    }));
  }
  function openNoteBatchForm() {
    const options = scopeSubjects()
      .filter(subject => supervisorOwner || supervisorAllows('notes','create',{...subject,subject_id:subject.id}))
      .map(subject => `<option value="${esc(subject.id)}">${esc(academicLabel(courses.find(c=>Number(c.id)===Number(subject.semester))?.name)||'الفصل '+subject.semester)} — ${esc(subject.name)}</option>`).join('');
    if (!options) return say('لا توجد مادة تملك صلاحية إضافة ملازم إليها.');
    openDialog('إضافة عدة ملازم', `<p class="muted">اختر المادة، ثم أضف أسماء الملازم وروابطها وترتيب ظهور كل واحدة. يمكنك إضافة حتى 30 ملزمة في الدفعة.</p>
      <label>المادة التابعة لها<select name="batch_subject_id" required>${options}</select></label>
      <div class="note-batch-head"><strong>قائمة الملازم</strong><button type="button" class="button button-secondary" id="note-batch-add-row">＋ إضافة ملزمة</button></div>
      <div class="note-batch-rows" id="note-batch-rows">
        <div class="note-batch-row"><label>اسم الملزمة<input data-batch-title required maxlength="160"></label><label>رابط HTTPS<input data-batch-url required type="url" placeholder="https://..."></label><label>ترتيب الظهور<input data-batch-order type="number" min="0" value="1"></label></div>
        <div class="note-batch-row"><label>اسم الملزمة<input data-batch-title maxlength="160"></label><label>رابط HTTPS<input data-batch-url type="url" placeholder="https://..."></label><label>ترتيب الظهور<input data-batch-order type="number" min="0" value="2"></label></div>
      </div>
      <label class="check-field"><input type="checkbox" name="batch_publish"> نشر الملازم مباشرةً بعد الحفظ (إذا كانت لديك صلاحية النشر)</label>`, 'note-batch', null);
    const host = $('#note-batch-rows');
    $('#note-batch-add-row').addEventListener('click', () => {
      if (host.children.length >= 30) return say('الحد الأقصى 30 ملزمة في الدفعة.');
      const index = host.children.length + 1;
      const row = document.createElement('div'); row.className='note-batch-row';
      row.innerHTML = `<label>اسم الملزمة<input data-batch-title maxlength="160"></label><label>رابط HTTPS<input data-batch-url type="url" placeholder="https://..."></label><label>ترتيب الظهور<input data-batch-order type="number" min="0" value="${index}"></label>`;
      host.append(row);
    });
  }

  async function submitEdit(e) {
    e.preventDefault();
    if (!db) {
      $('#edit-message').textContent = 'قاعدة البيانات غير متصلة. تحقق من config.js.';
      return;
    }
    const saveButton = $('#edit-save');
    saveButton.disabled = true;
    saveButton.textContent = 'جارٍ الحفظ...';
    try {
      if (editType === 'note-batch') {
        const host = $('#note-batch-rows');
        const subjectId = $('#edit-fields [name="batch_subject_id"]').value;
        const subject = scopeSubjects().find(item => String(item.id) === String(subjectId));
        if (!subject || (!supervisorOwner && !supervisorAllows('notes','create',{...subject,subject_id:subject.id})))
          throw new Error('اختر مادة تملك صلاحية إضافة الملازم إليها.');
        const rows = [...host.querySelectorAll('.note-batch-row')].map((row,index) => {
          const title = row.querySelector('[data-batch-title]').value.trim();
          const urlText = row.querySelector('[data-batch-url]').value.trim();
          const orderText = row.querySelector('[data-batch-order]').value;
          if (!title && !urlText) return null;
          let url; try { url = new URL(urlText); } catch { throw new Error('تحقق من رابط الملزمة رقم '+(index+1)+'.'); }
          const order = orderText === '' ? index+1 : Number(orderText);
          if (!title || title.length > 160 || url.protocol !== 'https:' || url.username || url.password || !Number.isInteger(order) || order < 0)
            throw new Error('تحقق من الاسم والرابط HTTPS وترتيب الظهور في الملزمة رقم '+(index+1)+'.');
          return {subject_id:subject.id,title,url:url.href,file_type:/\.pdf([?#].*)?$/i.test(url.href)?'PDF':(/^(drive\.google\.com|docs\.google\.com)$/i.test(url.hostname)?'Drive':'Link'),sort_order:order};
        }).filter(Boolean);
        if (!rows.length) throw new Error('أدخل ملزمة واحدة على الأقل.');
        if (rows.length > 30) throw new Error('الحد الأقصى 30 ملزمة في الدفعة.');
        const publish = $('#edit-fields [name="batch_publish"]').checked;
        if (publish && !supervisorOwner && !supervisorAllows('notes','publish',{...subject,subject_id:subject.id}))
          throw new Error('تملك صلاحية الإضافة، لكن لا تملك صلاحية النشر. اترك خيار النشر غير محدد.');
        const {data,error} = await db.rpc('riwaq_batch_note_links_multi_v127',{p_items:rows,p_publish:publish});
        if (error) throw error;
        $('#edit-dialog').close();
        await loadAll();
        say(`تمت إضافة ${Number(data)||rows.length} ملزمة إلى ${subject.name}${publish?' ونشرها':' كمسودات مخفية'}.`);
        return;
      }
      const form = new FormData(e.currentTarget);
      const silent = e.submitter?.id === 'edit-publish-silent';
      const val = (k) => String(form.get(k) || '').trim();
      if (!supervisorOwner) {
        const typeTab = {
          course: 'courses',
          subject: 'subjects',
          note: 'notes',
          schedule: 'schedule',
          announcement: 'announcements',
        }[editType];
        let permissionRow = null;
        if (editType === 'note') {
          const original = editing ? notes.find((item) => String(item.id) === String(editing)) : null;
          const target = subjects.find((item) => String(item.id) === val('subject_id'));
          permissionRow = original || (target ? { ...target, subject_id: target.id } : null);
          if (original && target && String(original.subject_id) !== String(target.id) &&
              !supervisorAllows('notes', 'create', { ...target, subject_id: target.id })) {
            throw new Error('لا تملك صلاحية نقل الملزمة إلى المادة المحددة.');
          }
        }
        if (!typeTab || (editType !== 'schedule' &&
            !supervisorAllows(typeTab, editing ? 'update' : 'create', permissionRow)))
          throw new Error('لم يُسمح لهذا الحساب بحفظ هذا النوع من المحتوى ضمن نطاق صلاحياته.');
      }
      const payload = {};
      const context = window.RiwaqAdminScope?.get();
      if (editing && ['subject', 'note', 'schedule', 'announcement'].includes(editType)) {
        const original =
          editType === 'subject'
            ? subjects.find((x) => String(x.id) === String(editing))
            : editType === 'note'
              ? notes.find((x) => String(x.id) === String(editing))
              : findScheduleEvent(editing);
        if (!inScope(original))
          throw new Error('هذا العنصر لا يتبع المسار الدراسي الحالي. أعد فتحه من القسم الصحيح.');
      }
      if (!context && ['subject', 'note', 'schedule', 'announcement'].includes(editType))
        throw new Error('حدد القسم والمرحلة والدوام من شريط نطاق التحرير قبل الحفظ.');
      if (editType === 'course') {
        payload.name = val('name');
        payload.subtitle = val('subtitle');
        payload.sort_order = Number(val('sort_order') || 0);
        payload.is_visible = form.has('is_visible');
        payload.updated_at = new Date().toISOString();
      } else if (editType === 'subject') {
        payload.name = val('name');
        payload.description = val('description');
        payload.doctor_name = val('doctor_name') || null;
        payload.handout_note = val('handout_note') || null;
        payload.room = val('room') || null;
        payload.semester = Number(val('semester'));
        payload.sort_order = Number(val('sort_order') || 0);
        payload.icon = val('icon') || '▤';
        payload.accent = val('accent') || '#8b7cff';
        const original = editing
          ? subjects.find((item) => String(item.id) === String(editing))
          : null;
        payload.is_visible = $('#edit-fields [name="is_visible"]').disabled
          ? Boolean(original?.is_visible) : form.has('is_visible');
        payload.cover_url = val('cover_url') || null;
        if (payload.cover_url && !/^https:\/\//i.test(payload.cover_url))
          throw Error('غلاف المادة يجب أن يكون رابط HTTPS.');
        Object.assign(payload, context);
        payload.group_code = val('group_code') || null;
      } else if (editType === 'schedule' || editType === 'announcement') {
        payload.title = val('title');
        payload.event_type = editType === 'announcement' ? 'other' : val('event_type');
        payload.subject_id = editType === 'announcement' ? null : val('subject_id') || null;
        payload.event_at = val('event_at')
          ? new Date(val('event_at') + '+03:00').toISOString()
          : '';
        payload.location = editType === 'announcement' ? 'announcement:' : val('location');
        payload.description = val('description');
        payload.group_code = val('group_code') || null;
        const originalEvent = editing ? findScheduleEvent(editing) : null;
        payload.is_visible = $('#edit-fields [name="is_visible"]').disabled
          ? Boolean(originalEvent?.is_visible) : form.has('is_visible');
        Object.assign(payload, context);
        payload.academic_group_id = payload.group_code
          ? window.RiwaqAdminScope?.groupId(payload.group_code) || null
          : null;
        if (editType === 'announcement') {
          const previous = editing ? findScheduleEvent(editing) : null;
          const old = String(previous?.location || '');
          payload.location = form.has('remove_image')
            ? 'announcement:'
            : old.startsWith('announcement:')
              ? old
              : 'announcement:';
          const file = form.get('announcement_image');
          if (file instanceof File && file.size) {
            if (
              !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) ||
              file.size > 5 * 1024 * 1024
            ) {
              $('#edit-message').textContent = 'يُسمح فقط بصور PNG أو JPEG أو WebP بحد أقصى 5MB.';
              return;
            }
            const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[
              file.type
            ];
            const key = crypto.randomUUID() + '.' + ext;
            const { error: uploadError } = await window.RiwaqStorageUpload.upload(
              db, 'riwaq-announcements', key, file, $('#edit-form'),
            );
            if (uploadError) {
              $('#edit-message').textContent =
                'تعذّر رفع الصورة. راجع إعداد حاوية riwaq-announcements: ' + errorText(uploadError);
              return;
            }
            payload.location =
              'announcement:' +
              db.storage.from('riwaq-announcements').getPublicUrl(key).data.publicUrl;
          }
        }
      } else {
        payload.title = val('title');
        payload.subject_id = val('subject_id');
        payload.drive_url = val('drive_url');
        payload.description = val('description');
        payload.sort_order = Number(val('sort_order') || 0);
        payload.file_type = val('file_type');
        payload.is_visible = $('#edit-fields [name="is_visible"]').disabled
          ? Boolean(editing && existing('note', editing)?.is_visible) : form.has('is_visible');
        if (silent) payload.is_visible = true; // النشر دون إشعار يعني نشراً ظاهراً للطلاب
        const subject = scopeSubjects().find((x) => x.id === payload.subject_id);
        if (
          !subject ||
          subject.academic_department_id !== context.academic_department_id ||
          subject.academic_stage_id !== context.academic_stage_id ||
          subject.study_shift !== context.study_shift
        )
          throw new Error('اختر مادة تتبع القسم والمرحلة والدوام الحاليين قبل حفظ الملزمة.');
        payload.cover_url = val('cover_url') || null;
        if (payload.cover_url && !/^https:\/\//i.test(payload.cover_url))
          throw Error('غلاف الملزمة يجب أن يكون رابط HTTPS.');
        Object.assign(payload, context);
        payload.group_code = val('group_code') || null;
        if (!safeDrive(payload.drive_url)) {
          $('#edit-message').textContent =
            'أدخل رابطاً صحيحاً يبدأ بـ https://drive.google.com أو https://docs.google.com';
          return;
        }
      }
      const multiExamMode = editType === 'schedule' && form.has('multi_group_times');
      if (['schedule', 'announcement'].includes(editType) &&
          (!payload.title || (!multiExamMode && !val('event_at')))) {
        $('#edit-message').textContent = 'أدخل عنوان الموعد والتاريخ والوقت.';
        return;
      }
      if (!payload.name && !['note', 'schedule', 'announcement'].includes(editType)) {
        $('#edit-message').textContent = 'اكتب اسمًا قبل الحفظ.';
        return;
      }
      if (editType === 'announcement' && !payload.description) {
        $('#edit-message').textContent = 'اكتب نص الإعلان.';
        return;
      }
      if (!payload.title && editType === 'note') {
        $('#edit-message').textContent = 'اكتب اسم الملزمة قبل الحفظ.';
        return;
      }
      if (['subject', 'note'].includes(editType)) {
        const file = form.get('cover_file');
        if (file instanceof File && file.size) {
          const types = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
          if (!types[file.type] || file.size > 10 * 1024 * 1024)
            throw Error('غلاف المادة يجب أن يكون صورة PNG أو JPEG أو WebP بحد 10MB.');
          const filename = crypto.randomUUID() + '.' + types[file.type];
          const uploaded = await window.RiwaqStorageUpload.upload(
            db, 'riwaq-public-media', filename, file, $('#edit-form'),
          );
          if (uploaded.error)
            throw Error(
              'تعذر رفع الصورة. تحتاج صلاحية المالك وحاوية riwaq-public-media: ' +
                errorText(uploaded.error),
            );
          payload.cover_url = db.storage
            .from('riwaq-public-media')
            .getPublicUrl(filename).data.publicUrl;
        }
      }
      if (!supervisorOwner && !multiExamMode) {
        const key = {
          subject: 'subjects',
          note: 'notes',
          course: 'courses',
          schedule: 'schedule',
          announcement: 'announcements',
        }[editType];
        const old = editing
          ? (editType === 'subject' ? subjects : editType === 'note' ? notes : scheduleEvents).find(
              (x) => String(x.id) === String(editing),
            )
          : null;
        if (
          (editing && (!old || !supervisorAllows(key, 'update', old))) ||
          !supervisorAllows(key, editing ? 'update' : 'create', payload)
        )
          throw new Error('العملية خارج صلاحية المشرف أو نطاق مجموعته.');
      }
      if (multiExamMode) {
        if (editing || payload.event_type !== 'exam')
          throw new Error('توزيع الأوقات المستقلة متاح عند إضافة امتحان جديد فقط.');
        const multiCards = [...$('#edit-fields').querySelectorAll('.exam-multi-group-row')];
        const inserts = [];
        for (const card of multiCards) {
          const groupCode = card.dataset.groupCode;
          const localTime = card.querySelector('.exam-multi-time').value;
          const location = card.querySelector('.exam-multi-room').value.trim();
          if (!localTime) throw new Error('حدد تاريخ ووقت المجموعة ' + groupCode + '.');
          const row = {
            ...payload,
            group_code: groupCode,
            academic_group_id: window.RiwaqAdminScope?.groupId(groupCode) || null,
            event_at: new Date(localTime + '+03:00').toISOString(),
            location,
          };
          if (!supervisorOwner && !supervisorAllows('schedule', 'create', row))
            throw new Error('لا تملك صلاحية إضافة امتحان للمجموعة ' + groupCode + '.');
          if (row.is_visible && !supervisorOwner && !supervisorAllows('schedule', 'publish', row))
            row.is_visible = false;
          inserts.push(row);
        }
        if (!inserts.length) throw new Error('لم تُنشأ صفوف المجموعات.');
        const { error: multiError } = await db.from('schedule_events').insert(inserts).select('id');
        if (multiError) throw multiError;
        await loadAll();
        $('#edit-dialog').close();
        say('تم حفظ امتحانات المجموعات الأربع، ولكل مجموعة وقتها وقاعتها.');
        return;
      }
      const table = ['schedule', 'announcement'].includes(editType)
        ? 'schedule_events'
        : editType === 'subject'
          ? 'subjects'
          : editType === 'course'
            ? 'courses'
            : 'notes';
      const query = editing
        ? db.from(table).update(payload).eq('id', editing).select('id').single()
        : db.from(table).insert(payload).select('id').single();
      const { data: savedRow, error } = await query;
      if (error) {
        $('#edit-message').textContent = errorText(error);
        return;
      }
      if (silent && table === 'notes' && savedRow?.id != null) {
        // يخفي أي إشعار تلقائي لهذه الملزمة الآن وبعد ثوانٍ (إن وُجد في قاعدتك)
        const quiet = () => db.rpc('riwaq_suppress_note_notice_v125', { p_note_id: String(savedRow.id) }).then(() => {}, () => {});
        await quiet();
        setTimeout(quiet, 4000);
      }
      let attachmentWarning = '';
      if (['schedule', 'announcement'].includes(editType)) {
        const file = form.get('attach_file'),
          rawUrl = val('attach_url'),
          label = val('attach_label') || 'عرض التفاصيل';
        if (file instanceof File && file.size && rawUrl)
          attachmentWarning =
            'أدخل رابطًا أو ملفًا فقط في المرة القادمة؛ الموعد محفوظ لكن المرفق لم يُضف.';
        else if (rawUrl || (file instanceof File && file.size)) {
          let storagePath = null;
          try {
            let address = rawUrl,
              kind = 'link';
            if (rawUrl && !/^https:\/\//i.test(rawUrl)) throw Error('الرابط يجب أن يبدأ بـ HTTPS.');
            if (file instanceof File && file.size) {
              const types = {
                'image/png': 'png',
                'image/jpeg': 'jpg',
                'image/webp': 'webp',
                'application/pdf': 'pdf',
              };
              if (!types[file.type] || file.size > 10 * 1024 * 1024)
                throw Error('المرفق يقبل صورًا أو PDF حتى 10MB.');
              storagePath = crypto.randomUUID() + '.' + types[file.type];
              const up = await window.RiwaqStorageUpload.upload(
                db, 'riwaq-event-attachments', storagePath, file, $('#edit-form'),
              );
              if (up.error) throw up.error;
              address = db.storage.from('riwaq-event-attachments').getPublicUrl(storagePath)
                .data.publicUrl;
              kind = file.type === 'application/pdf' ? 'pdf' : 'image';
            }
            const added = await db
              .from('event_attachments')
              .insert({
                event_id: savedRow.id,
                label,
                url: address,
                storage_path: storagePath,
                file_type: kind,
              });
            if (added.error) throw added.error;
          } catch (err) {
            attachmentWarning = 'تم حفظ العنصر، لكن تعذر حفظ المرفق: ' + errorText(err);
            if (storagePath) await db.storage.from('riwaq-event-attachments').remove([storagePath]);
          }
        }
      }
      $('#edit-dialog').close();
      await loadAll();
      say(attachmentWarning || (silent ? 'تم نشر الملزمة دون إرسال إشعار.' : 'تم حفظ التغييرات بنجاح.'));
    } catch (err) {
      window.RiwaqDebug?.error('Admin save failed:', err);
      $('#edit-message').textContent = errorText(err);
    } finally {
      saveButton.disabled = false;
      saveButton.textContent = 'حفظ التغييرات';
    }
  }
  async function deleteSubject(id) {
    const s = subjects.find((x) => sameId(x.id, id));
    if (
      !s ||
      !confirm(
        `هل تريد حذف المادة «${s.name}»؟ تأكد من نقل أو حذف الملازم والمصادر المرتبطة بها أولاً.`,
      )
    )
      return;
    if (notes.some((n) => sameId(n.subject_id, id)))
      return say('احذف ملازم هذه المادة أو انقلها إلى مادة أخرى أولاً.');
    const { error } = await db.from('subjects').delete().eq('id', id);
    if (error?.code === '23503' && error.message.includes('riwaq_posts_subject_id_fkey'))
      return say('انقل المصادر والأسئلة المرتبطة بهذه المادة أو احذفها من تبويب المصادر أولاً.');
    if (error) return say(errorText(error));
    await loadAll();
    say('تم حذف المادة.');
  }
  async function deleteNote(id) {
    const n = notes.find((x) => sameId(x.id, id));
    if (!n || !confirm(`حذف الملزمة «${n.title}»؟`)) return;
    const { error } = await db.from('notes').delete().eq('id', id);
    if (error) return say(errorText(error));
    await loadAll();
    say('تم حذف الملزمة.');
  }
  async function toggleNote(id) {
    const n = notes.find((x) => sameId(x.id, id));
    if (!n || !supervisorAllows('notes', visibilityAction(n.is_visible), n)) return;
    const { error } = await db.from('notes').update({ is_visible: !n.is_visible }).eq('id', id);
    if (error) return say(errorText(error));
    await loadAll();
    say(n.is_visible ? 'تم إخفاء الملزمة.' : 'تم إظهار الملزمة.');
  }
  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!configured) return setMessage('أكمل إعداد Supabase في config.js وREADME.md أولاً.');
    const submit = $('#login-submit');
    if (submit.disabled) return;
    setMessage('');
    submit.disabled = true;
    submit.textContent = 'جارٍ التحقق...';
    try {
      const { error } = await db.auth.signInWithPassword({
        email: $('#login-email').value.trim(),
        password: $('#login-password').value,
      });
      if (error) {
        setMessage(error.status === 429
          ? 'محاولات كثيرة. انتظر قليلًا ثم جرّب مرة أخرى.'
          : 'تعذّر تسجيل الدخول. تحقّق من البريد وكلمة المرور.');
        return;
      }
      await showDashboard();
    } catch {
      setMessage('تعذّر الاتصال بخدمة الدخول.');
    } finally {
      $('#login-password').value = '';
      submit.disabled = false;
      submit.textContent = 'تسجيل الدخول';
    }
  });
  $('#logout-button').addEventListener('click', async () => {
    await db.auth.signOut();
    dashboardLoaded = false;
    supervisorOwner = false;
    supervisorGrants = [];
    adminUser = null;
    delegationObserver?.disconnect();
    document.dispatchEvent(new Event('riwaq:permission-session-ended'));
    window.RiwaqStudentAccounts.clear();
    $('#dashboard').hidden = true;
    $('#login-panel').hidden = false;
    setMessage('تم تسجيل الخروج.');
  });
  $('#add-course').onclick = () => openCourseForm(null);
  $('#add-subject').onclick = () =>
    courses.length ? openSubjectForm(null) : say('أضف فصلًا أولاً.');
  $('#add-note').onclick = () =>
    subjects.length ? openNoteForm(null) : say('أضف مادة أولاً قبل إضافة ملزمة.');
  $('#add-note-batch')?.addEventListener('click', () => openNoteBatchForm());
  $('#edit-close').onclick = () => $('#edit-dialog').close();
  $('#edit-cancel').onclick = () => $('#edit-dialog').close();
  $('#edit-form').addEventListener('submit', submitEdit);
  $('#v27-add-announcement')?.addEventListener('click', () => openAnnouncementForm(null));
  $('#add-schedule-event')?.addEventListener('click', () => openScheduleForm(null));
  $('#delete-selected-events')?.addEventListener('click', deleteSelectedEvents);
  let previousWeeklyGroup = '';
  $('#weekly-group')?.addEventListener('change', (e) => {
    const next = e.target.value;
    if (
      weeklyEditorDirty &&
      !confirm(
        'لديك تغييرات غير محفوظة في جدول المجموعة ' + previousWeeklyGroup + '. هل تريد تجاهلها؟',
      )
    ) {
      e.target.value = previousWeeklyGroup;
      return;
    }
    previousWeeklyGroup = next;
    clearWeeklyRoomConflicts();
    renderWeeklyEditor();
    reportWeeklyScope();
  });
  $('#weekly-editor-rows')?.addEventListener('input', () => {
    clearWeeklyRoomConflicts();
    weeklyEditorDirty = true;
  });
  $('#weekly-editor-rows')?.addEventListener('change', () => {
    weeklyEditorDirty = true;
  });
  $('#weekly-editor-rows')?.addEventListener('click', (e) => {
    if (e.target.closest('button')) weeklyEditorDirty = true;
  });
  $('#save-weekly-table')?.addEventListener('click', saveWeeklyTable);
  $('#weekly-visibility')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    const groupId = weeklyGroupId();
    const visible = button.dataset.visible === 'true';
    if (!groupId || !supervisorAllows('schedule', visible ? 'publish' : 'hide')) return;
    button.disabled = true;
    clearWeeklyRoomConflicts();
    try {
      if (visible) {
        weeklyStatus('جارٍ فحص تعارض القاعات…');
        if (!await checkWeeklyRooms(groupId)) {
          weeklyStatus('بقي الجدول مخفيًا. راجع تعارض القاعات.');
          return;
        }
      }
      if (weeklyGroupId() !== groupId ||
          !confirm(visible ? 'إظهار الجدول للطلاب في هذه المجموعة؟' : 'إخفاء الجدول عن الطلاب في هذه المجموعة؟')) {
        weeklyStatus('أُلغي التغيير.');
        return;
      }
      const { error } = await db.rpc('riwaq_set_weekly_visibility_v71', {
        p_group: groupId, p_visible: visible,
      });
      if (error) throw error;
      await loadAll();
      if (weeklyGroupId() === groupId) weeklyStatus(visible ? 'ظهر الجدول للطلاب.' : 'أُخفي جدول المجموعة.');
    } catch (error) {
      weeklyStatus(errorText(error));
    } finally {
      button.disabled = false;
    }
  });
  $('#rv58-save-draft').addEventListener('click', saveWeeklyDraft);
  $('#rv58-load-draft').addEventListener('click', openWeeklyDraft);
  $('#rv58-weekly-history').addEventListener('toggle', (event) => {
    if (event.target.open) loadWeeklyHistory();
  });
  $('#refresh-change-log')?.addEventListener('click', loadAdminAudit);
  $('#change-log-operation')?.addEventListener('change', loadAdminAudit);
  $('#change-log-search')?.addEventListener('input', () => { clearTimeout(auditSearchTimer); auditSearchTimer = setTimeout(loadAdminAudit, 180); });
  $('#add-weekly-slot-all')?.addEventListener('click', () => {
    for (let d = 0; d < 7; d++) addWeeklySlot(d);
  });
  $('#filter-semester')?.addEventListener('change', renderSubjects);
  $('#subject-sort')?.addEventListener('change', renderSubjects);
  $('#subject-filter')?.addEventListener('input', renderSubjects);
  $('#note-filter')?.addEventListener('input', () => { showAllNotes = false; renderNotes(); });
  $('#note-semester-filter')?.addEventListener('change', () => { showAllNotes = false; renderNotes(); });
  $('#note-subject-filter')?.addEventListener('change', () => { showAllNotes = false; renderNotes(); });
  $('#note-sort')?.addEventListener('change', () => { showAllNotes = false; renderNotes(); });
  $('#notes-show-all')?.addEventListener('click', () => { showAllNotes = !showAllNotes; renderNotes(); });
  function renderSuggestions() {
    const host = $('#admin-suggestions');
    if (!host) return;
    const messages = suggestions.filter((entry) => !isReport(entry));
    const suggestionsHtml = messages.map((x) => `
      <article class="admin-row">
        <span class="file-icon">✎</span>
        <div class="admin-row-main">
          <strong>${esc(x.category || 'اقتراح')}</strong>
          <small>${esc(x.message || '')}</small>
          <small>${x.created_at ? new Date(x.created_at).toLocaleString('ar-IQ',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Baghdad'}) : ''}</small>
          ${x.screenshot_path ? `<button type="button" class="small-action" data-open-feedback-photo="${esc(x.screenshot_path)}">عرض الصورة المرفقة</button>` : ''}
        </div>
      </article>`).join('');
    const contactHtml = supervisorOwner ? contactMessages.map((x) => `
      <article class="admin-row">
        <span class="file-icon">✉</span>
        <div class="admin-row-main">
          <strong>${esc(x.subject || 'رسالة تواصل')}</strong>
          <small>${esc(x.name || '')} · <a href="mailto:${esc(x.email || '')}">${esc(x.email || '')}</a></small>
          <small>${esc(x.category || 'استفسار')} · ${x.created_at ? new Date(x.created_at).toLocaleString('ar-IQ',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Baghdad'}) : ''} · ${x.is_read ? 'مقروءة' : 'جديدة'}</small>
          <p>${esc(x.message || '')}</p>
          ${!x.is_read ? `<button type="button" class="small-action" data-contact-read="${esc(x.id)}">وضع علامة مقروءة</button>` : ''}
        </div>
      </article>`).join('') : '';
    host.innerHTML = `
      <h3 class="admin-subsection-title">اقتراحات الطلاب</h3>
      ${suggestionsHtml || '<div class="admin-empty">لا توجد اقتراحات جديدة.</div>'}
      ${supervisorOwner ? `<h3 class="admin-subsection-title">رسائل التواصل من مركز المساعدة</h3>${contactHtml || '<div class="admin-empty">لا توجد رسائل تواصل محفوظة.</div>'}` : ''}`;
    host.querySelectorAll('[data-open-feedback-photo]').forEach((button) =>
      button.addEventListener('click', () => openFeedbackPhoto(button.dataset.openFeedbackPhoto)));
    host.querySelectorAll('[data-contact-read]').forEach((button) =>
      button.addEventListener('click', async () => {
        button.disabled = true;
        const { error } = await db.from('riwaq_contact_messages').update({ is_read: true })
          .eq('id', button.dataset.contactRead).select('id').single();
        if (error) { button.disabled = false; say(errorText(error)); return; }
        contactMessages = contactMessages.map((item) => String(item.id) === String(button.dataset.contactRead) ? { ...item, is_read: true } : item);
        renderSuggestions();
      }));
  }
  document.addEventListener('riwaq:scope-changed', () => {
    if (!dashboardLoaded || !db || $('#dashboard')?.hidden) return;
    renderSubjects();
    renderNotes();
    renderSchedule();
    renderAnnouncements();
    renderWeeklyEditor();
    if (!supervisorOwner) applySupervisorSections();
    refineDelegatedButtons(document);
  });
  const panelId = (key) => {
    if (window.RiwaqCampus?.areas[key]) return 'campus';
    if (scheduleSections[key]) return 'schedule';
    return key === 'announcements' ? 'notifications' : key;
  };
  function showPanel(key) {
    if (key === 'schedule') key = Object.keys(scheduleSections).find(supervisorHasTab);
    if (key==='campus') key=Object.keys(window.RiwaqCampus.areas).find(supervisorHasTab);
    if (!dashboardLoaded || !key || !supervisorHasTab(key)) return;
    const panel = panelId(key);
    if (!document.getElementById('panel-' + panel)) return;
    window.RiwaqAdminScope?.showIn(panel);
    if (panel === 'schedule') selectScheduleSection(key);
    document.querySelectorAll('.admin-sidebar [data-admin-tab]').forEach((button) => {
      const active = button.dataset.adminTab === key;
      button.classList.toggle('active', active);
      if (active) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
    document.querySelectorAll('.admin-workspace > .admin-panel').forEach((item) => {
      item.hidden = item.id !== 'panel-' + panel;
    });
    history.replaceState(null, '', '#' + key);
    if (key === 'legacy-announcements') loadLegacyAnnouncements().catch(legacyError);
    if (key === 'change-log') loadAdminAudit();
    document.dispatchEvent(
      new CustomEvent('riwaq:admin-panel', {
        detail: {
          panel,
          route: key,
          area: panel === 'campus' ? key : null,
          db,
          owner: supervisorOwner,
          user: adminUser,
          grants: supervisorGrants,
        },
      }),
    );
  }
  document.addEventListener('riwaq:bulk-notes-saved',()=>loadAll());
  window.addEventListener('hashchange', () => showPanel(location.hash.slice(1)));
  document.addEventListener('riwaq:structure-changed', async () => {
    if (weeklyEditorDirty) return;
    await window.RiwaqAdminScope?.reload({
      db,
      owner: supervisorOwner,
      user: adminUser,
      grants: supervisorGrants,
    });
  });
  document.addEventListener('riwaq:rooms-changed', async () => {
    const result = await db
      .from('riwaq_rooms')
      .select('id,name,university_id,department_id,active')
      .eq('active', true);
    if (!result.error) {
      rooms = result.data || [];
      if (!weeklyEditorDirty) renderWeeklyEditor(weeklyDraft);
      if (supervisorOwner) void setupWeeklyScopeVisibility();
    }
  });
  // Delegated navigation survives tab markup updates and prevents stale per-button handlers.
  document.addEventListener('click', (event) => {
    const button = event.target.closest?.('[data-admin-tab]');
    if (!button || button.disabled || button.hidden) return;
    event.preventDefault();
    showPanel(button.dataset.adminTab);
  }, true);
  document.querySelectorAll('[data-jump]').forEach(
    (b) =>
      (b.onclick = () => {
        const key = b.dataset.jump;
        showPanel(key);
        if (key === 'subjects') openSubjectForm(null);
        if (key === 'notes')
          subjects.length ? openNoteForm(null) : say('أضف مادة أولاً قبل إضافة ملزمة.');
      }),
  );
  function fillSettings() {
    const activeSemester = $('#riwaq-active-semester');
    if (activeSemester) activeSemester.value = String(siteSettings.active_semester || 1);
    const f = $('#site-settings-form');
    if (!f) return;
    for (const key of [
      'site_title',
      'site_tagline',
      'hero_title',
      'hero_description',
      'telegram_url',
      'contact_email',
      'contact_message',
    ]) {
      if (f.elements[key] && siteSettings[key] !== undefined)
        f.elements[key].value = siteSettings[key];
    }
  }
  async function setupWeeklyScopeVisibility() {
    const root = $('#weekly-scope-visibility');
    if (!root) return;
    root.hidden = !supervisorOwner;
    if (!supervisorOwner) return;
    const department = $('#weekly-visibility-department');
    const stage = $('#weekly-visibility-stage');
    const room = $('#weekly-visibility-room');
    const status = $('#weekly-scope-visibility-status');
    const [departmentResult, stageResult, roomResult] = await Promise.all([
      db.from('academic_departments').select('id,name,active').eq('active', true).order('name'),
      db.from('academic_stages').select('id,name,department_id,active').eq('active', true).order('sort_order'),
      db.from('riwaq_rooms').select('id,name,department_id,active').eq('active', true).order('name'),
    ]);
    const failure = [departmentResult, stageResult, roomResult].find((result) => result.error);
    if (failure) {
      status.textContent = 'تعذّر تحميل خيارات القسم والمرحلة والقاعة.';
      return;
    }
    const departments = departmentResult.data || [];
    const stages = stageResult.data || [];
    const availableRooms = roomResult.data || [];
    const fill = (select, rows, placeholder, value, label, selected = '') => {
      select.replaceChildren(new Option(placeholder, ''), ...rows.map((row) => new Option(label(row), value(row))));
      if (selected && rows.some((row) => value(row) === selected)) select.value = selected;
    };
    function refreshStages() {
      const rows = stages.filter((row) => !department.value || row.department_id === department.value);
      fill(stage, rows, 'كل المراحل', (row) => row.id, (row) => row.name);
      refreshRooms();
    }
    function refreshRooms() {
      const rows = availableRooms.filter((row) => !department.value || !row.department_id || row.department_id === department.value);
      fill(room, rows, 'كل القاعات', (row) => row.id, (row) => row.name);
    }
    fill(department, departments, 'كل الأقسام', (row) => row.id, (row) => row.name);
    refreshStages();
    if (department.dataset.bound !== 'true') {
      department.dataset.bound = 'true';
      department.addEventListener('change', refreshStages);
    }
    for (const button of root.querySelectorAll('[data-weekly-scope-visible]')) {
      if (button.dataset.bound === 'true') continue;
      button.dataset.bound = 'true';
      button.addEventListener('click', async () => {
        const visible = button.dataset.weeklyScopeVisible === 'true';
        const depId = department.value;
        const stageId = stage.value;
        const roomId = room.value;
        if (!depId && !stageId && !roomId) {
          status.textContent = 'اختر قسماً أو مرحلة أو قاعة واحدة على الأقل.';
          return;
        }
        if (depId && stageId && !stages.some((row) => row.id === stageId && row.department_id === depId)) {
          status.textContent = 'المرحلة المختارة لا تتبع القسم المحدد.';
          return;
        }
        const scopeLabel = [
          department.selectedOptions[0]?.textContent && depId ? department.selectedOptions[0].textContent : '',
          stage.selectedOptions[0]?.textContent && stageId ? stage.selectedOptions[0].textContent : '',
          room.selectedOptions[0]?.textContent && roomId ? room.selectedOptions[0].textContent : '',
        ].filter(Boolean).join(' · ');
        if (!confirm(`${visible ? 'إظهار' : 'إخفاء'} فترات الجدول الأسبوعي ضمن النطاق: ${scopeLabel}؟`)) return;
        button.disabled = true;
        status.textContent = visible ? 'جارٍ إظهار الفترات المطابقة…' : 'جارٍ إخفاء الفترات المطابقة…';
        try {
          let query = db.from('weekly_schedule_slots').update({ is_visible: visible }).select('id');
          if (depId) query = query.eq('academic_department_id', depId);
          if (stageId) query = query.eq('academic_stage_id', stageId);
          if (roomId) query = query.eq('room_id', roomId);
          const result = await query;
          if (result.error) throw result.error;
          const count = result.data?.length || 0;
          await loadAll();
          status.textContent = count
            ? `${visible ? 'تم إظهار' : 'تم إخفاء'} ${count} فترة من الجدول الأسبوعي ضمن النطاق المحدد.`
            : 'لم تُعثر على فترات مطابقة لهذا النطاق.';
        } catch (error) {
          status.textContent = 'تعذّر تغيير ظهور الجدول: ' + errorText(error);
        } finally {
          button.disabled = false;
        }
      });
    }
  }

  function paintWeeklyHomeVisibility() {
    const button = $('#weekly-home-visibility');
    if (!button) return;
    button.hidden = !supervisorOwner;
    const hidden = siteSettings.hide_weekly_schedule_home === true;
    button.textContent = hidden ? 'إظهار الجدول الأسبوعي في الواجهة الرئيسية' : 'إخفاء الجدول الأسبوعي من الواجهة الرئيسية';
    button.setAttribute('aria-pressed', String(hidden));
  }
  $('#weekly-home-visibility')?.addEventListener('click', async (event) => {
    const button = event.currentTarget;
    const next = siteSettings.hide_weekly_schedule_home !== true;
    button.disabled = true;
    try {
      const updated = { ...siteSettings, hide_weekly_schedule_home: next };
      const { error } = await db.from('site_settings').upsert({ id: 1, settings: updated, updated_at: new Date().toISOString() });
      if (error) throw error;
      siteSettings = updated;
      paintWeeklyHomeVisibility();
      say(next ? 'تم إخفاء الجدول الأسبوعي من الواجهة الرئيسية. سيبقى جدول الامتحانات ظاهراً.' : 'تم إظهار الجدول الأسبوعي في الواجهة الرئيسية.');
      const message = $('#weekly-save-message'); if (message) message.textContent = next ? 'الجدول الأسبوعي مخفي من الرئيسية فقط؛ بيانات الامتحانات لم تتغير.' : 'الجدول الأسبوعي ظاهر في الرئيسية.';
    } catch (error) { say('تعذر حفظ إعداد الظهور: ' + errorText(error)); }
    finally { button.disabled = false; }
  });

  $('#save-active-semester')?.addEventListener('click', async () => {
    const select = $('#riwaq-active-semester');
    const message = $('#active-semester-message');
    const button = $('#save-active-semester');
    if (!select || !['1','2'].includes(select.value)) return;
    button.disabled = true;
    message.textContent = 'جارٍ حفظ الفصل النشط…';
    try {
      const next = { ...siteSettings, active_semester: Number(select.value) };
      const { error } = await db.from('site_settings').upsert({
        id: 1, settings: next, updated_at: new Date().toISOString(),
      });
      if (error) throw error;
      siteSettings = next;
      message.textContent = `تم تعيين الفصل الدراسي ${select.value} كفصل افتراضي للواجهة الرئيسية.`;
      say('تم تحديث الفصل الدراسي النشط.');
    } catch (error) {
      message.textContent = errorText(error);
    } finally { button.disabled = false; }
  });
  $('#site-settings-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.currentTarget;
    const data = Object.fromEntries(new FormData(f).entries());
    const msg = $('#settings-message');
    if (data.telegram_url && !/^https:\/\/(t\.me|telegram\.me)\//i.test(data.telegram_url)) {
      msg.textContent = 'رابط تيليجرام يجب أن يبدأ بـ https://t.me/';
      return;
    }
    if (data.contact_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.contact_email)) {
      msg.textContent = 'تحقق من صيغة البريد الإلكتروني.';
      return;
    }
    const btn = $('#save-settings');
    btn.disabled = true;
    btn.textContent = 'جارٍ الحفظ...';
    const { error } = await db
      .from('site_settings')
      .upsert({
        id: 1,
        settings: { ...siteSettings, ...data },
        updated_at: new Date().toISOString(),
      });
    btn.disabled = false;
    btn.textContent = 'حفظ الإعدادات';
    if (error) {
      msg.textContent = errorText(error);
      return;
    }
    siteSettings = { ...siteSettings, ...data };
    msg.textContent = 'تم حفظ الإعدادات بنجاح.';
    say('تم تحديث إعدادات الموقع.');
  });
  if (document.readyState === 'loading' || document.readyState === 'interactive')
    document.addEventListener('DOMContentLoaded', checkSession, { once: true });
  else checkSession();
})();
