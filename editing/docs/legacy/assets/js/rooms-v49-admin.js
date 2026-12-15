(() => {
    'use strict';
    let rooms = [], ready = false;
    const selector = '.weekly-slot-card .weekly-room';
    function refresh() {
        if (!ready)
            return;
        for (const select of document.querySelectorAll(selector)) {
            const prior = select.value;
            const other = select.closest('label')?.querySelector('.weekly-room-other');
            const free = other && !other.hidden ? other.value : '';
            const chosen = prior === 'other' ? free : prior;
            select.replaceChildren(new Option('غير محددة', ''));
            const selectedDepartment = document.querySelector('#weekly-department-filter')?.value || document.querySelector('#admin-department-select')?.value || '';
            const available = rooms.filter(r => r.active !== false && (!selectedDepartment || selectedDepartment === 'all' || !r.department_id || r.department_id === selectedDepartment));
            const names = [...new Set(available.map(r => r.name).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ar'));
            for (const n of names)
                select.add(new Option(n, n));
            select.add(new Option('كتابة قاعة أخرى', 'other'));
            if (chosen && names.includes(chosen)) {
                select.value = chosen;
                if (other) {
                    other.hidden = true;
                    other.value = '';
                }
            }
            else if (chosen) {
                select.value = 'other';
                if (other) {
                    other.hidden = false;
                    other.value = chosen;
                }
            }
            else
                select.value = '';
        }
    }
    async function init() {
        const cfg = window.PORTAL_CONFIG;
        if (!window.supabase || !cfg?.SUPABASE_URL || !cfg?.SUPABASE_ANON_KEY)
            return;
        try {
            const db = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
            const r = await db.from('riwaq_rooms').select('name,active,department_id,university_id').eq('active', true);
            if (r.error)
                throw r.error;
            rooms = r.data || [];
            ready = true;
            refresh();
            new MutationObserver((changes) => {
                if (changes.some(x => [...x.addedNodes].some(n => n.nodeType === 1 && (n.matches?.('.weekly-slot-card') || n.querySelector?.('.weekly-slot-card')))))
                    refresh();
            }).observe(document.body, { childList: true, subtree: true });
        }
        catch (e) {
            console.warn('قائمة القاعات غير متاحة:', e.message);
        }
    }
    if (document.readyState === 'loading')
        document.addEventListener('DOMContentLoaded', init);
    else
        init();
})();
