(() => {
    'use strict';
    const labels = { events: 'الأحداث والمصادر', announcements: 'الإعلانات', assignments: 'الواجبات', exams: 'الامتحانات', timetable: 'الجدول الأسبوعي', rooms: 'القاعات', materials: 'المواد الدراسية', notes: 'الملازم والملفات', review: 'مراجعة المحتوى', reports: 'بلاغات الطلاب' };
    const matrix = document.getElementById('permission-matrix');
    if (matrix)
        for (const [perm, name] of Object.entries(labels)) {
            const row = document.createElement('div');
            row.className = 'permission-row';
            row.dataset.grantPermission = perm;
            const title = document.createElement('span');
            title.className = 'permission-name';
            title.textContent = name;
            row.append(title);
            for (const [action, text] of [['view', 'عرض'], ['create', 'إضافة'], ['update', 'تعديل'], ['hide', 'إظهار/إخفاء'], ['delete', 'حذف']]) {
                const label = document.createElement('label'), input = document.createElement('input');
                input.type = 'checkbox';
                input.dataset.action = action;
                if (action === 'view')
                    input.checked = true;
                label.append(input, document.createTextNode(text));
                row.append(label);
            }
            matrix.append(row);
        }
    const f = document.getElementById('post-form'), p = document.getElementById('button-preview');
    const update = () => {
        if (!f || !p)
            return;
        const shape = f.elements.namedItem('button_shape')?.value || 'rounded';
        const style = f.elements.namedItem('button_style')?.value || 'primary';
        p.className = 'rv46-link ' + style + ' ' + shape;
        p.textContent = (f.elements.namedItem('link_icon')?.value || '↗') + ' ' + (f.elements.namedItem('link_label')?.value || 'عرض التفاصيل');
    };
    if (f) {
        f.addEventListener('input', update);
        f.addEventListener('change', update);
        new MutationObserver(update).observe(f.elements.namedItem('id'), { attributes: true, attributeFilter: ['value'] });
        update();
    }
    // room selector supports existing rooms, including older values
    const roomSelect = document.getElementById('weekly-room-choice'), roomText = document.getElementById('weekly-room-text');
    const toggle = () => {
        if (!roomSelect || !roomText)
            return;
        roomText.hidden = roomSelect.value !== '__custom';
        if (roomSelect.value !== '__custom')
            roomText.value = roomSelect.value;
    };
    if (roomSelect) {
        roomSelect.addEventListener('change', toggle);
        window.addEventListener('riwaq-studio-ready', e => {
            const saved = roomText.value;
            const rooms = e.detail.rooms || [];
            roomSelect.replaceChildren(new Option('غير محددة', ''));
            for (const room of rooms.filter(r => r.active !== false))
                roomSelect.add(new Option(room.name, room.name));
            roomSelect.add(new Option('كتابة قاعة أخرى', '__custom'));
            roomSelect.value = rooms.some(r => r.name === saved) ? saved : saved ? '__custom' : '';
            toggle();
        });
        window.addEventListener('riwaq-rooms-updated', () => location.reload());
    }
    const ownerForm = document.getElementById('owner-create-user');
    if (ownerForm)
        ownerForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const output = document.getElementById('owner-create-result');
            output.textContent = 'جارٍ التحقق...';
            const f = e.currentTarget, values = Object.fromEntries(new FormData(f).entries());
            try {
                const cfg = window.PORTAL_CONFIG;
                if (!cfg?.SUPABASE_URL || !cfg?.SUPABASE_ANON_KEY)
                    throw Error('ملف config.js غير جاهز');
                const client = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
                const result = await client.functions.invoke('riwaq-create-supervisor', { body: values });
                if (result.error) {
                    const context = await result.error.context?.json?.().catch(() => null);
                    throw Error(context?.error || result.error.message);
                }
                output.textContent = 'تم إنشاء الحساب باسم ' + (result.data.display_name || '') + '. حدّث الصفحة ليظهر المستخدم بقائمة التفويضات، ثم حدّد الأذونات.';
                f.reset();
            }
            catch (error) {
                output.textContent = 'تعذر إنشاء الحساب: ' + error.message + ' — تأكد من نشر Edge Function وتحديث SQL v49';
            }
        });
})();
