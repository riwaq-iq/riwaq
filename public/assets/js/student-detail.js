(() => {
  'use strict';
  const by = (id) => document.getElementById(id);
  const status = by('detail-status');
  const activityPageSize = 30;
  const date = (value) => (value ? new Date(value).toLocaleString('ar-IQ',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Baghdad'}) : 'غير متاح');

  function element(tag, text = '', className = '') {
    const node = document.createElement(tag);
    node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  async function data(query) {
    const result = await query;
    if (result.error) throw result.error;
    return result.data;
  }

  async function boot() {
    if (!window.RiwaqDb.get()) {
      status.textContent = 'تأكد من إعداد اتصال Supabase.';
      return;
    }
    const db = window.RiwaqDb.get();
    const user = (await db.auth.getUser()).data?.user;
    if (!user) {
      status.textContent = 'سجّل الدخول بحساب الإدارة أولًا.';
      return;
    }
    const owner = await db.rpc('riwaq_is_owner');
    if (owner.error || owner.data !== true) {
      status.textContent = 'عرض ملف الطالب متاح للمالك فقط.';
      return;
    }
    const id = new URLSearchParams(location.search).get('id');
    if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id || '')) {
      status.textContent = 'رابط ملف الطالب غير صالح.';
      return;
    }

    const readProfile = () =>
      data(
        db
          .from('profiles')
          .select(
            [
              'id',
              'university_id',
              'display_name',
              'email',
              'username',
              'phone',
              'bio',
              'avatar_url',
              'job_title',
              'role',
              'account_active',
              'created_at',
              'last_seen_at',
              'visit_count',
              'department',
              'stage',
              'group_code',
              'study_shift',
              'academic_department_id',
              'academic_stage_id',
              'academic_group_id',
            ].join(','),
          )
          .eq('id', id)
          .maybeSingle(),
      );
    let profile = await readProfile();
    if (!profile) {
      const ensured = await db.functions.invoke('riwaq-create-supervisor', { body: { action: 'ensure_profile', user_id: id } });
      if (ensured.error) {
        const body = await ensured.error.context?.json?.().catch(() => null);
        status.textContent = body?.error || 'تعذّر تهيئة ملف الحساب القديم.';
        return;
      }
      profile = await readProfile();
    }
    if (!profile) { status.textContent = 'تعذّر العثور على حساب الطالب.'; return; }

    const [department, stage, group] = await Promise.all([
      readName('academic_departments', 'name', profile.academic_department_id),
      readName('academic_stages', 'name', profile.academic_stage_id),
      readName('academic_groups', 'code', profile.academic_group_id),
    ]);
    const name = profile.display_name || 'طالب دون اسم';
    by('detail-name').textContent = name;
    by('detail-email').textContent = profile.email || 'البريد الإلكتروني غير متاح';
    by('detail-avatar-fallback').textContent = name.trim().slice(0, 1) || 'ر';
    const shift = { morning: 'صباحي', evening: 'مسائي' }[profile.study_shift];
    const items = [
      ['القسم', department || profile.department],
      ['المرحلة', stage || profile.stage],
      ['الدوام', shift],
      ['المجموعة', group || profile.group_code],
      ['حالة الحساب', profile.account_active === false ? 'معطّل' : 'نشط'],
      ['اسم المستخدم', profile.username],
      ['رقم الهاتف', profile.phone],
      ['النبذة', profile.bio],
      ['تاريخ التسجيل', date(profile.created_at)],
      ['آخر نشاط مسجّل', date(profile.last_seen_at)],
      ['عدد الزيارات', String(profile.visit_count || 0)],
    ];
    const fields = by('detail-fields');
    for (const [label, value] of items) {
      const card = element('article');
      card.append(element('small', label), element('strong', value || 'غير محدد'));
      fields.append(card);
    }
    by('detail-panel').hidden = false;
    status.hidden = true;

    const img = by('detail-photo');
    window.RiwaqAvatar.url(db, profile.avatar_url, id).then((avatar) => {
      if (!avatar) return;
      img.alt = 'صورة ' + name;
      img.src = avatar;
      img.hidden = false;
      img.addEventListener(
        'error',
        () => {
          img.hidden = true;
        },
        { once: true },
      );
    });

    const permissionStatus = by('detail-permission-status');
    const canEdit = id !== user.id;
    let editor, catalog;
    async function loadPermissions(message = '', reload = true) {
      if (reload) {
        if (editor) profile = await readProfile();
        const rights = [];
        for (let offset = 0; ; offset += 200) {
          const page = await data(
            db
              .from('riwaq_delegations')
              .select('*')
              .eq('user_id', id)
              .order('created_at')
              .order('id')
              .range(offset, offset + 199),
          );
          rights.push(...(page || []));
          if ((page || []).length < 200) break;
        }
        const active = rights.some(
          (row) =>
            window.RiwaqCampus.currentGrant(row) &&
            row.enabled &&
            ['can_view', 'can_create', 'can_update', 'can_hide', 'can_delete', 'can_publish'].some(
              (key) => row[key],
            ),
        );
        by('detail-role').textContent = canEdit
          ? active
            ? profile.job_title || 'مشرف'
            : 'طالب'
          : 'المالك';
        catalog ||= await window.RiwaqPermissions.readCatalog(db);
        editor ||= window.RiwaqPermissions.create(db, () => catalog, loadPermissions);
        editor.render(by('detail-permission-list'), profile, rights, canEdit, permissionStatus);
      }
      permissionStatus.textContent = message;
    }
    by('detail-permissions').hidden = false;
    if (canEdit) {
      const manage = by('detail-account-management');
      manage.hidden = false;
      by('detail-edit-name').value = profile.display_name || '';
      by('detail-edit-username').value = profile.username || '';
      by('detail-edit-job').value = profile.job_title || '';
      const accountStatus = by('detail-account-status');
      async function accountAction(action, extra = {}) {
        const response = await db.functions.invoke('riwaq-create-supervisor', { body: { action, user_id: id, ...extra } });
        if (response.error) {
          const body = await response.error.context?.json?.().catch(() => null);
          throw new Error(body?.error || 'تعذّر تنفيذ العملية. تحقق من نشر خدمة إدارة الحسابات.');
        }
        return response.data;
      }
      by('detail-account-form').addEventListener('submit', async (event) => {
        event.preventDefault(); const button=event.submitter; button.disabled=true; accountStatus.textContent='جارٍ حفظ البيانات…';
        try { await accountAction('update',{display_name:by('detail-edit-name').value.trim(),username:by('detail-edit-username').value.trim(),job_title:by('detail-edit-job').value.trim()}); accountStatus.textContent='تم تحديث بيانات الحساب.'; profile=await readProfile(); by('detail-name').textContent=profile.display_name; }
        catch(error){accountStatus.textContent=error.message;} finally{button.disabled=false;}
      });
      async function setupStudyPathEditor() {
        const form = by('detail-study-path-form');
        const pathStatus = by('detail-study-path-status');
        if (!form || !pathStatus) return;
        const departmentSelect = by('detail-study-department');
        const stageSelect = by('detail-study-stage');
        const shiftSelect = by('detail-study-shift');
        const groupSelect = by('detail-study-group');
        const [departmentResult, stageResult, groupResult] = await Promise.all([
          db.from('academic_departments').select('id,name,university_id,active').eq('active', true).order('name'),
          db.from('academic_stages').select('id,name,department_id,active').eq('active', true).order('sort_order'),
          db.from('academic_groups').select('id,code,stage_id,shift,active').eq('active', true).order('code'),
        ]);
        const failed = [departmentResult, stageResult, groupResult].find((result) => result.error);
        if (failed) {
          pathStatus.textContent = 'تعذّر تحميل خيارات المسار الدراسي. تحقق من صلاحيات قراءة الهيكل الجامعي.';
          return;
        }
        const departments = (departmentResult.data || []).filter((row) => !profile.university_id || row.university_id === profile.university_id);
        const stages = stageResult.data || [];
        const groups = groupResult.data || [];
        const setOptions = (select, rows, label, valueOf, textOf, selected) => {
          select.replaceChildren(new Option(label, ''), ...rows.map((row) => new Option(textOf(row), valueOf(row))));
          if (selected && rows.some((row) => valueOf(row) === selected)) select.value = selected;
        };
        function fillStages(selected = '') {
          const rows = stages.filter((row) => row.department_id === departmentSelect.value);
          setOptions(stageSelect, rows, 'اختر المرحلة', (row) => row.id, (row) => row.name, selected);
          fillGroups();
        }
        function fillGroups(selected = '') {
          const rows = groups.filter((row) => row.stage_id === stageSelect.value && row.shift === shiftSelect.value);
          setOptions(groupSelect, rows, 'اختر المجموعة', (row) => row.id, (row) => 'المجموعة ' + row.code, selected);
        }
        setOptions(departmentSelect, departments, 'اختر القسم', (row) => row.id, (row) => row.name, profile.academic_department_id);
        shiftSelect.value = ['morning', 'evening'].includes(profile.study_shift) ? profile.study_shift : 'morning';
        fillStages(profile.academic_stage_id);
        fillGroups(profile.academic_group_id);
        departmentSelect.addEventListener('change', () => fillStages());
        stageSelect.addEventListener('change', () => fillGroups());
        shiftSelect.addEventListener('change', () => fillGroups());
        form.addEventListener('submit', async (event) => {
          event.preventDefault();
          if (!departmentSelect.value || !stageSelect.value || !groupSelect.value) {
            pathStatus.textContent = 'اختر القسم والمرحلة والدوام والمجموعة.';
            return;
          }
          const button = event.submitter || form.querySelector('[type="submit"]');
          button.disabled = true;
          pathStatus.textContent = 'جارٍ تحديث المسار الدراسي…';
          try {
            const result = await db.functions.invoke('riwaq-create-supervisor', {
              body: {
                action: 'update_study_path', user_id: id,
                department_id: departmentSelect.value, stage_id: stageSelect.value,
                group_id: groupSelect.value, shift: shiftSelect.value,
              },
            });
            if (result.error) {
              let body = null;
              try { if (result.error.context?.json) body = await result.error.context.json(); } catch {}
              throw new Error(body?.error || 'تعذّر تحديث المسار. تحقق من إعادة نشر وظيفة إدارة الحسابات.');
            }
            if (result.data?.updated !== true) throw new Error(result.data?.error || 'لم يتم تأكيد تحديث المسار.');
            profile = await readProfile();
            const [depName, stageName, groupName] = await Promise.all([
              readName('academic_departments', 'name', profile.academic_department_id),
              readName('academic_stages', 'name', profile.academic_stage_id),
              readName('academic_groups', 'code', profile.academic_group_id),
            ]);
            const values = {
              'القسم': depName || profile.department,
              'المرحلة': stageName || profile.stage,
              'الدوام': ({ morning: 'صباحي', evening: 'مسائي' })[profile.study_shift],
              'المجموعة': groupName || profile.group_code,
            };
            for (const card of fields.children) {
              const label = card.querySelector('small')?.textContent;
              if (values[label] !== undefined) card.querySelector('strong').textContent = values[label] || 'غير محدد';
            }
            pathStatus.textContent = 'تم تحديث المسار الدراسي لهذا الحساب بنجاح.';
          } catch (error) {
            pathStatus.textContent = error.message || 'تعذّر تحديث المسار الدراسي.';
          } finally {
            button.disabled = false;
          }
        });
      }
      setupStudyPathEditor().catch(() => {
        by('detail-study-path-status').textContent = 'تعذّر تحميل محرر المسار الدراسي.';
      });
      by('detail-disable-account').addEventListener('click',async()=>{if(!confirm('سيُمنع هذا الطالب من تسجيل الدخول. هل تريد التعطيل؟'))return;try{await accountAction('disable');accountStatus.textContent='تم تعطيل الحساب.';}catch(error){accountStatus.textContent=error.message;}});
      by('detail-enable-account').addEventListener('click',async()=>{try{await accountAction('enable');accountStatus.textContent='تمت إعادة تفعيل الحساب.';}catch(error){accountStatus.textContent=error.message;}});
      by('detail-password-form').addEventListener('submit', async (event) => {
        event.preventDefault();
        const input = by('detail-new-password');
        const value = input.value;
        if (value.length < 12) { accountStatus.textContent = 'كلمة المرور يجب ألا تقل عن 12 حرفاً.'; return; }
        if (!confirm('سيتم استبدال كلمة مرور هذا الحساب فوراً. هل تريد المتابعة؟')) return;
        try { await accountAction('set_password', { password: value }); input.value = ''; accountStatus.textContent = 'تم تغيير كلمة المرور. أبلغ الطالب بها بشكل خاص.'; }
        catch (error) { accountStatus.textContent = error.message; }
      });
      by('detail-delete-account').addEventListener('click',async()=>{if(prompt('الحذف نهائي. اكتب DELETE للتأكيد:')!=='DELETE')return;try{await accountAction('delete',{confirm:'DELETE'});accountStatus.textContent='تم حذف الحساب. سيتم إعادتك إلى قائمة الطلاب.';setTimeout(()=>location.href='riwaq-control-8f2c.html#users',900);}catch(error){accountStatus.textContent=error.message;}});
    }
    loadPermissions().catch(() => {
      permissionStatus.textContent = 'تعذّر تحميل الصلاحيات الإدارية.';
    });

    let offset = 0;
    const more = by('detail-load-activity');
    async function loadActivity() {
      more.disabled = true;
      const activityStatus = by('detail-activity-status');
      try {
        const rows = await data(
          db
            .from('user_activity')
            .select('event_type,details,created_at')
            .eq('user_id', id)
            .order('created_at', { ascending: false })
            .order('id', { ascending: false })
            .range(offset, offset + activityPageSize - 1),
        );
        for (const entry of rows || []) {
          const row = element('div', '', 'activity-record');
          const label =
            { visit: 'زيارة', login: 'تسجيل دخول', open_note: 'فتح ملزمة', page_view: 'فتح صفحة' }[entry.event_type] ||
            'نشاط';
          row.append(
            element('strong', label),
            element('small', [date(entry.created_at), entry.details].filter(Boolean).join(' · ')),
          );
          by('detail-activity').append(row);
        }
        offset += (rows || []).length;
        more.hidden = (rows || []).length < activityPageSize;
        activityStatus.textContent = offset ? `النشاط المعروض: ${offset}` : 'لا يوجد نشاط مسجّل.';
      } catch {
        activityStatus.textContent = 'تعذّر تحميل النشاط المسجّل.';
      } finally {
        more.disabled = false;
      }
    }
    more.addEventListener('click', loadActivity);
    loadActivity();

    async function readName(table, field, key) {
      if (!key) return '';
      const result = await db.from(table).select(field).eq('id', key).maybeSingle();
      return result.data?.[field] || '';
    }
  }

  boot().catch(() => {
    status.textContent = 'تعذّر تحميل ملف الطالب.';
  });
})();
