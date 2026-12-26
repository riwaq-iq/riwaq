(() => {
  'use strict';
  const by = (id) => document.getElementById(id);
  const search = by('user-filter'),
    stage = by('user-stage-filter'),
    group = by('user-group-filter');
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
    const matches = users.filter((user) => {
      const text = `${user.display_name || ''} ${user.email || ''} ${user.username || ''}`.toLocaleLowerCase('ar');
      return (
        (!query || text.includes(query)) &&
        (!stage.value || stageKey(user) === stage.value) &&
        (!group.value || groupCode(user) === group.value)
      );
    });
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
    const lastActivity = new Map();
    for (const entry of activity) {
      if (!lastActivity.has(entry.user_id)) lastActivity.set(entry.user_id, entry.created_at);
    }
    const pending = new Map();
    for (const user of current) {
      const row = element('article', '', 'admin-row rv59-student-row');
      const link = element('a', '', 'rv59-student-link');
      link.href = 'student-detail.html?id=' + encodeURIComponent(user.id);
      const displayName = user.display_name || 'طالب دون اسم';
      link.setAttribute('aria-label', displayName);
      const avatar = element('span', displayName.trim().slice(0, 1) || 'ر', 'rv59-student-avatar');
      avatar.setAttribute('aria-hidden', 'true');
      const cached = avatars.get(user.id);
      if (cached?.value === user.avatar_url && cached?.expires > Date.now())
        addAvatar(avatar, cached.url);
      else if (user.avatar_url) pending.set(user.id, avatar);
      const details = element('span', '', 'rv59-student-identity');
      details.append(
        element('strong', displayName, 'rv59-user-name'),
        element('small', user.is_anonymous ? 'حساب زائر · ' + (user.username ? '@' + user.username : 'بدون بريد إلكتروني') : (user.username ? '@' + user.username + ' · ' : '') + (user.email || 'البريد الإلكتروني غير متاح')),
      );
      link.append(avatar, details);
      const seen = lastActivity.get(user.id) || user.last_seen_at;
      const label = seen
        ? 'آخر نشاط: ' + new Date(seen).toLocaleString('ar-IQ',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Baghdad'})
        : 'لا يوجد نشاط مسجّل';
      row.append(link, element('small', label, 'rv59-student-activity'));
      if (user.account_active === false) row.append(element('small', 'الحساب معطّل', 'rv59-student-activity'));
      else row.append(element('small', user.is_anonymous ? 'جلسة زائر نشطة' : 'الحساب نشط', 'rv59-student-activity'));
      host.append(row);
    }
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

  window.RiwaqStudentAccounts = {
    render(client, rows, events) {
      db = client;
      users = rows;
      activity = events;
      updateFilters();
      draw();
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
      users = [];
      activity = [];
      catalog = null;
      db = null;
      page = 0;
      search.value = '';
      stage.value = '';
      group.value = '';
      host.replaceChildren();
      pager.hidden = true;
    },
  };
})();
