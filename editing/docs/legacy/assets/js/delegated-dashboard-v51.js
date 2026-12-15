(() => {
    'use strict';
    const names = { events: 'الأحداث والمصادر', announcements: 'الإعلانات', assignments: 'الواجبات', exams: 'الامتحانات', timetable: 'الجدول الأسبوعي', rooms: 'القاعات', materials: 'المواد الدراسية', notes: 'الملازم والملفات', review: 'مراجعة المحتوى', reports: 'بلاغات الطلاب' };
    const sections = { events: 'posts', announcements: 'posts', assignments: 'schedule', exams: 'schedule', timetable: 'schedule', rooms: 'rooms', materials: 'learning', notes: 'learning' };
    const actions = [['can_view', 'عرض'], ['can_create', 'إضافة'], ['can_update', 'تعديل'], ['can_hide', 'إخفاء/إظهار'], ['can_delete', 'حذف']];
    function el(tag, label) {
        const n = document.createElement(tag);
        if (label)
            n.textContent = label;
        return n;
    }
    function mount(grants) {
        const old = document.getElementById('riwaq-v51-delegated');
        old?.remove();
        const rows = (grants || []).filter(g => g.enabled && (g.can_view || g.can_create || g.can_update || g.can_hide || g.can_delete));
        const wrapper = el('main');
        wrapper.id = 'riwaq-v51-delegated';
        wrapper.className = 'rv51-supervisor';
        const head = el('header');
        head.className = 'rv51-head';
        head.append(el('h1', 'لوحة التحكم — الصلاحيات الممنوحة'), el('p', 'هذه هي لوحة إدارة رِواق للمشرف. ستظهر الأدوات المسموحة لك فقط. التحقق النهائي من الحفظ والحذف يتم في Supabase.'));
        const returnLink = el('a', 'العودة للموقع');
        returnLink.href = 'index.html';
        head.append(returnLink);
        wrapper.append(head);
        const nav = el('nav');
        nav.className = 'rv51-nav';
        nav.setAttribute('aria-label', 'أقسام المشرف');
        wrapper.append(nav);
        const work = el('section');
        work.className = 'rv51-work';
        const heading = el('h2', 'أدوات المشرف');
        const detail = el('p');
        detail.className = 'rv51-note';
        const frame = el('iframe');
        frame.title = 'أدوات إدارة النطاق الممنوح';
        frame.loading = 'eager';
        frame.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
        work.append(heading, detail, frame);
        wrapper.append(work);
        const groups = new Map();
        for (const row of rows) {
            const tab = sections[row.permission];
            if (!tab)
                continue;
            if (!groups.has(tab))
                groups.set(tab, []);
            groups.get(tab).push(row);
        }
        if (!groups.size) {
            wrapper.append(el('p', 'التفويض موجود، لكن لم تُجهّز أداة تحرير لهذا النوع بعد؛ لا تُتاح لك صلاحيات عامة بدلًا منه.'));
            document.body.append(wrapper);
            return;
        }
        let first = true;
        for (const [tab, list] of groups) {
            const b = el('button', ({ posts: 'الإعلانات والأحداث', schedule: 'الجداول والواجبات والامتحانات', learning: 'المواد والملازم', rooms: 'القاعات' })[tab]);
            b.type = 'button';
            b.addEventListener('click', () => {
                nav.querySelectorAll('button').forEach(x => x.classList.toggle('active', x === b));
                heading.textContent = b.textContent;
                const summary = list.map(g => names[g.permission] + ': ' + actions.filter(([k]) => g[k]).map(([, v]) => v).join('، ') + (g.group_code ? ' · المجموعة ' + g.group_code : '')).join(' | ');
                detail.textContent = 'صلاحياتك هنا: ' + summary + '. أي عملية خارج هذه الصلاحيات ستُرفض من قاعدة البيانات.';
                const target = 'riwaq-supervisor.html?tab=' + encodeURIComponent(tab);
                if (frame.getAttribute('src') !== target)
                    frame.src = target;
            });
            nav.append(b);
            if (first) {
                first = false;
                queueMicrotask(() => b.click());
            }
        }
        document.body.append(wrapper);
    }
    window.RiwaqDelegatedDashboard = { mount };
})();
