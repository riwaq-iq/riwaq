(() => {
    'use strict';
    const cfg = window.PORTAL_CONFIG || {};
    if (!('PushManager' in window) || !('serviceWorker' in navigator) || !window.supabase || !cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY)
        return;
    const drawer = document.querySelector('#tools-drawer .drawer-section:last-of-type');
    if (!drawer)
        return;
    const wrap = document.createElement('div');
    wrap.className = 'rv46-push-setting';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'drawer-action';
    button.textContent = '🔔 تفعيل إشعارات رِواق (اختياري)';
    const hint = document.createElement('small');
    hint.textContent = 'تصل إشعارات الهاتف فقط إذا فعّل المالك خدمة الإرسال وحصلت على موافقتك.';
    const kinds = document.createElement('div');
    kinds.className = 'rv46-push-categories';
    const labels = [['exam_alert', 'الامتحانات'], ['announcement', 'الإعلانات'], ['event', 'الأحداث'], ['old_exam', 'الأسئلة القديمة'], ['resource', 'المصادر']];
    let pref = [];
    try {
        pref = JSON.parse(localStorage.getItem('riwaq-notification-kinds') || '[]');
    }
    catch { }
    ;
    if (!pref.length)
        pref = labels.map(x => x[0]);
    for (const [id, name] of labels) {
        const l = document.createElement('label'), ch = document.createElement('input');
        ch.type = 'checkbox';
        ch.value = id;
        ch.checked = pref.includes(id);
        l.append(ch, document.createTextNode(' ' + name));
        kinds.append(l);
    }
    ;
    kinds.addEventListener('change', () => localStorage.setItem('riwaq-notification-kinds', JSON.stringify(Array.from(kinds.querySelectorAll('input:checked')).map(e => e.value))));
    wrap.append(button, kinds, hint);
    drawer.append(wrap);
    const decode = str => { const s = (str || '').replace(/-/g, '+').replace(/_/g, '/'), padding = '='.repeat((4 - s.length % 4) % 4); return Uint8Array.from(atob(s + padding), c => c.charCodeAt(0)); };
    button.onclick = async () => {
        button.disabled = true;
        try {
            if (!cfg.PUSH_VAPID_PUBLIC_KEY)
                throw Error('لم يفعّل المسؤول مفتاح الإشعارات بعد.');
            const db = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
            const auth = await db.auth.getUser();
            if (!auth.data?.user)
                throw Error('سجّل الدخول إلى حسابك أولًا.');
            const permission = await Notification.requestPermission();
            if (permission !== 'granted')
                throw Error('لم يتم منح إذن الإشعارات.');
            const reg = await navigator.serviceWorker.ready;
            let sub = await reg.pushManager.getSubscription();
            if (!sub)
                sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decode(cfg.PUSH_VAPID_PUBLIC_KEY) });
            const json = sub.toJSON(), prefs = JSON.parse(localStorage.getItem('riwaq-study-preferences') || '{}');
            const kindsSelected = Array.from(kinds.querySelectorAll('input:checked')).map(x => x.value);
            if (!kindsSelected.length)
                throw Error('اختر نوع إشعار واحدًا على الأقل.');
            const row = { notify_kinds: kindsSelected, user_id: auth.data.user.id, endpoint: sub.endpoint, p256dh: json.keys?.p256dh, auth_key: json.keys?.auth, department_id: prefs.department_id || null, stage_id: prefs.stage_id || null, shift: prefs.shift || null, group_code: prefs.group_code || null };
            if (!row.p256dh || !row.auth_key)
                throw Error('المتصفح لم يُنشئ مفاتيح الاشتراك');
            const exists = await db.from('riwaq_push_subscriptions').select('id').eq('endpoint', row.endpoint).maybeSingle();
            let result;
            if (exists.data)
                result = await db.from('riwaq_push_subscriptions').delete().eq('id', exists.data.id);
            if (result?.error)
                throw result.error;
            result = await db.from('riwaq_push_subscriptions').insert(row);
            if (result.error)
                throw result.error;
            hint.textContent = 'تم تسجيل هذا الجهاز للإشعارات. يمكن إلغاء الإذن من إعدادات المتصفح.';
            button.textContent = '✓ تم تسجيل الإشعارات';
        }
        catch (e) {
            hint.textContent = 'تعذر التفعيل: ' + e.message;
        }
        finally {
            button.disabled = false;
        }
    };
})();
