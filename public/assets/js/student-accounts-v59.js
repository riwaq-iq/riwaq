(() => {
  'use strict';
  const by = (id) => document.getElementById(id);
  const search = by('user-filter'),
    stage = by('user-stage-filter'),
    group = by('user-group-filter');
  const typeFilter = by('user-type-filter'),
    sortBy = by('user-sort'),
    sortDir = by('user-sort-dir');
  const PLACEHOLDER = ['زائر رِواق', 'مستخدم رِواق', 'حساب دون اسم'];
  const pageNames = { 'study-setup.html':'إعداد المسار الدراسي', 'index.html':'الرئيسية', 'student-tools.html':'المهام الشخصية', 'my-study.html':'مركز الدراسة', 'reader.html':'قارئ الملازم', 'profile.html':'الملف الشخصي', 'account.html':'الحساب', 'study-campus.html':'المكتبة الدراسية', 'riwaq-control-8f2c.html':'لوحة الإدارة', 'notifications-admin.html':'الإشعارات', 'settings.html':'الإعدادات', 'attendance.html':'الحضور والغياب', 'help.html':'المساعدة' };
  const hasName = (u) => {
    const n = String(u.display_name || '').trim();
    return n.length >= 2 && !PLACEHOLDER.includes(n);
  };
  // بيانات ناقصة: لا ينطبق على الإداريين/التدريسيين/حسابات المالك
  function isIncomplete(u) {
    if (u.guest || u.is_anonymous) return !hasName(u) || !(u.academic_stage_id || u.stage);
    if (u.owner_created) return false;
    if (u.role && u.role !== 'student') return false;
    if (String(u.job_title || '').trim()) return false;
    return !hasName(u) || !u.academic_department_id || !u.academic_stage_id || !u.academic_group_id;
  }
  const host = by('admin-users'),
    pager = by('user-pagination');
  const perPage = 20;
  by('users-create-account')?.addEventListener('click', () => {
    document.querySelector('[data-admin-tab="delegations"]')?.click();
    const details = document.querySelector('#owner-create-user')?.closest('details');
    if (details) details.open = true;
    setTimeout(() => {
      const field = document.querySelector('#owner-create-user [name="display_name"]');
      field?.focus();
      details?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);
  });
  let db,
    users = [],
    activity = [],
    catalog,
    page = 0,
    request = 0,
    session = 0;
  const avatars = new Map();
  const selectedIds = new Set();
  const protectedOwnerIds = new Set();
  let activitySessions = [];
  let selectMode = false;
  let currentMatches = [];
  let guestLoadError = '';
  let ownerIdsLoaded = false;
  const bulkToolbar = by('users-bulk-toolbar');
  function paintBulk() {
    if (!bulkToolbar) return;
    bulkToolbar.hidden = !selectMode;
    by('users-selected-count').textContent = `تم تحديد ${selectedIds.size} من 50 حساباً كحد أقصى`;
    by('users-bulk-delete').disabled = selectedIds.size === 0 || selectedIds.size > 50;
    by('users-bulk-delete').textContent = selectedIds.size > 50 ? 'الحد الأقصى 50 حساباً' : 'حذف المحدد';
    const allButton = by('users-select-all');
    if (allButton) {
      allButton.disabled = !currentMatches.length || currentMatches.filter(user => user.guest || !protectedOwnerIds.has(user.id)).length > 50;
      allButton.title = allButton.disabled && currentMatches.length ? 'الاختيار الجماعي متاح حتى 50 حساباً؛ استخدم الفلاتر لتقسيم النتائج.' : '';
    }
  }

  async function loadGuests(client) {
    try {
      const data = [];
      for (let offset = 0; ; offset += 500) {
        const page = await client.rpc('riwaq_owner_list_guests_v123', { p_limit: 500, p_offset: offset });
        if (page.error || !Array.isArray(page.data)) throw page.error || new Error('تعذّر قراءة حسابات الزوار.');
        data.push(...page.data);
        if (page.data.length < 500) break;
      }
      return data.map(mapGuest);
    } catch (error) {
      guestLoadError = 'تعذّر تحميل حسابات الزوار من Supabase: ' + (error?.message || 'خطأ غير معروف');
      return [];
    }
  }
  function mapGuest(g) {
      return ({
        id: 'guest:' + g.guest_id,
        guest: true,
        is_anonymous: true,
        profile_exists: false,
        display_name: g.display_name || 'زائر رِواق',
        academic_stage_id: g.stage_id || '',
        academic_group_id: g.group_id || '',
        group_code: g.group_code || '',
        stage: g.stage_name || '',
        created_at: g.created_at,
        last_seen_at: g.last_seen_at,
        last_page: g.last_page || '',
        visit_count: g.visit_count,
        guest_info: [g.department_name, g.stage_name, g.group_code && 'مجموعة ' + g.group_code].filter(Boolean).join(' · '),
      });
  }

  function element(tag, text = '', className = '') {
    const node = document.createElement(tag);
    node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  const stageKey = (user) => user.academic_stage_id || user.stage || '';
  function groupCode(user) {
    return (
      catalog?.groups.find((item) => item.id === user.academic_group_id)?.code ||
      user.group_code ||
      ''
    );
  }

  function fill(field, values, empty) {
    const selected = field.value;
    const options = [...values.entries()].sort((a, b) => a[1].localeCompare(b[1], 'ar'));
    field.replaceChildren(
      new Option(empty, ''),
      ...options.map(([key, label]) => new Option(label, key)),
    );
    if (values.has(selected)) field.value = selected;
  }

  function updateFilters() {
    const stages = new Map();
    const stageNames = new Map((catalog?.stages || []).map((item) => [item.id, item.name]));
    for (const user of users) {
      const key = stageKey(user);
      if (key) stages.set(key, stageNames.get(key) || user.stage || 'مرحلة محفوظة');
    }
    fill(stage, stages, 'جميع المراحل');
    const groups = new Map();
    for (const user of users) {
      if (stage.value && stageKey(user) !== stage.value) continue;
      const code = groupCode(user);
      if (code) groups.set(code, 'المجموعة ' + code);
    }
    fill(group, groups, 'جميع المجموعات');
  }

  function addAvatar(holder, url) {
    if (!url) return;
    const image = element('img');
    image.alt = '';
    image.src = url;
    image.loading = 'lazy';
    image.referrerPolicy = 'no-referrer';
    image.addEventListener('error', () => image.remove(), { once: true });
    holder.append(image);
  }

  async function draw() {
    const version = ++request;
    const query = search.value.trim().toLocaleLowerCase('ar');
    const lastActivity = new Map();
    const lastPage = new Map();
    for (const session of activitySessions) {
      if (!lastActivity.has(session.user_id) || (Date.parse(session.last_seen_at || '') > Date.parse(lastActivity.get(session.user_id) || ''))) lastActivity.set(session.user_id, session.last_seen_at);
      if (!lastPage.has(session.user_id) && session.last_page) lastPage.set(session.user_id, session.last_page);
    }
    for (const entry of activity) {
      if (!lastActivity.has(entry.user_id)) lastActivity.set(entry.user_id, entry.created_at);
      if (!lastPage.has(entry.user_id) && entry.event_type === 'page_view' && entry.details) lastPage.set(entry.user_id, entry.details);
    }
    for (const user of users) if (!lastPage.has(user.id) && user.last_page) lastPage.set(user.id, user.last_page);
    const type = typeFilter?.value || '';
    const matches = users.filter((user) => {
      if (type === 'guest' && !(user.guest || user.is_anonymous)) return false;
      if (type === 'account' && (user.guest || user.is_anonymous)) return false;
      if (type === 'incomplete' && !isIncomplete(user)) return false;
      const text = `${user.display_name || ''} ${user.email || ''} ${user.username || ''} ${user.phone || ''} ${user.id || ''}`.toLocaleLowerCase('ar');
      return (
        (!query || text.includes(query)) &&
        (!stage.value || stageKey(user) === stage.value) &&
        (!group.value || groupCode(user) === group.value)
      );
    });
    const stageNames = new Map((catalog?.stages || []).map((item) => [item.id, item.name]));
    const stageLabel = (u) => stageNames.get(stageKey(u)) || u.stage || '';
    const nameOf = (u) => String(u.display_name || '').trim();
    const timestamp = (value) => {
      if (typeof value === 'number' && Number.isFinite(value)) return value;
      if (typeof value !== 'string' || !value.trim()) return 0;
      const parsed = Date.parse(value);
      return Number.isFinite(parsed) ? parsed : 0;
    };
    const created = (u) => timestamp(u.created_at || u.auth_created_at || u.createdAt);
    const seenOf = (u) => timestamp(lastActivity.get(u.id) || u.last_seen_at || u.last_sign_in_at || '');
    // The initial account view is always newest-first; the direction control can reverse it deliberately.
    const dir = sortDir?.dataset.dir === 'asc' ? 1 : -1;
    const mode = sortBy?.value || 'created';
    matches.sort((a, b) => {
      let r;
      if (mode === 'name') {
        if (!hasName(a) && hasName(b)) return 1; // من دون اسم في النهاية دائماً
        if (hasName(a) && !hasName(b)) return -1;
        r = nameOf(a).localeCompare(nameOf(b), 'ar');
      }
      else if (mode === 'seen') r = seenOf(a) - seenOf(b);
      else if (mode === 'stage') {
        const la = stageLabel(a), lb = stageLabel(b);
        if (!la && lb) return 1; // من دون مرحلة يظهرون في النهاية دائماً
        if (la && !lb) return -1;
        r = la.localeCompare(lb, 'ar', { numeric: true });
      } else r = created(a) - created(b);
      if (mode === 'created') {
        const delta = created(a) - created(b);
        return delta * dir || String(a.id || '').localeCompare(String(b.id || ''));
      }
      return r * dir || created(b) - created(a) || String(a.id || '').localeCompare(String(b.id || ''));
    });
    currentMatches = matches;
    const pages = Math.max(1, Math.ceil(matches.length / perPage));
    page = Math.min(page, pages - 1);
    by('user-match-count').textContent =
      `الحسابات المطابقة: ${matches.length}` +
      (pages > 1 ? ` · الصفحة ${page + 1} من ${pages}` : '');
    pager.hidden = pages < 2;
    by('user-prev').disabled = page === 0;
    by('user-next').disabled = page + 1 === pages;
    host.replaceChildren();
    if (!matches.length) {
      host.append(element('p', 'لا توجد حسابات مطابقة.', 'admin-empty'));
      return;
    }

    const current = matches.slice(page * perPage, (page + 1) * perPage);
    const pending = new Map();
    for (const user of current) {
      const row = element('article', '', 'admin-row rv59-student-row');
      const link = element(user.guest || user.profile_exists !== false ? 'a' : 'div', '', 'rv59-student-link');
      if (link.tagName === 'A')
        link.href = user.guest
          ? 'guest-detail.html?id=' + encodeURIComponent(String(user.id).replace(/^guest:/, ''))
          : 'student-detail.html?id=' + encodeURIComponent(user.id);
      const displayName = user.display_name || (user.is_anonymous ? 'زائر رِواق' : 'حساب دون اسم');
      link.setAttribute('aria-label', displayName);
      const avatar = element('span', displayName.trim().slice(0, 1) || 'ر', 'rv59-student-avatar');
      avatar.setAttribute('aria-hidden', 'true');
      const cached = avatars.get(user.id);
      if (cached?.value === user.avatar_url && cached?.expires > Date.now())
        addAvatar(avatar, cached.url);
      else if (user.avatar_url) pending.set(user.id, avatar);
      const details = element('span', '', 'rv59-student-identity');
      const accountKind = user.guest
        ? 'زائر دون حساب'
        : user.is_anonymous
        ? 'زائر'
        : (user.auth_provider ? 'تسجيل عبر ' + user.auth_provider : 'حساب مسجل');
      details.append(
        element('strong', displayName, 'rv59-user-name'),
        element('small', user.guest ? accountKind + (user.guest_info ? ' · ' + user.guest_info : '') : user.is_anonymous ? accountKind + ' · ' + (user.username ? '@' + user.username : 'دون بريد') : (user.username ? '@' + user.username + ' · ' : '') + (user.email || 'البريد الإلكتروني غير متاح')),
      );
      link.append(avatar, details);
      const dateOptions = {day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Baghdad'};
      const formatDate = (value) => value ? new Date(value).toLocaleString('ar-IQ', dateOptions) : 'غير متوفر';
      const seen = lastActivity.get(user.id) || user.last_seen_at;
      if (selectMode && (user.guest || (user.account_status !== 'deleted' && !protectedOwnerIds.has(user.id)))) {
        const pickLabel = element('label', '', 'rv59-user-pick');
        const pick = document.createElement('input');
        pick.type = 'checkbox'; pick.className = 'rv59-user-select'; pick.checked = selectedIds.has(user.id);
        pick.setAttribute('aria-label', 'تحديد ' + displayName);
        pick.addEventListener('change', () => {
          if (pick.checked) {
            if (selectedIds.size >= 50) { pick.checked = false; by('user-match-count').textContent = 'يمكن تحديد 50 حساباً فقط في كل عملية.'; return; }
            selectedIds.add(user.id);
          } else selectedIds.delete(user.id);
          paintBulk();
        });
        pickLabel.append(pick);
        row.append(pickLabel);
      }
      row.append(link);
      row.append(element('small', 'تاريخ التسجيل: ' + formatDate(user.created_at), 'rv59-student-activity'));
      if (!user.guest) row.append(element('small', 'آخر تسجيل دخول: ' + formatDate(user.last_sign_in_at), 'rv59-student-activity'));
      row.append(element('small', seen ? 'آخر نشاط مسجل: ' + formatDate(seen) : 'لا يوجد نشاط مسجل', 'rv59-student-activity'));
      if (lastPage.has(user.id)) { const page = lastPage.get(user.id); row.append(element('small', 'آخر صفحة فعلية: ' + (pageNames[page] || page), 'rv59-student-activity')); }
      else row.append(element('small', 'آخر صفحة فعلية: لا توجد زيارة لصفحة محتوى مسجلة بعد', 'rv59-student-activity'));
      if (user.phone) row.append(element('small', 'الهاتف: ' + user.phone, 'rv59-student-activity'));
      if (user.email_confirmed_at) row.append(element('small', 'البريد مؤكد', 'rv59-student-activity'));
      else if (user.email && !user.is_anonymous) row.append(element('small', 'البريد غير مؤكد', 'rv59-student-activity'));
      if (isIncomplete(user)) row.append(element('small', '⚠ لم يحدد الاسم أو المسار الدراسي بعد', 'rv59-student-activity'));
      if (user.account_status === 'banned') row.append(element('small', 'الحساب محظور مؤقتاً', 'rv59-student-activity'));
      else if (user.account_status === 'deleted') row.append(element('small', 'الحساب محذوف من Auth', 'rv59-student-activity'));
      else if (user.account_active === false) row.append(element('small', 'الحساب معطّل', 'rv59-student-activity'));
      if (!user.guest) row.append(element('small', 'عدد الزيارات: ' + Number(user.visit_count || 0), 'rv59-student-activity'));
      else row.append(element('small', 'عدد الزيارات: ' + Number(user.visit_count || 0), 'rv59-student-activity'));
      host.append(row);
    }
    paintBulk();
    if (!pending.size || !db) return;
    const urls = await window.RiwaqAvatar.urls(
      db,
      current.filter((user) => pending.has(user.id)),
    );
    if (version !== request) return;
    for (const user of current) {
      if (!pending.has(user.id)) continue;
      const url = urls.get(user.id) || '';
      avatars.set(user.id, {
        value: user.avatar_url,
        url,
        expires: Date.now() + (url ? 240000 : 15000),
      });
      addAvatar(pending.get(user.id), url);
    }
  }

  function resetPage() {
    page = 0;
    draw();
  }
  search.addEventListener('input', resetPage);
  for (const control of [typeFilter, sortBy]) control?.addEventListener('change', resetPage);
  function paintDir() {
    if (!sortDir) return;
    const asc = sortDir.dataset.dir === 'asc';
    sortDir.textContent = asc ? '↑ تصاعدي' : '↓ تنازلي';
    sortDir.setAttribute('aria-label', asc ? 'الترتيب تصاعدي' : 'الترتيب تنازلي');
  }
  sortDir?.addEventListener('click', () => {
    sortDir.dataset.dir = sortDir.dataset.dir === 'asc' ? 'desc' : 'asc';
    paintDir();
    resetPage();
  });
  if (sortBy) sortBy.value = 'created';
  if (sortDir) sortDir.dataset.dir = 'desc';
  paintDir();
  group.addEventListener('change', resetPage);
  stage.addEventListener('change', () => {
    updateFilters();
    resetPage();
  });
  by('user-prev').addEventListener('click', () => {
    if (page > 0) page--;
    draw();
  });
  by('user-next').addEventListener('click', () => {
    page++;
    draw();
  });

  by('users-select-mode')?.addEventListener('click', () => {
    selectMode = !selectMode;
    if (!selectMode) selectedIds.clear();
    const button = by('users-select-mode');
    button.setAttribute('aria-pressed', String(selectMode));
    button.textContent = selectMode ? 'إنهاء التحديد' : 'تحديد مجموعة من الحسابات';
    draw();
  });
  by('users-select-all')?.addEventListener('click', () => {
    const eligible = currentMatches.filter(user => user.guest || (user.account_status !== 'deleted' && !protectedOwnerIds.has(user.id)));
    if (eligible.length > 50) {
      by('user-match-count').textContent = 'عدد النتائج يتجاوز 50 حساباً. استخدم الفلاتر لتحديد مجموعة أصغر.';
      return;
    }
    eligible.forEach(user => selectedIds.add(user.id));
    draw();
  });
  by('users-clear-selection')?.addEventListener('click', () => { selectedIds.clear(); draw(); });
  by('users-bulk-delete')?.addEventListener('click', async () => {
    const ids = [...selectedIds];
    if (!ids.length || ids.length > 50) return;
    const userIds = ids.filter(id => !String(id).startsWith('guest:'));
    const guestIds = ids.filter(id => String(id).startsWith('guest:')).map(id => String(id).slice(6));
    if (!confirm(`سيتم حذف ${userIds.length} حساب تسجيل دخول نهائياً من Supabase Auth، وحذف ${guestIds.length} حساب زائر نهائياً من جدول الزوار مع سجل نشاطه. لا يمكن التراجع. هل تريد المتابعة؟`)) return;
    const button = by('users-bulk-delete'); button.disabled = true;
    try {
      const response = await db.functions.invoke('riwaq-create-supervisor', { body: { action: 'bulk_delete', user_ids: userIds, guest_ids: guestIds, confirm: 'DELETE' } });
      if (response.error) {
        const body = await response.error.context?.json?.().catch(() => null);
        throw new Error(body?.error || 'تعذّر تنفيذ الحذف الجماعي.');
      }
      const results = response.data?.results || [];
      const removed = new Set(results.filter(item => item.deleted).map(item => item.id));
      users = users.filter(user => !removed.has(user.id));
      removed.forEach(id => selectedIds.delete(id));
      updateFilters(); draw();
      const skipped = results.filter(item => !item.deleted);
      by('user-match-count').textContent = `تم حذف ${removed.size} من ${ids.length} حساباً.` + (skipped.length ? ` تعذر حذف ${skipped.length} حساباً (قد يكون محمياً أو غير موجود).` : '');
    } catch (error) {
      by('user-match-count').textContent = error.message || 'تعذّر الحذف الجماعي.';
    } finally { button.disabled = false; paintBulk(); }
  });

  window.RiwaqStudentAccounts = {
    render(client, rows, events, sessions = []) {
      db = client;
      activitySessions = Array.isArray(sessions) ? sessions : [];
      if (!ownerIdsLoaded) {
        ownerIdsLoaded = true;
        client.from('riwaq_site_owner').select('user_id').then(({data,error}) => {
          if (!error) (data || []).forEach(row => protectedOwnerIds.add(row.user_id));
          draw();
        }).catch(() => {});
      }
      users = rows;
      activity = events;
      updateFilters();
      draw();
      loadGuests(client).then((guests) => {
        if (db !== client) return;
        users = rows.concat(guests);
        updateFilters();
        draw();
        if (guestLoadError) by('user-match-count').textContent += ' · ' + guestLoadError;
      });
      if (catalog) return;
      const version = ++session;
      window.RiwaqPermissions.readCatalog(db)
        .then((loaded) => {
          if (version !== session) return;
          catalog = loaded;
          updateFilters();
          draw();
        })
        .catch(() => {});
    },
    clear() {
      request++;
      session++;
      avatars.clear();
      selectedIds.clear();
      selectMode = false; currentMatches = [];
      const selectButton = by('users-select-mode');
      if (selectButton) { selectButton.textContent = 'تحديد مجموعة من الحسابات'; selectButton.setAttribute('aria-pressed','false'); }
      protectedOwnerIds.clear(); ownerIdsLoaded = false;
      paintBulk();
      users = [];
      guestLoadError = '';
      activity = [];
      activitySessions = [];
      catalog = null;
      db = null;
      page = 0;
      search.value = '';
      stage.value = '';
      group.value = '';
      if (typeFilter) typeFilter.value = '';
      if (sortBy) sortBy.value = 'created';
      if (sortDir) { sortDir.dataset.dir = 'desc'; paintDir(); }
      host.replaceChildren();
      pager.hidden = true;
    },
  };
})();
