(() => {
    'use strict';
    const $ = id => document.getElementById(id), cfg = window.PORTAL_CONFIG || {};
    let db;
    const say = t => $('univ-status').textContent = t;
    async function refresh() {
        const r = await db.from('riwaq_universities').select('id,name,active,created_at').order('created_at');
        if (r.error)
            return say('تعذر تحميل الجامعات: ' + r.error.message);
        const host = $('univ-list');
        host.replaceChildren();
        for (const u of r.data || []) {
            const row = document.createElement('div');
            row.className = 'riwaq-university-row';
            const name = document.createElement('strong');
            name.textContent = u.name;
            const toggle = document.createElement('button');
            toggle.textContent = u.active ? 'تعطيل' : 'تفعيل';
            toggle.disabled = u.name === 'جامعة الشيخ الطوسي' && u.active;
            toggle.addEventListener('click', async () => {
                if (!confirm('هل تريد تغيير حالة هذه الجامعة؟'))
                    return;
                const result = await db.from('riwaq_universities').update({ active: !u.active }).eq('id', u.id);
                if (result.error)
                    say('تعذر التعديل: ' + result.error.message);
                else
                    await refresh();
            });
            row.append(name, toggle);
            host.append(row);
        }
        say('هذه الخيارات تظهر للطلاب عند أول تخصيص. لا يتم حذف بيانات الأقسام.');
    }
    async function start() {
        if (!window.supabase || !cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY)
            return say('config.js غير مهيأ.');
        db = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
        const auth = await db.auth.getUser();
        if (!auth.data?.user)
            return say('يجب تسجيل الدخول أولًا.');
        const owner = await db.rpc('riwaq_is_owner');
        if (owner.error || owner.data !== true)
            return say('حسابك ليس المالك المصرح له أو لم يتم تشغيل ملف SQL الاختياري.');
        $('univ-manager').hidden = false;
        $('univ-form').onsubmit = async (e) => {
            e.preventDefault();
            const name = $('univ-name').value.trim();
            if (name.length < 3)
                return;
            const result = await db.from('riwaq_universities').insert({ name });
            if (result.error)
                return say('تعذر الإضافة: ' + result.error.message);
            $('univ-form').reset();
            await refresh();
        };
        await refresh();
    }
    start().catch(e => say('تعذر فتح الإدارة: ' + e.message));
})();
