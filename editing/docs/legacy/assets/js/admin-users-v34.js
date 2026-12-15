(() => {
    'use strict';
    const cfg = window.PORTAL_CONFIG || {};
    let db;
    function linkCards() {
        const root = document.getElementById('admin-users');
        if (!root || !window.supabase)
            return;
        for (const row of root.querySelectorAll('.admin-row')) {
            if (row.querySelector('.riwaq-v34-detail'))
                continue;
            const email = row.querySelector('.user-email')?.textContent?.trim();
            if (!email)
                continue;
            const user = (window.RiwaqV34Users || []).find(u => u.email === email);
            if (!user)
                continue;
            const a = document.createElement('a');
            a.className = 'button button-secondary riwaq-v34-detail';
            a.href = 'student-detail.html?id=' + encodeURIComponent(user.id);
            a.textContent = 'تفاصيل الطالب';
            row.append(a);
        }
    }
    async function init() {
        if (!window.supabase || !cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY)
            return;
        db = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
        const user = (await db.auth.getUser()).data?.user;
        if (!user)
            return;
        const me = await db.rpc('riwaq_is_owner');
        if (me.error || me.data !== true)
            return;
        const [ur, dr] = await Promise.all([db.from('profiles').select('id,email,role,academic_department_id'), db.from('academic_departments').select('id,name')]);
        if (ur.error)
            return;
        window.RiwaqV34Users = ur.data || [];
        const root = document.getElementById('panel-users');
        if (root) {
            const summary = document.createElement('section');
            summary.className = 'v34-users-summary';
            summary.setAttribute('aria-label', 'إحصاءات الحسابات حسب القسم');
            const grouped = new Map((dr.data || []).map(x => [x.id, { name: x.name, count: 0 }]));
            let other = 0;
            for (const u of ur.data || []) {
                if (u.role === 'admin')
                    continue;
                const item = grouped.get(u.academic_department_id);
                if (item)
                    item.count++;
                else
                    other++;
            }
            const total = document.createElement('p');
            total.textContent = 'عدد حسابات الطلاب المسجّلة: ' + (ur.data || []).filter(x => x.role !== 'admin').length;
            summary.append(total);
            for (const g of grouped.values()) {
                const item = document.createElement('span');
                item.className = 'v34-count';
                item.textContent = g.name + ': ' + g.count;
                summary.append(item);
            }
            if (other) {
                const item = document.createElement('span');
                item.className = 'v34-count';
                item.textContent = 'غير محدد القسم: ' + other;
                summary.append(item);
            }
            const list = document.getElementById('admin-users');
            root.insertBefore(summary, list);
            const obs = new MutationObserver(linkCards);
            obs.observe(list, { childList: true });
            linkCards();
        }
    }
    if (document.readyState === 'loading')
        document.addEventListener('DOMContentLoaded', init, { once: true });
    else
        init();
})();
