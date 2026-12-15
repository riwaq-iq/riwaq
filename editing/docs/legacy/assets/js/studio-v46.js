(() => {
    'use strict';
    const $ = id => document.getElementById(id), cfg = window.PORTAL_CONFIG || {};
    let db, owner = false, posts = [], roles = [], rooms = [], universities = [], departments = [], stages = [], subjects = [], notes = [], users = [], delegations = [], scheduleEvents = [], weeklySlots = [], courses = [];
    const status = s => { $('studio-status').textContent = s; }, el = (tag, content) => { const e = document.createElement(tag); e.textContent = content || ''; return e; };
    const cleanUrl = v => {
        v = (v || '').trim();
        if (!v)
            return null;
        const u = new URL(v);
        if (u.protocol !== 'https:')
            throw Error('يسمح بروابط HTTPS فقط');
        return u.href;
    };
    const readForm = form => Object.fromEntries(new FormData(form).entries());
    const nullable = v => v || null;
    const ISO = v => v ? new Date(v).toISOString() : null;
    const withDate = (d, t, end = false) => d ? new Date(d + 'T' + (t || (end ? '23:59' : '00:00')) + ':00').toISOString() : null;
    const splitDate = (v) => {
        if (!v)
            return ['', ''];
        const d = new Date(v);
        const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString();
        return [local.slice(0, 10), local.slice(11, 16)];
    };
    const fmt = v => v ? new Date(v).toLocaleString('ar-IQ') : '';
    function selectOptions(id, items, placeholder) {
        const e = $(id);
        const keep = e.value;
        e.replaceChildren(new Option(placeholder, ''));
        for (const row of items)
            e.add(new Option(row.name || row.title || row.display_name || row.email || row.code || row.id, row.id));
        e.value = keep || '';
    }
    async function get(table, columns = '*') {
        const r = await db.from(table).select(columns);
        if (r.error)
            throw Error(table + ': ' + r.error.message);
        return r.data || [];
    }
    function paintScope() {
        const allowed = owner ? universities : universities.filter(u => u.name === 'جامعة الشيخ الطوسي');
        for (const [prefix, all] of [['post', true], ['role', true], ['room', false], ['learning', true], ['schedule', true], ['weekly', true]]) {
            selectOptions(prefix + '-university', allowed, owner ? 'جميع الجامعات' : 'جامعة الشيخ الطوسي');
            if (!owner && allowed[0])
                document.getElementById(prefix + '-university').value = allowed[0].id;
            selectOptions(prefix + '-department', departments, 'جميع الأقسام');
            if (all)
                selectOptions(prefix + '-stage', stages, 'جميع المراحل');
        }
    }
    function scopePick(obj) {
        const o = {};
        for (const field of ['university_id', 'department_id', 'stage_id', 'shift', 'group_code'])
            o[field] = nullable(obj[field]?.trim());
        if (o.group_code)
            o.group_code = o.group_code.toUpperCase();
        return o;
    }
    function can(permission, o, action = 'create') { return owner || delegations.some(d => d.enabled && (action === 'view' ? d.can_view : action === 'hide' ? d.can_hide : action === 'create' ? d.can_create : action === 'update' ? d.can_update : action === 'delete' ? d.can_delete : false) && d.permission === permission && (!d.university_id || d.university_id === o.university_id) && (!d.department_id || d.department_id === o.department_id) && (!d.stage_id || d.stage_id === o.stage_id) && (!d.shift || d.shift === o.shift) && (!d.group_code || d.group_code === o.group_code)); }
    function permission(kind) { return { event: 'events', resource: 'events', old_exam: 'events', exam_alert: 'exams', announcement: 'announcements' }[kind]; }
    function displayEntry(host, title, details, onEdit, onDelete, img, access = { edit: true, delete: true }) {
        const article = el('article');
        article.className = 'entry';
        const h = el('strong', title), s = el('small', details), footer = el('footer');
        if (img) {
            const image = el('img');
            image.loading = 'lazy';
            image.alt = 'صورة المنشور';
            image.src = img;
            article.append(image);
        }
        const edit = el('button', 'تعديل'), del = el('button', 'حذف');
        edit.type = del.type = 'button';
        edit.onclick = onEdit;
        del.onclick = onDelete;
        if (access.edit)
            footer.append(edit);
        if (access.delete)
            footer.append(del);
        article.append(h, s, footer);
        host.append(article);
        return article;
    }
    function renderPosts() {
        const host = $('post-list');
        host.replaceChildren();
        const allowed = posts.filter(p => ['view', 'update', 'hide', 'delete'].some(action => can(permission(p.kind), p, action)));
        if (!allowed.length)
            host.append(el('p', 'لا توجد منشورات متاحة لهذا الحساب.'));
        for (const p of allowed) {
            displayEntry(host, p.title, `${p.kind} · ${p.published ? 'منشور' : 'مسودة'} · ${fmt(p.created_at)}`, () => {
                const f = $('post-form');
                f.reset();
                for (const [k, v] of Object.entries(p)) {
                    const input = f.elements.namedItem(k);
                    if (!input)
                        continue;
                    if (input.type === 'checkbox')
                        input.checked = !!v;
                    else if (k === 'publish_at' || k === 'expires_at') {
                        const prefix = k === 'publish_at' ? 'publish' : 'expires';
                        const parts = splitDate(v);
                        f.elements.namedItem(prefix + '_date').value = parts[0];
                        f.elements.namedItem(prefix + '_time').value = parts[1];
                    }
                    else
                        input.value = v ?? '';
                }
                f.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }, async () => {
                if (!can(permission(p.kind), p, 'delete'))
                    return status('ليس لديك إذن الحذف');
                if (!confirm('حذف المنشور نهائيًا؟'))
                    return;
                const r = await db.from('riwaq_posts').delete().eq('id', p.id);
                if (r.error)
                    return status(r.error.message);
                await loadPosts();
                status('تم حذف المنشور');
            }, p.image_url, { edit: can(permission(p.kind), p, 'update'), delete: can(permission(p.kind), p, 'delete') });
            if (can(permission(p.kind), p, 'hide')) {
                const toggle = el('button', p.published ? 'إخفاء' : 'إظهار');
                toggle.type = 'button';
                toggle.onclick = async () => {
                    const r = await db.from('riwaq_posts').update({ published: !p.published, updated_at: new Date().toISOString() }).eq('id', p.id);
                    if (r.error)
                        return status('تعذر تغيير الظهور: ' + r.error.message);
                    await loadPosts();
                };
                host.lastElementChild.querySelector('footer').append(toggle);
            }
            if (owner && p.published) {
                const send = el('button', 'إرسال إشعار للأجهزة');
                send.type = 'button';
                send.onclick = async () => {
                    if (!confirm('إرسال إشعار إلى الأجهزة المشتركة في هذه الفئة؟'))
                        return;
                    send.disabled = true;
                    const r = await db.functions.invoke('riwaq-send-push', { body: { title: p.title, kind: p.kind, body: p.body?.slice(0, 220) || p.title, url: '/index.html', department_id: p.department_id, stage_id: p.stage_id, shift: p.shift, group_code: p.group_code } });
                    send.disabled = false;
                    if (r.error)
                        return status('تعذر الإرسال، تأكد من نشر Edge Function ومفاتيح VAPID: ' + r.error.message);
                    status('نتيجة الإشعارات: ' + JSON.stringify(r.data));
                };
                host.lastElementChild.querySelector('footer').append(send);
            }
        }
    }
    async function uploadPublic(file) {
        if (!owner)
            throw Error('رفع الملفات المباشر متاح للمالك فقط. يمكن للمشرف إضافة رابط HTTPS.');
        if (file.size > 10 * 1024 * 1024)
            throw Error('أقصى حجم للملف 10 ميغابايت');
        const allowed = ['image/png', 'image/jpeg', 'image/webp', 'application/pdf'];
        if (!allowed.includes(file.type))
            throw Error('الملف ليس صورة أو PDF مدعومًا');
        const path = crypto.randomUUID() + (file.type === 'application/pdf' ? '.pdf' : file.type === 'image/webp' ? '.webp' : file.type === 'image/png' ? '.png' : '.jpg');
        const r = await db.storage.from('riwaq-public-media').upload(path, file, { contentType: file.type, upsert: false });
        if (r.error)
            throw r.error;
        return db.storage.from('riwaq-public-media').getPublicUrl(path).data.publicUrl;
    }
    async function loadPosts() { posts = await get('riwaq_posts'); posts.sort((a, b) => new Date(b.created_at) - new Date(a.created_at)); renderPosts(); }
    $('post-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const f = e.currentTarget, o = readForm(f), id = o.id;
        try {
            const vals = { kind: o.kind, title: o.title.trim(), body: o.body.trim(), link_url: cleanUrl(o.link_url), file_url: cleanUrl(o.file_url), image_url: cleanUrl(o.image_url), link_label: o.link_label.trim() || 'عرض التفاصيل', link_icon: o.link_icon.trim() || '↗', button_style: o.button_style, button_shape: o.button_shape || 'rounded', published: f.elements.namedItem('published').checked, pinned: f.elements.namedItem('pinned').checked, publish_at: withDate(o.publish_date, o.publish_time), expires_at: withDate(o.expires_date, o.expires_time, true), ...scopePick(o), updated_at: new Date().toISOString() };
            const file = f.elements.namedItem('upload_file')?.files?.[0];
            if (file) {
                const url = await uploadPublic(file);
                if (file.type === 'application/pdf')
                    vals.file_url = url;
                else
                    vals.image_url = url;
            }
            if (!can(permission(vals.kind), vals, id ? 'update' : 'create'))
                throw Error('ليس لديك تفويض لهذا النوع والنطاق.');
            if (vals.publish_at && vals.expires_at && vals.expires_at <= vals.publish_at)
                throw Error('تاريخ الانتهاء يجب أن يكون بعد البداية.');
            const q = id ? db.from('riwaq_posts').update(vals).eq('id', id) : db.from('riwaq_posts').insert(vals);
            const r = await q;
            if (r.error)
                throw r.error;
            f.reset();
            await loadPosts();
            status('تم حفظ المنشور بنجاح');
        }
        catch (err) {
            status('تعذر الحفظ: ' + err.message);
        }
    });
    function setCoverItems() { const list = $('cover-form').elements.namedItem('kind').value === 'subjects' ? subjects : notes; selectOptions('cover-item', list, 'اختر العنصر'); }
    $('cover-form').elements.namedItem('kind').addEventListener('change', setCoverItems);
    $('cover-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
            if (!owner)
                throw Error('تعديل صور المواد والملازم عبر لوحة v46 مخصص للمالك حتى تُراجع سياسات الجداول القديمة.');
            const f = e.currentTarget, o = readForm(f), file = f.elements.namedItem('cover_file')?.files?.[0], url = file ? await uploadPublic(file) : cleanUrl(o.cover_url);
            if (!url)
                throw Error('اختر صورة أو اكتب رابط صورة صحيح');
            const r = await db.from(o.kind).update({ cover_url: url }).eq('id', o.id);
            if (r.error)
                throw r.error;
            $('cover-status').textContent = 'تم حفظ الصورة';
        }
        catch (err) {
            $('cover-status').textContent = err.message;
        }
    });
    function renderRooms() {
        const host = $('room-list');
        host.replaceChildren();
        for (const r of rooms.filter(x => ['view', 'create', 'update', 'delete'].some(a => can('rooms', x, a)))) {
            displayEntry(host, r.name, (r.capacity ? 'السعة ' + r.capacity + ' · ' : '') + (r.active ? 'نشطة' : 'معطلة'), () => {
                const f = $('room-form');
                for (const [k, v] of Object.entries(r)) {
                    const inp = f.elements.namedItem(k);
                    if (inp)
                        inp.value = v ?? '';
                }
                f.scrollIntoView({ behavior: 'smooth' });
            }, async () => {
                if (!can('rooms', r, 'delete'))
                    return status('ليس لديك إذن الحذف');
                if (!confirm('حذف القاعة؟'))
                    return;
                const out = await db.from('riwaq_rooms').delete().eq('id', r.id);
                if (out.error)
                    return status(out.error.message);
                await loadRooms();
            }, null, { edit: can('rooms', r, 'update'), delete: can('rooms', r, 'delete') });
        }
    }
    async function loadRooms() { rooms = await get('riwaq_rooms'); renderRooms(); }
    $('room-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
            const f = e.currentTarget, o = readForm(f), id = o.id, body = { name: o.name.trim(), capacity: o.capacity ? Number(o.capacity) : null, notes: o.notes.trim(), university_id: nullable(o.university_id), department_id: nullable(o.department_id) };
            if (!can('rooms', body, id ? 'update' : 'create'))
                throw Error('ليس لديك صلاحية هذه القاعة.');
            const r = id ? await db.from('riwaq_rooms').update(body).eq('id', id) : await db.from('riwaq_rooms').insert(body);
            if (r.error)
                throw r.error;
            f.reset();
            await loadRooms();
            window.dispatchEvent(new CustomEvent('riwaq-rooms-updated', { detail: rooms }));
            status('تم حفظ القاعة');
        }
        catch (err) {
            status(err.message);
        }
    });
    function renderRoles() {
        const host = $('roles-list');
        host.replaceChildren();
        for (const d of roles) {
            const p = users.find(x => x.id === d.user_id);
            displayEntry(host, `${p?.display_name || p?.email || d.user_id} — ${d.permission}`, `القسم: ${departments.find(x => x.id === d.department_id)?.name || 'الكل'} · المجموعة: ${d.group_code || 'الكل'} · ${d.enabled ? 'مفعّل' : 'موقوف'}`, async () => {
                const r = await db.from('riwaq_delegations').update({ enabled: !d.enabled }).eq('id', d.id);
                if (r.error)
                    return status(r.error.message);
                await loadRoles();
            }, async () => {
                if (!confirm('سحب هذه الصلاحية من المستخدم؟'))
                    return;
                const r = await db.from('riwaq_delegations').delete().eq('id', d.id);
                if (r.error)
                    return status(r.error.message);
                await loadRoles();
            });
        }
    }
    async function loadRoles() { roles = await get('riwaq_delegations'); renderRoles(); }
    $('role-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
            if (!owner)
                throw Error('للمالك فقط');
            const o = readForm(e.currentTarget), selections = [...document.querySelectorAll('[data-grant-permission]')].map(row => ({ permission: row.dataset.grantPermission, can_view: row.querySelector('[data-action=view]').checked, can_create: row.querySelector('[data-action=create]').checked, can_update: row.querySelector('[data-action=update]').checked, can_hide: row.querySelector('[data-action=hide]').checked, can_delete: row.querySelector('[data-action=delete]').checked })).filter(x => x.can_view || x.can_create || x.can_update || x.can_hide || x.can_delete);
            if (!selections.length)
                throw Error('اختر عملية واحدة على الأقل');
            const common = { user_id: o.user_id, ...scopePick(o) };
            if (!common.user_id)
                throw Error('اختر حسابًا مسجلًا');
            let saved = 0;
            for (const sel of selections) {
                const prior = roles.find(d => d.user_id === common.user_id && d.permission === sel.permission && ['university_id', 'department_id', 'stage_id', 'shift', 'group_code'].every(k => (d[k] || null) === (common[k] || null)));
                const q = prior ? db.from('riwaq_delegations').update({ ...sel, enabled: true }).eq('id', prior.id) : db.from('riwaq_delegations').insert({ ...common, ...sel });
                const res = await q;
                if (res.error)
                    throw res.error;
                saved++;
            }
            await loadRoles();
            status('تم حفظ ' + saved + ' صلاحية مستقلة؛ اختبرها بحساب المشرف');
        }
        catch (err) {
            status('تعذر منح التفويض: ' + err.message);
        }
    });
    const scopeFromRow = x => ({ university_id: x.university_id || null, department_id: x.academic_department_id || null, stage_id: x.academic_stage_id || null, shift: x.study_shift || null, group_code: x.group_code || null });
    function permittedRows(arr, p) { return arr.filter(row => ['view', 'create', 'update', 'hide', 'delete'].some(a => can(p, scopeFromRow(row), a))); }
    function fillLearningSelectors() { selectOptions('learning-subject', subjects, 'اختر مادة'); selectOptions('schedule-subject', subjects, 'بدون مادة'); selectOptions('weekly-subject', subjects, 'بدون مادة'); const coursesSelect = $('learning-course'); const current = coursesSelect.value; coursesSelect.replaceChildren(...(courses.length ? courses : [{ id: 1, name: 'الأول' }, { id: 2, name: 'الثاني' }]).map(c => new Option(c.name, c.id))); coursesSelect.value = current || '1'; }
    function renderLearning() {
        fillLearningSelectors();
        const host = $('learning-list');
        host.replaceChildren();
        for (const [kind, items, p] of [['subjects', subjects, 'materials'], ['notes', notes, 'notes']])
            for (const item of permittedRows(items, p)) {
                const name = item.name || item.title, edit = () => {
                    const f = $('learning-form');
                    f.reset();
                    const fields = { id: item.id, kind, title: name, subject_id: item.subject_id, semester: item.semester, description: item.description, cover_url: item.cover_url, drive_url: item.drive_url, university_id: item.university_id, department_id: item.academic_department_id, stage_id: item.academic_stage_id, shift: item.study_shift, group_code: item.group_code };
                    for (const [k, v] of Object.entries(fields)) {
                        const el = f.elements.namedItem(k);
                        if (el)
                            el.value = v ?? '';
                    }
                    f.elements.namedItem('is_visible').checked = item.is_visible;
                    f.scrollIntoView({ behavior: 'smooth' });
                };
                const remove = async () => {
                    if (!can(p, scopeFromRow(item), 'delete'))
                        return status('لم تُمنح صلاحية الحذف.');
                    if (kind === 'subjects' && notes.some(n => n.subject_id === item.id))
                        return status('تعذر حذف مادة مرتبطة بملازم؛ احذف الروابط أو انقلها أولًا.');
                    if (!confirm('حذف المحتوى؟'))
                        return;
                    const r = await db.from(kind).delete().eq('id', item.id);
                    if (r.error)
                        return status(r.error.message);
                    await loadLearning();
                    status('تم الحذف');
                };
                const article = displayEntry(host, (kind === 'subjects' ? 'مادة · ' : 'ملزمة · ') + name, item.description || '', edit, remove, item.cover_url, { edit: can(p, scopeFromRow(item), 'update'), delete: can(p, scopeFromRow(item), 'delete') });
                if (can(p, scopeFromRow(item), 'hide')) {
                    const b = el('button', item.is_visible ? 'إخفاء' : 'إظهار');
                    b.type = 'button';
                    b.onclick = async () => {
                        const out = await db.from(kind).update({ is_visible: !item.is_visible, updated_at: new Date().toISOString() }).eq('id', item.id);
                        if (out.error)
                            return status('فشل تحديث الظهور: ' + out.error.message);
                        await loadLearning();
                    };
                    article.querySelector('footer').append(b);
                }
            }
    }
    async function loadLearning() { const results = await Promise.all([get('subjects'), get('notes'), get('courses')]); [subjects, notes, courses] = results; renderLearning(); }
    $('learning-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const f = e.currentTarget, o = readForm(f), id = o.id, kind = o.kind, p = kind === 'subjects' ? 'materials' : 'notes';
        try {
            const sc = scopePick(o);
            if (!can(p, sc, id ? 'update' : 'create'))
                throw Error('ليس لديك تفويض بهذا النطاق ونوع العملية.');
            const coverFile = f.elements.namedItem('cover_file')?.files?.[0];
            const coverUrl = coverFile ? await uploadPublic(coverFile) : cleanUrl(o.cover_url);
            const vals = { description: o.description.trim(), is_visible: f.elements.namedItem('is_visible').checked, cover_url: coverUrl, university_id: sc.university_id, academic_department_id: sc.department_id, academic_stage_id: sc.stage_id, study_shift: sc.shift, group_code: sc.group_code, updated_at: new Date().toISOString() };
            if (kind === 'subjects') {
                if (!o.title.trim())
                    throw Error('اسم المادة إلزامي.');
                Object.assign(vals, { name: o.title.trim(), semester: Number(o.semester), icon: '▤', sort_order: 0 });
            }
            else {
                if (!o.subject_id || !o.title.trim())
                    throw Error('اختر المادة وأدخل عنوان الملزمة.');
                const parent = subjects.find(s => s.id === o.subject_id);
                if (!parent || parent.academic_department_id !== sc.department_id || parent.academic_stage_id !== sc.stage_id || parent.study_shift !== sc.shift || (parent.group_code && parent.group_code !== sc.group_code))
                    throw Error('المادة المختارة لا تتطابق مع القسم والمرحلة والدوام.');
                const u = cleanUrl(o.drive_url);
                if (!u || !['drive.google.com', 'docs.google.com'].includes(new URL(u).hostname))
                    throw Error('ضع رابط Google Drive صحيحًا');
                Object.assign(vals, { title: o.title.trim(), subject_id: o.subject_id, drive_url: u, file_type: 'PDF', sort_order: 0 });
            }
            const r = id ? await db.from(kind).update(vals).eq('id', id) : await db.from(kind).insert(vals);
            if (r.error)
                throw r.error;
            f.reset();
            await loadLearning();
            status('تم حفظ المادة/الملزمة');
        }
        catch (err) {
            status('تعذر حفظ المادة/الملزمة: ' + err.message);
        }
    });
    function relevantEvents() { return scheduleEvents.filter(x => { const p = x.event_type === 'assignment' ? 'assignments' : x.event_type === 'exam' ? 'exams' : 'timetable'; return ['view', 'create', 'update', 'hide', 'delete'].some(a => can(p, scopeFromRow(x), a)); }); }
    function renderSchedules() {
        const host = $('schedule-list');
        host.replaceChildren();
        for (const x of relevantEvents()) {
            const p = x.event_type === 'assignment' ? 'assignments' : x.event_type === 'exam' ? 'exams' : 'timetable';
            displayEntry(host, x.title, `${x.event_type} · ${fmt(x.event_at)} · ${x.group_code || 'الجميع'}`, () => {
                const f = $('schedule-form');
                f.reset();
                const fields = { id: x.id, title: x.title, event_type: x.event_type, event_at: x.event_at ? new Date(new Date(x.event_at).getTime() - new Date(x.event_at).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '', location: x.location, description: x.description, university_id: x.university_id, department_id: x.academic_department_id, stage_id: x.academic_stage_id, shift: x.study_shift, group_code: x.group_code, subject_id: x.subject_id };
                for (const [k, v] of Object.entries(fields)) {
                    const input = f.elements.namedItem(k);
                    if (input)
                        input.value = v ?? '';
                }
                f.elements.namedItem('is_visible').checked = x.is_visible;
                f.scrollIntoView({ behavior: 'smooth' });
            }, async () => {
                if (!can(p, scopeFromRow(x), 'delete'))
                    return status('ليس لديك إذن حذف هذا الموعد');
                if (!confirm('حذف هذا الموعد؟'))
                    return;
                const r = await db.from('schedule_events').delete().eq('id', x.id);
                if (r.error)
                    return status(r.error.message);
                await loadSchedule();
            }, null, { edit: can(p, scopeFromRow(x), 'update'), delete: can(p, scopeFromRow(x), 'delete') });
            if (can(p, scopeFromRow(x), 'hide')) {
                const b = el('button', x.is_visible ? 'إخفاء' : 'إظهار');
                b.onclick = async () => {
                    const r = await db.from('schedule_events').update({ is_visible: !x.is_visible }).eq('id', x.id);
                    if (r.error)
                        return status(r.error.message);
                    await loadSchedule();
                };
                host.lastElementChild.querySelector('footer').append(b);
            }
        }
    }
    function renderWeekly() {
        const host = $('weekly-list');
        host.replaceChildren();
        for (const x of permittedRows(weeklySlots, 'timetable')) {
            displayEntry(host, (x.title || 'محاضرة') + ' — ' + x.group_code, `يوم ${x.day_of_week} | ${x.start_time || 'OFF'} — ${x.end_time || ''}`, () => {
                const f = $('weekly-form');
                f.reset();
                const fields = { id: x.id, title: x.title, group_code: x.group_code, day_of_week: x.day_of_week, slot_order: x.slot_order, slot_type: x.slot_type, start_time: x.start_time?.slice(0, 5), end_time: x.end_time?.slice(0, 5), location: x.location, university_id: x.university_id, department_id: x.academic_department_id, stage_id: x.academic_stage_id, shift: x.study_shift, subject_id: x.subject_id };
                for (const [k, v] of Object.entries(fields)) {
                    const input = f.elements.namedItem(k);
                    if (input)
                        input.value = v ?? '';
                }
                f.scrollIntoView({ behavior: 'smooth' });
            }, async () => {
                if (!can('timetable', scopeFromRow(x), 'delete'))
                    return status('ليس لديك إذن حذف الفترة');
                if (!confirm('حذف الفترة؟'))
                    return;
                const r = await db.from('weekly_schedule_slots').delete().eq('id', x.id);
                if (r.error)
                    return status(r.error.message);
                await loadSchedule();
            }, null, { edit: can('timetable', scopeFromRow(x), 'update'), delete: can('timetable', scopeFromRow(x), 'delete') });
        }
    }
    async function loadSchedule() { [scheduleEvents, weeklySlots] = await Promise.all([get('schedule_events'), get('weekly_schedule_slots')]); renderSchedules(); renderWeekly(); }
    $('schedule-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const f = e.currentTarget, o = readForm(f), id = o.id;
        try {
            const sc = scopePick(o), perm = o.event_type === 'assignment' ? 'assignments' : o.event_type === 'exam' ? 'exams' : 'timetable';
            if (!can(perm, sc, id ? 'update' : 'create'))
                throw Error('ليس لديك تفويض هذه العملية والنطاق.');
            const time = ISO(o.event_at);
            if (!time)
                throw Error('اختر تاريخ الموعد.');
            const conflicts = scheduleEvents.filter(x => x.id !== id && x.event_type === o.event_type && x.group_code === sc.group_code && x.academic_stage_id === sc.stage_id && x.study_shift === sc.shift && Math.abs(new Date(x.event_at).getTime() - new Date(time).getTime()) < 60 * 60 * 1000);
            if (conflicts.length && !confirm('تحذير: يوجد موعد من نفس النوع ومجموعة الطالب خلال ساعة. هل تريد الحفظ؟'))
                return;
            const vals = { title: o.title.trim(), event_type: o.event_type, event_at: time, location: o.location.trim(), description: o.description.trim(), subject_id: nullable(o.subject_id), group_code: sc.group_code, is_visible: f.elements.namedItem('is_visible').checked, university_id: sc.university_id, academic_department_id: sc.department_id, academic_stage_id: sc.stage_id, study_shift: sc.shift };
            if (!vals.title)
                throw Error('اكتب عنوان الموعد.');
            const r = id ? await db.from('schedule_events').update(vals).eq('id', id) : await db.from('schedule_events').insert(vals);
            if (r.error)
                throw r.error;
            f.reset();
            await loadSchedule();
            status('تم حفظ الموعد');
        }
        catch (err) {
            status('تعذر حفظ الموعد: ' + err.message);
        }
    });
    $('weekly-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const f = e.currentTarget, o = readForm(f), id = o.id;
        try {
            const sc = scopePick(o);
            if (!sc.group_code)
                throw Error('اسم المجموعة إلزامي.');
            if (!can('timetable', sc, id ? 'update' : 'create'))
                throw Error('ليس لديك إذن تحرير هذه المجموعة.');
            const lecture = o.slot_type === 'lecture', start = lecture ? o.start_time : null, end = lecture ? o.end_time : null;
            if (lecture && (!start || !end || end <= start))
                throw Error('المحاضرة تتطلب وقت بداية ونهاية، والنهاية بعد البداية.');
            const vals = { university_id: sc.university_id, academic_department_id: sc.department_id, academic_stage_id: sc.stage_id, study_shift: sc.shift, group_code: sc.group_code, day_of_week: Number(o.day_of_week), slot_order: Number(o.slot_order) || 1, slot_type: o.slot_type, start_time: start, end_time: end, subject_id: lecture ? nullable(o.subject_id) : null, title: o.title.trim(), location: lecture ? o.location.trim() : '', is_visible: true };
            const clash = weeklySlots.find(x => x.id !== id && x.slot_type === 'lecture' && lecture && x.day_of_week === vals.day_of_week && x.group_code === vals.group_code && x.academic_stage_id === vals.academic_stage_id && x.study_shift === vals.study_shift && x.start_time?.slice(0, 5) < end && start < x.end_time?.slice(0, 5));
            if (clash)
                throw Error('تداخل وقتي في جدول المجموعة. صحح الوقت أولًا.');
            const r = id ? await db.from('weekly_schedule_slots').update(vals).eq('id', id) : await db.from('weekly_schedule_slots').insert(vals);
            if (r.error)
                throw r.error;
            f.reset();
            await loadSchedule();
            status('تم حفظ فترة الجدول');
        }
        catch (err) {
            status('تعذر حفظ الفترة: ' + err.message);
        }
    });
    async function loadPromotions() {
        const host = $('promotion-list');
        host.replaceChildren();
        const r = await db.from('riwaq_promotion_batches').select('*').order('created_at', { ascending: false }).limit(30);
        if (r.error) {
            host.textContent = 'تعذر تحميل السجل: ' + r.error.message;
            return;
        }
        for (const batch of r.data || []) {
            const from = stages.find(s => s.id === batch.from_stage_id)?.name || '', to = stages.find(s => s.id === batch.to_stage_id)?.name || '';
            const row = el('article');
            row.className = 'entry';
            row.append(el('strong', `${from} ← ${to}`), el('small', fmt(batch.created_at)));
            if (!batch.undone_at) {
                const button = el('button', 'التراجع عن الترقية');
                button.onclick = async () => {
                    if (!confirm('التراجع عن ترقية هذه المجموعة من الطلاب؟'))
                        return;
                    const r = await db.rpc('riwaq_undo_promotion', { p_batch: batch.id });
                    if (r.error)
                        return status('تعذر التراجع: ' + r.error.message);
                    status('تم التراجع عن ' + r.data + ' طالب');
                    await loadPromotions();
                };
                row.append(button);
            }
            else
                row.append(el('small', 'تم التراجع'));
            host.append(row);
        }
    }
    $('promotion-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (!owner)
            return status('للمالك فقط');
        const o = readForm(e.currentTarget), from = stages.find(s => s.id === o.from_stage), to = stages.find(s => s.id === o.to_stage);
        if (!from || !to || from.department_id !== to.department_id || from.id === to.id)
            return status('يجب اختيار مرحلتين مختلفتين داخل القسم نفسه.');
        if (!confirm('ستُرقّى الحسابات المطابقة فقط، وسيُحفظ سجل للعودة. هل أخذت نسخة احتياطية وتريد المتابعة؟'))
            return;
        const r = await db.rpc('riwaq_promote_stage', { p_from: from.id, p_to: to.id });
        if (r.error)
            return status('تعذرت الترقية: ' + r.error.message);
        status('نتيجة الترقية: ' + JSON.stringify(r.data));
        await loadPromotions();
    });
    for (const b of document.querySelectorAll('[data-tab]'))
        b.addEventListener('click', () => {
            const n = b.dataset.tab;
            for (const v of ['posts', 'learning', 'schedule', 'media', 'rooms', 'roles', 'promotion'])
                $('studio-' + v).hidden = v !== n;
            document.querySelectorAll('[data-tab]').forEach(x => x.classList.toggle('active', x === b));
        });
    async function start() {
        if (!window.supabase || !cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY)
            throw Error('config.js غير مُعد.');
        db = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
        const a = await db.auth.getUser();
        if (!a.data?.user)
            throw Error('سجّل الدخول بحساب مسؤول أو مشرف أولًا.');
        const ownerRes = await db.rpc('riwaq_is_owner');
        if (ownerRes.error)
            throw Error('شغّل SQL v43 الخاص بالمالك أولًا: ' + ownerRes.error.message);
        owner = ownerRes.data === true;
        delegations = owner ? [] : (await db.from('riwaq_delegations').select('*').eq('user_id', a.data.user.id)).data || [];
        if (!owner && !delegations.some(x => x.enabled))
            throw Error('ليس لديك تفويض فعّال. اطلب من المالك إضافة الصلاحية.');
        $('studio-body').hidden = false;
        if (!owner) {
            const editing = { posts: ['events', 'announcements', 'exams'], learning: ['materials', 'notes'], schedule: ['timetable', 'assignments', 'exams'], rooms: ['rooms'] };
            for (const [tab, perms] of Object.entries(editing)) {
                const authorized = delegations.some(d => d.enabled && perms.includes(d.permission) && (d.can_create || d.can_update));
                for (const form of document.querySelectorAll('#studio-' + tab + ' form'))
                    form.hidden = !authorized;
            }
        }
        if (owner) {
            $('studio-owner-tab').hidden = false;
            $('studio-promotion-tab').hidden = true;
        }
        else {
            const permitted = { posts: ['events', 'announcements', 'exams'], learning: ['materials', 'notes'], schedule: ['timetable', 'assignments', 'exams'], rooms: ['rooms'] };
            for (const [tab, types] of Object.entries(permitted)) {
                const button = document.querySelector('[data-tab="' + tab + '"]');
                if (button)
                    button.hidden = !delegations.some(d => d.enabled && types.includes(d.permission) && (d.can_view || d.can_create || d.can_update || d.can_hide || d.can_delete));
            }
            document.querySelector('[data-tab="media"]').hidden = true;
            const active = [...document.querySelectorAll('[data-tab]')].find(b => !b.hidden);
            if (active)
                active.click();
        }
        ;
        const fetchOptional = async (table) => {
            try {
                return await get(table);
            }
            catch (e) {
                console.warn(e);
                return [];
            }
        };
        [universities, departments, stages] = await Promise.all([fetchOptional('riwaq_universities'), fetchOptional('academic_departments'), fetchOptional('academic_stages')]);
        paintScope();
        selectOptions('promotion-from', stages, 'اختر المرحلة');
        selectOptions('promotion-to', stages, 'اختر المرحلة');
        const jobs = [loadPosts(), loadRooms(), loadLearning(), loadSchedule()];
        if (owner) {
            jobs.push((async () => {
                if (!subjects.length)
                    subjects = await fetchOptional('subjects');
                if (!notes.length)
                    notes = await fetchOptional('notes');
                setCoverItems();
                const userRpc = await db.rpc('riwaq_owner_user_list');
                users = userRpc.error ? await fetchOptional('profiles') : (userRpc.data || []);
                const details = await fetchOptional('profiles');
                users = users.map(u => ({ ...u, ...(details.find(p => p.id === u.id) || {}) }));
                selectOptions('role-user', users.map(u => ({ id: u.id, name: [u.display_name, u.username ? '@' + u.username : '', u.job_title, u.email].filter(Boolean).join(' · ') })), 'اختر المستخدم');
                await loadRoles();
                await loadPromotions();
            })());
        }
        else {
            $('studio-media').innerHTML = '<p>إدارة صور الملفات من لوحة المالك حاليًا.</p>';
        }
        const results = await Promise.allSettled(jobs);
        const errors = results.filter(x => x.status === 'rejected').map(x => x.reason.message);
        window.dispatchEvent(new CustomEvent('riwaq-studio-ready', { detail: { owner, rooms, delegations } }));
        const requested = new URLSearchParams(location.search).get('tab');
        if (['rooms', 'roles', 'learning', 'schedule'].includes(requested)) {
            const tab = document.querySelector('[data-tab="' + requested + '"]');
            if (tab && (owner || !tab.hidden)) {
                tab.hidden = false;
                tab.click();
            }
        }
        status(errors.length ? 'بعض البيانات لم تُحمّل: ' + errors.join(' | ') : 'تم التحقق من الهوية وتحميل الأدوات المتاحة.');
    }
    start().catch(e => status('تعذر بدء الاستوديو: ' + e.message));
})();
