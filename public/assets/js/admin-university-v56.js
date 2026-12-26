/* Rooms, delegated accounts and promotion within the main admin console. */
(() => {
  'use strict';
  const by = (id) => document.getElementById(id);
  const roomForm = by('rv56-room-form');
  const search = by('rv56-grant-search');
  let session,
    catalog,
    editor,
    roomRows = [],
    accounts = [],
    grants = [];
  let selectedPanel,
    linkedAccount = new URLSearchParams(location.search).get('account');

  function node(tag, text, className) {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    if (className) element.className = className;
    return element;
  }
  function button(label, callback, danger = false) {
    const element = node('button', label, danger ? 'small-action danger' : 'small-action');
    element.type = 'button';
    element.addEventListener('click', callback);
    return element;
  }
  async function data(result) {
    const response = await result;
    if (response.error) throw response.error;
    return response.data;
  }
  function status(id, message) {
    by(id).textContent = message;
  }
  async function run(id, operation) {
    try {
      await operation();
    } catch (error) {
      status(id, error.message || 'تعذّر تنفيذ العملية.');
    }
  }
  function fill(select, rows, first, value = '', label = 'name') {
    const choices = [{ id: '', [label]: first }, ...rows];
    if (
      select.options.length !== choices.length ||
      choices.some(
        (row, index) =>
          select.options[index].value !== String(row.id) ||
          select.options[index].text !== row[label],
      )
    ) {
      select.replaceChildren(...choices.map((row) => new Option(row[label], row.id)));
    }
    select.value = choices.some((row) => row.id === value) ? value : '';
  }
  function values(form) {
    return Object.fromEntries(new FormData(form));
  }
  async function loadCatalog() {
    catalog = await window.RiwaqPermissions.readCatalog(session.db);
  }

  function roomPermission(action, room) {
    return (
      session.owner ||
      session.grants.some(
        (grant) =>
          grant.permission === 'rooms' &&
          grant['can_' + action] &&
          !grant.stage_id &&
          !grant.shift &&
          !grant.group_code &&
          (!room ||
            ((!grant.university_id || grant.university_id === room.university_id) &&
              (!grant.department_id || grant.department_id === room.department_id))),
      )
    );
  }
  function renderRoomForm(room) {
    roomForm.reset();
    const departments = catalog.departments.filter((dep) =>
      roomPermission(room ? 'update' : 'create', {
        university_id: dep.university_id,
        department_id: dep.id,
      }),
    );
    fill(roomForm.elements.department_id, departments, 'كل الأقسام', room?.department_id);
    roomForm.elements.department_id.querySelector('option').disabled = !roomPermission(
      room ? 'update' : 'create',
      { university_id: room?.university_id, department_id: null },
    );
    if (!room && roomForm.elements.department_id.options[0].disabled && departments.length)
      roomForm.elements.department_id.value = departments[0].id;
    for (const key of ['id', 'name', 'capacity', 'notes'])
      roomForm.elements[key].value = room?.[key] ?? '';
    roomForm.elements.active.checked = room?.active ?? true;
    roomForm.hidden = !room && !roomPermission('create');
  }
  async function loadRooms() {
    roomRows = await data(session.db.from('riwaq_rooms').select('*').order('name'));
    const host = by('rv56-room-list');
    host.replaceChildren();
    for (const room of roomRows.filter((item) =>
      ['view', 'update', 'delete'].some((action) => roomPermission(action, item)),
    )) {
      const card = node('article', '', 'admin-row');
      const text = node('div', '', 'admin-row-main');
      const department =
        catalog.departments.find((dep) => dep.id === room.department_id)?.name || 'كل الأقسام';
      text.append(
        node('strong', room.name),
        node(
          'small',
          [
            department,
            room.active ? 'نشطة' : 'مؤرشفة',
            room.capacity && `السعة ${room.capacity}`,
            room.notes,
          ]
            .filter(Boolean)
            .join(' · '),
        ),
      );
      const actions = node('div', '', 'row-actions');
      if (roomPermission('update', room))
        actions.append(
          button('تعديل', () => {
            renderRoomForm(room);
            roomForm.elements.name.focus();
          }),
        );
      if (roomPermission('delete', room))
        actions.append(
          button(
            'حذف',
            () =>
              run('rv56-room-status', async () => {
                if (!confirm(`حذف القاعة «${room.name}»؟ يمكنك أرشفتها للاحتفاظ بسجلها.`)) return;
                await data(
                  session.db.from('riwaq_rooms').delete().eq('id', room.id).select('id').single(),
                );
                await loadRooms();
                document.dispatchEvent(new CustomEvent('riwaq:rooms-changed'));
                status('rv56-room-status', 'حُذفت القاعة.');
              }),
            true,
          ),
        );
      card.append(text, actions);
      host.append(card);
    }
    if (!host.children.length) host.append(node('p', 'لا توجد قاعات متاحة لهذا الحساب.'));
  }
  roomForm.addEventListener('reset', () =>
    setTimeout(() => {
      if (roomForm.elements.id.value) return;
      roomForm.hidden = !roomPermission('create');
    }),
  );
  roomForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const submit = roomForm.querySelector('[type=submit]');
    submit.disabled = true;
    run('rv56-room-status', async () => {
      const form = values(roomForm);
      const old = roomRows.find((room) => room.id === form.id);
      const department = catalog.departments.find((dep) => dep.id === form.department_id);
      const row = {
        name: form.name.trim(),
        department_id: department?.id || null,
        university_id:
          department?.university_id || (old?.department_id ? null : old?.university_id) || null,
        capacity: form.capacity ? Number(form.capacity) : null,
        notes: form.notes.trim(),
        active: Boolean(form.active),
      };
      const action = old ? 'update' : 'create';
      if (!row.name || !roomPermission(action, row) || (old && !roomPermission(action, old)))
        throw Error('تحقق من اسم القاعة ونطاق الصلاحية.');
      const query = old
        ? session.db.from('riwaq_rooms').update(row).eq('id', old.id)
        : session.db.from('riwaq_rooms').insert(row);
      await data(query.select('id').single());
      renderRoomForm();
      await loadRooms();
      document.dispatchEvent(new CustomEvent('riwaq:rooms-changed'));
      status('rv56-room-status', 'حُفظت القاعة.');
    }).finally(() => {
      submit.disabled = false;
    });
  });

  const pickerDialog = by('rv72-account-picker');
  const pickerSearch = by('rv72-pick-search');
  const picker = by('rv56-grant-account');
  const actionKeys = ['can_view', 'can_create', 'can_update', 'can_hide', 'can_delete', 'can_publish'];
  const hasGrant = (row) => window.RiwaqCampus.currentGrant(row) && actionKeys.some((key) => row[key]);
  const hasActiveGrant = (row) => row.enabled && (!row.expires_at || Date.parse(row.expires_at) > Date.now()) && hasGrant(row);
  const matchesAccount = (account, query) => `${account.display_name || ''} ${account.email || ''}`
    .toLocaleLowerCase('ar').includes(query);

  let expandedAccount = null;
  function renderGrants() {
    const query = search.value.trim().toLocaleLowerCase('ar');
    const host = by('rv56-grant-list');
    host.replaceChildren();
    const byAccount = new Map();
    for (const grant of grants) {
      if (!hasGrant(grant)) continue;
      if (!byAccount.has(grant.user_id)) byAccount.set(grant.user_id, []);
      byAccount.get(grant.user_id).push(grant);
    }
    const visible = accounts.filter((account) =>
      account.id !== session.user.id && byAccount.has(account.id) && matchesAccount(account, query));
    for (const account of visible.slice(0, 100)) {
      const card = node('details', '', 'rv56-permission-card');
      const rights = byAccount.get(account.id);
      const role = rights.some(hasActiveGrant)
        ? account.job_title || 'مشرف' : 'صلاحيات موقوفة أو منتهية';
      const heading = node('summary', '', 'rv56-permission-summary');
      heading.append(node('strong', account.display_name || 'حساب طالب'), ' ', node('small', role));
      const body = node('div', '', 'rv56-permission-body');
      card.append(heading, body);
      function openDetails() {
        if (!body.childElementCount) {
          const profile = node('a', 'فتح حساب الطالب', 'rv59-user-name');
          profile.href = 'student-detail.html?id=' + encodeURIComponent(account.id);
          const controls = node('div');
          editor.render(controls, account, rights, true, by('rv56-grant-status'));
          body.append(profile, controls);
        }
      }
      if (expandedAccount === account.id) {
        card.open = true;
        openDetails();
      }
      card.addEventListener('toggle', () => {
        if (card.open) {
          expandedAccount = account.id;
          openDetails();
          for (const other of host.querySelectorAll('details.rv56-permission-card[open]'))
            if (other !== card) other.open = false;
        } else if (expandedAccount === account.id) expandedAccount = null;
      });
      host.append(card);
    }
    if (!host.children.length)
      host.append(
        node(
          'p',
          query ? 'لا يوجد مشرف يطابق البحث.' : 'لا توجد حسابات مشرفين مفوّضة بعد.',
        ),
      );
    if (visible.length > 100) host.append(node('p', 'استخدم البحث لتضييق النتائج.'));
  }

  async function loadGrants() {
    const db = session.db;
    async function readPages(table, fields) {
      const rows = [];
      const pageSize = 200;
      for (let start = 0; ; start += pageSize) {
        const page = await data(
          db
            .from(table)
            .select(fields)
            .order('id')
            .range(start, start + pageSize - 1),
        );
        rows.push(...page);
        if (page.length < pageSize) return rows;
      }
    }
    [accounts, grants] = await Promise.all([
      readPages('profiles', 'id,display_name,email,username,is_anonymous,role,job_title'),
      readPages('riwaq_delegations', '*'),
    ]);
    accounts.sort((a, b) => (a.display_name || '').localeCompare(b.display_name || '', 'ar'));
    grants.sort((a, b) => (a.created_at || '').localeCompare(b.created_at || ''));
    renderGrants();
  }
  function renderPicker() {
    const query = pickerSearch.value.trim().toLocaleLowerCase('ar');
    const supervisors = new Set(grants.filter(hasGrant).map((grant) => grant.user_id));
    const candidates = accounts.filter((account) =>
      account.id !== session.user.id && !supervisors.has(account.id) && matchesAccount(account, query));
    picker.replaceChildren(new Option(candidates.length ? 'اختر حسابًا' : 'لا توجد نتائج', ''),
      ...candidates.map((account) => new Option(account.display_name || account.email || 'طالب', account.id)));
    by('rv72-pick-submit').disabled = !candidates.length;
  }
  function openPicker(query = '') {
    if (!session?.owner || pickerDialog.open) return;
    pickerSearch.value = query;
    renderPicker();
    pickerDialog.showModal();
    pickerSearch.focus();
  }
  by('rv72-add-supervisor').onclick = () => openPicker();
  by('rv72-pick-close').onclick = () => pickerDialog.close();
  pickerSearch.addEventListener('input', renderPicker);
  by('rv72-pick-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const account = accounts.find((entry) => entry.id === picker.value && entry.id !== session.user.id);
    if (!account || !session.owner) return;
    expandedAccount = account.id;
    pickerDialog.close();
    editor.open(account);
  });
  search.addEventListener('input', renderGrants);

  const invite = by('owner-create-user');
  invite.addEventListener('submit', (event) => {
    event.preventDefault();
    const submit = invite.querySelector('[type=submit]');
    submit.disabled = true;
    run('owner-create-result', async () => {
      if (!session.owner) throw Error('هذه العملية للمالك.');
      const result = await session.db.functions.invoke('riwaq-create-supervisor', {
        body: values(invite),
      });
      if (result.error) {
        const response = await result.error.context?.json?.().catch(() => null);
        throw Error(response?.error || 'تعذّر إنشاء الحساب. يلزم نشر خدمة riwaq-create-supervisor على Supabase والتحقق من إعداداتها.');
      }
      invite.reset();
      await loadGrants();
      openPicker(result.data?.display_name || '');
      status('owner-create-result', 'تم إنشاء الحساب. اختر الحساب الآن لتعيين صلاحياته الإشرافية، أو اتركه حساب طالب.');
    }).finally(() => {
      submit.disabled = false;
    });
  });

  const promotion = by('rv56-promotion-form');
  function setDestination() {
    const from = catalog.stages.find((stage) => stage.id === promotion.elements.from.value);
    fill(
      promotion.elements.to,
      catalog.stages.filter(
        (stage) =>
          from &&
          stage.active &&
          stage.id !== from.id &&
          stage.department_id === from.department_id,
      ),
      'اختر المرحلة الجديدة',
    );
  }
  async function loadPromotion() {
    const batches = await data(
      session.db
        .from('riwaq_promotion_batches')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(30),
    );
    const host = by('rv56-promotion-history');
    host.replaceChildren();
    for (const item of batches) {
      const row = node('div', '', 'admin-row');
      row.append(node('span', new Date(item.created_at).toLocaleString('ar-IQ',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Baghdad'})));
      if (item.undone_at) row.append(node('small', 'تم التراجع'));
      else
        row.append(
          button('التراجع عن الترقية', () =>
            run('rv56-promotion-status', async () => {
              if (!confirm('التراجع عن هذه الترقية للحسابات المطابقة؟')) return;
              const count = await data(
                session.db.rpc('riwaq_undo_promotion', { p_batch: item.id }),
              );
              status('rv56-promotion-status', `تمت استعادة ${count} حساب.`);
              await loadPromotion();
            }),
          ),
        );
      host.append(row);
    }
  }
  promotion.elements.from.addEventListener('change', setDestination);
  promotion.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!session?.owner || !confirm('ترقية الحسابات المطابقة بين المرحلتين؟')) return;
    const submit = promotion.querySelector('button');
    submit.disabled = true;
    run('rv56-promotion-status', async () => {
      const form = values(promotion);
      await data(session.db.rpc('riwaq_promote_stage', { p_from: form.from, p_to: form.to }));
      status('rv56-promotion-status', 'تمت الترقية. راجع السجل أدناه.');
      await loadPromotion();
    }).finally(() => {
      submit.disabled = false;
    });
  });

  document.addEventListener('riwaq:admin-panel', (event) => {
    const { panel, ...state } = event.detail;
    if (
      !['rooms', 'delegations', 'university'].includes(panel) ||
      (panel !== 'rooms' && !state.owner)
    )
      return;
    session = state;
    selectedPanel = panel;
    const message = {
      rooms: 'rv56-room-status',
      delegations: 'rv56-grant-status',
      university: 'rv56-promotion-status',
    }[panel];
    run(message, async () => {
      await loadCatalog();
      if (selectedPanel !== panel) return;
      if (panel === 'rooms') {
        renderRoomForm();
        await loadRooms();
      } else if (panel === 'delegations') {
        editor ||= window.RiwaqPermissions.create(
          session.db,
          () => catalog,
          async (message, reload = true) => {
            if (reload) await loadGrants();
            status('rv56-grant-status', message);
          },
        );
        await loadGrants();
        if (linkedAccount) {
          const account = accounts.find((row) => row.id === linkedAccount);
          linkedAccount = null;
          if (!account || account.id === session.user.id) return;
          if (grants.some((grant) => grant.user_id === account.id && hasGrant(grant))) {
            expandedAccount = account.id;
            renderGrants();
          } else {
            openPicker(account.display_name || account.email || '');
            picker.value = account.id;
          }
        }
      } else {
        fill(
          promotion.elements.from,
          catalog.stages
            .filter((stage) => stage.active)
            .map((stage) => ({
              ...stage,
              name: `${stage.name} · ${catalog.departments.find((dep) => dep.id === stage.department_id)?.name || ''}`,
            })),
          'اختر المرحلة الحالية',
        );
        setDestination();
        await loadPromotion();
      }
    });
  });
  document.addEventListener('riwaq:permission-session-ended', () => {
    selectedPanel = null;
    editor?.close();
    accounts = [];
    grants = [];
    search.value = '';
    linkedAccount = null;
    expandedAccount = null;
    if (pickerDialog.open) pickerDialog.close();
    picker.replaceChildren();
    by('rv56-grant-list').replaceChildren();
  });
})();
