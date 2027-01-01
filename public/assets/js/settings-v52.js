(() => {
  'use strict';
  const cfg = window.PORTAL_CONFIG || {};
  const $ = (id) => document.getElementById(id) || document.createElement('div'); // صفحتا الحساب والإعدادات تتقاسمان هذا الملف
  const kindsKey = 'riwaq-notification-kinds';
  const defaultKinds = [
    'notice',
    'announcement',
    'exam_alert',
    'assignment',
    'event',
    'old_exam',
    'resource',
  ];
  const labels = {
    unsupported: 'متصفحك أو طريقة فتح الموقع لا تدعم إشعارات الويب.',
    insecure: 'افتح رِواق عبر HTTPS أو localhost؛ إشعارات الهاتف لا تعمل عبر HTTP العادي.',
    missing: 'إشعارات الهاتف غير متاحة حاليًا. تقدر تشوف إشعاراتك من الجرس داخل رِواق.',
    denied: 'المتصفح منع الإشعارات. غيّر الإذن من إعدادات المتصفح.',
    login: 'تحتاج تسجيل الدخول لحفظ اشتراك الهاتف ومزامنة تفضيلاتك.',
  };
  const db = window.RiwaqDb.get();
  let user = null;
  window.RiwaqSettingsClient = db;

  function status(text) {
    $('rv52-push-status').textContent = text;
  }
  function checked() {
    return [...document.querySelectorAll('.rv52-kinds input:checked')].map((x) => x.value);
  }
  function loadLocal() {
    let selected = defaultKinds;
    try {
      const v = JSON.parse(localStorage.getItem(kindsKey) || 'null');
      if (Array.isArray(v)) selected = v.filter((x) => defaultKinds.includes(x));
    } catch {}
    for (const e of document.querySelectorAll('.rv52-kinds input'))
      e.checked = selected.includes(e.value);
  }
  function saveLocal() {
    try {
      localStorage.setItem(kindsKey, JSON.stringify(checked()));
    } catch {}
  }
  function decode(str) {
    const s = String(str || '')
      .replace(/-/g, '+')
      .replace(/_/g, '/');
    return Uint8Array.from(atob(s + '='.repeat((4 - (s.length % 4)) % 4)), (x) => x.charCodeAt(0));
  }
  // حالة هذا الجهاز تُقرأ من المتصفح ومن اشتراك الحساب في القاعدة.
  let state = 'checking';
  let busy = false;
  let checking = null;
  let registration = null;
  let subscription = null;

  function applicationKey() {
    try {
      const key = decode(cfg.PUSH_VAPID_PUBLIC_KEY?.trim());
      return key.length === 65 && key[0] === 4 ? key : null;
    } catch {
      return null;
    }
  }

  function paint(next, message) {
    state = next;
    const badge = $('rv52-push-state');
    badge.dataset.state = next;
    badge.textContent = {
      checking: 'جارٍ التحقق',
      active: 'مفعّلة',
      inactive: 'غير مفعّلة',
      recover: 'يحتاج إكمال التفعيل',
      unavailable: 'غير متاحة',
      login: 'يلزم الدخول',
      denied: 'الإذن محظور',
      error: 'تعذّر التحقق',
    }[next];
    const enableButton = $('rv52-push-enable');
    const disableButton = $('rv52-push-disable');
    enableButton.hidden = !['inactive', 'recover', 'error'].includes(next);
    enableButton.textContent =
      next === 'recover'
        ? 'إكمال التفعيل'
        : next === 'error'
          ? 'إعادة التحقق'
          : 'تفعيل إشعارات الهاتف';
    disableButton.hidden = next !== 'active';
    $('rv52-push-controls').hidden = enableButton.hidden && disableButton.hidden;
    $('rv52-push-preferences').hidden = !user || !['active', 'inactive', 'recover'].includes(next);
    enableButton.disabled = disableButton.disabled = busy;
    $('rv52-prefs-save').disabled = busy;
    if (message !== undefined) status(message);
  }

  function unavailable() {
    if (!window.isSecureContext) return ['unavailable', labels.insecure];
    if (/iPhone|iPad|iPod/.test(navigator.userAgent) &&
        !navigator.standalone && !matchMedia('(display-mode: standalone)').matches)
      return ['unavailable', 'أضف رِواق إلى الشاشة الرئيسية وافتحه من أيقونته لتفعيل إشعارات الهاتف.'];
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window))
      return ['unavailable', labels.unsupported];
    if (!applicationKey() || !db) return ['unavailable', labels.missing];
    if (!user) return ['login', labels.login];
    if (Notification.permission === 'denied') return ['denied', labels.denied];
    return null;
  }

  async function bounded(promise) {
    let timer;
    try {
      return await Promise.race([
        promise,
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(Error('انتهت مهلة الاتصال. حاول مجددًا.')), 15000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function getSub() {
    try {
      if (!registration?.active) {
        const worker = await bounded(navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }));
        registration = worker.active ? worker : await bounded(navigator.serviceWorker.ready);
      }
      subscription = await bounded(registration.pushManager.getSubscription());
      return subscription;
    } catch {
      throw Error('تعذّر تجهيز خدمة الإشعارات في المتصفح. أعد فتح رِواق واضغط إعادة التحقق.');
    }
  }

  function usesKey(sub, key) {
    const previousKey = sub.options?.applicationServerKey;
    if (!previousKey) return true;
    const previous = new Uint8Array(previousKey);
    return previous.length === key.length && previous.every((byte, i) => byte === key[i]);
  }

  async function check() {
    const issue = unavailable();
    if (issue) {
      paint(...issue);
      return;
    }
    const sub = await getSub();
    if (!sub) {
      paint('inactive', 'فعّل الإشعارات حتى تصلك على هذا الجهاز.');
      return;
    }
    if (!usesKey(sub, applicationKey())) {
      paint('recover', 'تغيّر مفتاح الإشعارات. اضغط إكمال التفعيل لتجديد الاشتراك.');
      return;
    }
    const response = await bounded(
      db
        .from('riwaq_push_subscriptions')
        .select('id')
        .eq('endpoint', sub.endpoint)
        .eq('user_id', user.id)
        .maybeSingle(),
    );
    if (response.error) throw Error('تعذّر التحقق من اشتراك الجهاز في رِواق. أعد التحقق للمحاولة مجددًا.');
    paint(
      response.data ? 'active' : 'recover',
      response.data
        ? 'هذا الجهاز مسجّل لاستقبال إشعارات رِواق.'
        : 'اشتراك المتصفح موجود. أكمل ربطه بحسابك.',
    );
  }

  async function refresh() {
    if (busy) return;
    if (checking) return checking;
    checking = check()
      .catch((error) => paint('error', error.message))
      .finally(() => {
        checking = null;
      });
    return checking;
  }

  async function savePreferences() {
    saveLocal();
    if (!user || !db) throw Error(labels.login);
    const response = await bounded(
      db.rpc('riwaq_save_notification_preferences_v56', { p_kinds: checked() }),
    );
    if (response.error)
      throw Error('تعذّر حفظ أنواع الإشعارات. تحقّق من الاتصال وترقية قاعدة البيانات.');
  }

  async function enable() {
    const issue = unavailable();
    if (issue) throw Error(issue[1]);
    if (!checked().length) throw Error('اختر نوع إشعار واحدًا على الأقل.');
    const key = applicationKey();
    if (!registration?.active) throw Error('خدمة الإشعارات غير جاهزة بعد. اضغط إعادة التحقق.');
    if (subscription && !usesKey(subscription, key)) {
      if (!(await bounded(subscription.unsubscribe())))
        throw Error('تعذّر تجديد اشتراك المتصفح. حاول مرة أخرى.');
      throw Error('أُزيل الاشتراك القديم. اضغط تفعيل إشعارات الهاتف مرة أخرى.');
    }
    let sub = subscription;
    if (!sub) {
      // اطلب الإذن صراحةً أثناء ضغطة المستخدم قبل استدعاء PushManager.
      // بعض المتصفحات لا تُظهر نافذة الإذن تلقائيًا من subscribe().
      if (Notification.permission === 'default') {
        const permission = await bounded(Notification.requestPermission());
        if (permission !== 'granted') {
          if (permission === 'denied') throw Error(labels.denied);
          throw Error('لم تمنح إذن الإشعارات. اضغط تفعيل واختر سماح حتى ينشأ الاشتراك.');
        }
      }
      try {
        // تأكد من أن العامل النشط تابع لنطاق رواق قبل إنشاء الاشتراك.
        await bounded(registration.update());
        if (!registration.active) registration = await bounded(navigator.serviceWorker.ready);
        sub = await bounded(registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: key,
        }));
      } catch (error) {
        if (Notification.permission === 'denied') throw Error(labels.denied);
        const name = String(error?.name || 'UnknownError');
        const detail = String(error?.message || '').replace(/[\r\n\t]+/g, ' ').slice(0, 180);
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError')
          throw Error('رفض المتصفح إنشاء الاشتراك. تأكد أن إذن الإشعارات مسموح لهذا الموقع، ثم أعد المحاولة. (' + name + ')');
        if (name === 'InvalidAccessError' || name === 'InvalidCharacterError' || name === 'TypeError')
          throw Error('مفتاح VAPID العام في إعدادات رواق غير مقبول من المتصفح. راجع تطابقه مع المفتاح الخاص في Supabase. (' + name + ')');
        throw Error('فشل مزوّد إشعارات المتصفح. رمز التشخيص: ' + name + (detail ? ' — ' + detail : '') + '؛ افتح رواق من المتصفح نفسه وتأكد من عدم حجب خدمة Push.');
      }
    }
    const keys = sub.toJSON().keys;
    if (!keys?.p256dh || !keys.auth) throw Error('تعذّر إعداد اشتراك المتصفح.');
    const response = await bounded(
      db.from('riwaq_push_subscriptions').upsert(
        {
          user_id: user.id,
          endpoint: sub.endpoint,
          p256dh: keys.p256dh,
          auth_key: keys.auth,
          notify_kinds: checked(),
        },
        { onConflict: 'endpoint' },
      ),
    );
    if (response.error) throw Error('تعذّر ربط الجهاز بحسابك. اضغط إكمال التفعيل للمحاولة مجددًا.');
    try {
      await savePreferences();
    } catch {
      return 'تفعّل اشتراك هذا الجهاز. تعذّرت مزامنة تفضيلات أنواع الإشعارات.';
    }
  }

  async function disable() {
    const sub = await getSub();
    if (!sub) return;
    if (!user || !db) throw Error(labels.login);
    const response = await bounded(
      db
        .from('riwaq_push_subscriptions')
        .delete()
        .eq('endpoint', sub.endpoint)
        .eq('user_id', user.id),
    );
    if (response.error) throw Error('تعذّر إيقاف الاشتراك. حاول مجددًا.');
    if (!(await bounded(sub.unsubscribe()))) throw Error('تعذّر إلغاء الاشتراك من المتصفح.');
  }

  async function run(action, success) {
    if (busy) return;
    busy = true;
    paint(state, 'جارٍ تنفيذ الطلب…');
    let problem;
    let feedback;
    try {
      feedback = await action();
    } catch (error) {
      problem = /[؀-ۿ]/.test(error.message || '')
        ? error.message
        : 'تعذّر إكمال طلب الإشعارات. أعد التحقق من حالة الجهاز.';
    } finally {
      busy = false;
      try {
        await check();
      } catch {
        paint('error');
      }
      status(problem || feedback || (state === 'error'
        ? 'انتهى الطلب، وتعذّر التأكد من حالة الجهاز. اضغط إعادة التحقق.'
        : success));
      paint(state);
    }
  }

  async function init() {
    const themeButtons = [...document.querySelectorAll('[data-rv52-theme]')];
    function setTheme(theme) {
      themeButtons.forEach((button) => {
        button.setAttribute('aria-pressed', String(theme === button.dataset.rv52Theme));
      });
    }
    setTheme(window.RiwaqTheme.get());
    for (const button of themeButtons) {
      button.addEventListener('click', () => {
        const theme = button.dataset.rv52Theme;
        window.RiwaqTheme.set(theme);
        setTheme(theme);
      });
    }

    const passwordForm = $('rv52-password-form');
    if (location.hash === '#password-reset' || /(?:^#|&)type=recovery(?:&|$)/.test(location.hash)) {
      passwordForm.hidden = false;
    }
    db?.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') passwordForm.hidden = false;
    });

    // إظهار قسم واحد مع الاحتفاظ بروابطه المباشرة.
    const sections = ['account', 'study', 'notifications', 'appearance'].filter((k) => document.getElementById(k)).filter((k) => !(k === 'study' && ['riwaq-owner-hint', 'riwaq-teacher-hint'].some((h) => { try { return localStorage.getItem(h) === '1'; } catch { return false; } }))); // الحساب صار صفحة مستقلة؛ والإدارة/التدريسيون بلا مسار دراسي
    function selectSection() {
      const selected = sections.includes(location.hash.slice(1))
        ? location.hash.slice(1)
        : sections[0];
      for (const key of sections) $(key).hidden = key !== selected;
      document.querySelectorAll('.settings-nav a').forEach((link) => {
        if (link.hash === '#' + selected) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
      });
    }
    window.addEventListener('hashchange', selectSection);
    selectSection();
    $('rv52-ios-tip').hidden = !/iPhone|iPad|iPod/.test(navigator.userAgent);
    $('rv52-push-enable').onclick = () =>
      state === 'error' ? refresh() : run(enable, 'تم تفعيل إشعارات الهاتف على هذا الجهاز.');
    $('rv52-push-disable').onclick = () => run(disable, 'تم إيقاف إشعارات الهاتف على هذا الجهاز.');
    $('rv52-prefs-save').onclick = () => run(savePreferences, 'حُفظت أنواع الإشعارات.');
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) void refresh();
    });

    loadLocal();
    let study = null;
    try {
      study = JSON.parse(localStorage.getItem('riwaq-study-preferences') || 'null');
    } catch {}
    $('rv52-study-summary').textContent = study
      ? [
          study.university_name,
          study.department_name,
          study.stage_name,
          study.shift === 'morning' ? 'صباحي' : 'مسائي',
          study.group_code ? 'المجموعة ' + study.group_code : '',
        ]
          .filter(Boolean)
          .join(' · ')
      : 'لم تختر مسارك الدراسي بعد.';
    try {
      if (db) {
        const r = await db.auth.getUser();
        user = r.data?.user || null;
        if (user) {
          const r2 = await db
            .from('riwaq_notification_preferences')
            .select('kinds')
            .eq('user_id', user.id)
            .maybeSingle();
          if (r2.data && Array.isArray(r2.data.kinds)) {
            localStorage.setItem(kindsKey, JSON.stringify(r2.data.kinds));
            loadLocal();
          } else if (r2.error)
            window.RiwaqDebug?.warn('Notification preference sync unavailable:', r2.error.message);
        }
      }
    } catch {
      paint('error', 'تعذّر الاتصال بحسابك. أعد فتح الصفحة للمحاولة مجددًا.');
    }
    $('rv52-password').onclick = async () => {
      const t = $('rv52-account-status');
      if (!user?.email || !db) {
        t.textContent = 'سجّل الدخول أولًا لطلب تغيير كلمة المرور.';
        return;
      }
      const r = await db.auth.resetPasswordForEmail(user.email, {
        redirectTo: new URL('settings.html#password-reset', location.href).href,
      });
      t.textContent = r.error
        ? 'تعذر إرسال البريد: ' + r.error.message
        : 'تم طلب إرسال رسالة تغيير كلمة المرور إلى بريد حسابك. تأكد من إعداد Redirect URLs في Supabase.';
    };
    passwordForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const first = $('rv52-new-password').value,
        again = $('rv52-confirm-password').value,
        field = $('rv52-account-status');
      if (first.length < 8 || first !== again) {
        field.textContent = 'أدخل كلمة مرور من 8 أحرف على الأقل ومتطابقة في الحقلين.';
        return;
      }
      if (!db) {
        field.textContent = 'إعداد الاتصال غير موجود.';
        return;
      }
      const updated = await db.auth.updateUser({ password: first });
      field.textContent = updated.error
        ? 'تعذر التحديث: ' + updated.error.message
        : 'تم تغيير كلمة المرور بنجاح.';
      if (!updated.error) {
        passwordForm.reset();
        passwordForm.hidden = true;
        history.replaceState(null, '', location.pathname);
      }
    });
    await refresh();
  }
  init().catch((e) => status('تعذر تحميل الإعدادات: ' + e.message));
})();
