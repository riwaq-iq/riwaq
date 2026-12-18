(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  let db = null,
    deps = [],
    stages = [],
    groups = [],
    university = null,
    authMode = null,
    pendingUser = null;
  const key = 'riwaq-study-preferences';
  let submitting = false;
  let edited = false;
  let step = 0;
  let signup = null;
  const initialPrefs = readLocalPrefs();
  const firstSetup = !initialPrefs?.department_id;
  const panes = [...document.querySelectorAll('[data-study-pane]')];
  const markers = [...document.querySelectorAll('[data-study-step]')];
  let wizardSteps = [0, 1, 2];
  const finalButton = $('study-continue');

  function setStep(index, focus = true) {
    step = index;
    panes.forEach((pane, i) => { pane.hidden = i !== index; });
    markers.forEach((marker, i) => {
      marker.classList.toggle('is-done', i < index);
      if (i === index) marker.setAttribute('aria-current', 'step');
      else marker.removeAttribute('aria-current');
    });
    finalButton.textContent = index !== wizardSteps.at(-1) ? 'التالي' : signup
      ? 'حفظ المسار وإنشاء الحساب' : 'حفظ مساري والدخول';
    $('study-back').hidden = index === wizardSteps[0] && Boolean(pendingUser || !firstSetup);
    if (focus) panes[index].querySelector('h2').focus({ preventScroll:true });
    message('');
  }

  function openWizard(focus = true) {
    $('study-access').hidden = true;
    $('study-wizard').hidden = false;
    setStep(wizardSteps[0],focus);
  }

  function openAccess() {
    authMode = null;
    signup = null;
    wizardSteps = [0, 1, 2];
    for (const field of document.querySelectorAll('[data-study-restored]')) {
      field.hidden = false;
      field.removeAttribute('data-study-restored');
    }
    $('study-password').value = '';
    $('study-wizard').hidden = true;
    $('study-access').hidden = false;
    $('study-access-actions').hidden = false;
    $('study-auth-form').hidden = true;
    $('study-access-title').textContent = 'كيف تحب تبدأ؟';
    $('study-access-hint').hidden = false;
    $('study-access-title').focus({preventScroll:true});
    message('');
  }

  function validateStep() {
    if (step === 0 && !$('study-name').value.trim()) {
      $('study-name').focus();
      message('اكتب اسمك للمتابعة.');
      return false;
    }
    if (step === 1 && !($('study-department').value && $('study-stage').value)) {
      ($('study-department').value ? $('study-stage') : $('study-department')).focus();
      message('اختر القسم والمرحلة الدراسية.');
      return false;
    }
    return true;
  }

  $('study-back').onclick = () => {
    const previous = wizardSteps[wizardSteps.indexOf(step) - 1];
    if (previous === undefined) openAccess();
    else setStep(previous);
  };
  $('study-guest').onclick = () => { signup = null; openWizard(); };
  db = window.RiwaqDb.get();
  const accountReady = db
    ? db.auth.getUser().then(({ data }) => data?.user || null).catch(() => null)
    : Promise.resolve(null);
  const retryButton = $('study-retry');
  const message = (text, retry = null) => {
    $('study-message').textContent = text;
    retryButton.hidden = !retry;
    retryButton.onclick = retry ? () => {
      message('جارٍ تحميل المسار الدراسي…');
      retry();
    } : null;
  };
  const UNIVERSITY = 'جامعة الشيخ الطوسي';
  // قاطع حلقات التحويل: لا أكثر من 3 تحويلات خلال 15 ثانية.
  function allowRedirect() {
    try {
      const now = Date.now();
      const log = JSON.parse(sessionStorage.getItem('riwaq-setup-redirects') || '[]').filter((t) => now - t < 15000);
      if (log.length >= 3) return false;
      log.push(now); sessionStorage.setItem('riwaq-setup-redirects', JSON.stringify(log));
    } catch {}
    return true;
  }
  function returnToRiwaq(prefs, { welcome = false, intro = false, fromSetup = false } = {}) {
    const home = new URL('index.html', location.href);
    const allowed = [
      'index.html',
      'reader.html',
      'attendance.html',
      'course-work.html',
      'my-study.html',
      'student-tools.html',
      'study-campus.html',
      'attachments.html',
      'profile.html',
      'settings.html',
    ];
    const current = new URL(location.href);
    let target = home;
    try {
      const requested = new URL(current.searchParams.get('return') || home.href, home);
      const page = allowed.find((file) => requested.pathname === new URL(file, home).pathname);
      if ((!fromSetup || ['attendance.html','course-work.html'].includes(page)) && requested.origin === home.origin && page) {
        target = new URL(page, home);
        for (const [key, value] of requested.searchParams) {
          if (
            !['preview', 'return', 'code', 'error', 'change', 'access_token', 'refresh_token'].includes(key)
          )
            target.searchParams.append(key, value);
        }
        if (/^#[a-z0-9-]+$/i.test(requested.hash)) target.hash = requested.hash;
      }
    } catch {}
    if (welcome) window.RiwaqWelcome?.queue(prefs.name);
    if (intro && target.pathname === home.pathname)
      window.RiwaqGuide?.queue('intro');
    if (!allowRedirect()) { message('تم إيقاف التحويل التلقائي لحماية الصفحة من التكرار.'); return; }
    location.replace(target.href);
  }
  function fill(id, items, placeholder, label = 'name') {
    const s = $(id);
    s.replaceChildren(
      new Option(placeholder, ''),
      ...items.map((x) => new Option(x[label] || x.name, x.id)),
    );
    s.disabled = !items.length;
  }
  function refreshDepartments() {
    const uni = university?.id;
    fill(
      'study-department',
      deps.filter((x) => x.active !== false && (!x.university_id || x.university_id === uni)),
      'اختر القسم',
    );
    refreshStages();
  }
  function refreshStages() {
    fill(
      'study-stage',
      stages.filter((x) => x.active !== false && x.department_id === $('study-department').value),
      'اختر المرحلة',
    );
    refreshGroups();
  }
  function refreshGroups() {
    fill(
      'study-group',
      groups.filter(
        (x) =>
          x.active !== false &&
          x.stage_id === $('study-stage').value &&
          x.shift === $('study-shift').value,
      ),
      'اختر المجموعة',
      'code',
    );
  }
  $('study-department').addEventListener('change', refreshStages);
  $('study-stage').addEventListener('change', refreshGroups);
  $('study-shift').addEventListener('change', refreshGroups);
  function prefsFromForm() {
    let d = deps.find((x) => x.id === $('study-department').value),
      s = stages.find((x) => x.id === $('study-stage').value),
      g = groups.find((x) => x.id === $('study-group').value),
      name = $('study-name').value.trim();
    if (
      !name ||
      !d ||
      !s ||
      !g ||
      (d.university_id && d.university_id !== university?.id) ||
      s.department_id !== d.id ||
      g.stage_id !== s.id ||
      g.shift !== $('study-shift').value
    ) {
      message('أكمل الاسم والقسم والمرحلة والدوام والمجموعة بشكل صحيح.');
      return null;
    }
    return {
      university_id: d.university_id || university?.id || null,
      university_name: UNIVERSITY,
      name,
      department_id: d.id,
      department_name: d.name,
      stage_id: s.id,
      stage_name: s.name,
      shift: g.shift,
      group_id: g.id,
      group_code: g.code,
      saved_at: new Date().toISOString(),
    };
  }
  function persist(p) {
    localStorage.setItem(key, JSON.stringify(p));
    if (p.group_code) localStorage.setItem('riwaq-student-group', p.group_code);
  }
  function readLocalPrefs() {
    try {
      return JSON.parse(localStorage.getItem(key) || 'null');
    } catch {
      return null;
    }
  }

  async function completed(p, user, eligible) {
    let showScene = false;
    if (eligible && user) showScene = await accountWelcome(true);
    else if (eligible) {
      try {
        const key = 'riwaq-welcome-seen-v72';
        showScene = !localStorage.getItem(key);
        if (showScene) localStorage.setItem(key, '1');
      } catch { showScene = true; }
    }
    returnToRiwaq(p, {welcome: showScene, intro: showScene, fromSetup: firstSetup || showScene});
  }
  function fillFrom(p) {
    if (!p) return;
    $('study-name').value = p.name || '';
    refreshDepartments();
    $('study-department').value = p.department_id || '';
    refreshStages();
    $('study-stage').value = p.stage_id || '';
    $('study-shift').value = p.shift || 'morning';
    refreshGroups();
    $('study-group').value = p.group_id || '';
  }
  function toProfile(p) {
    return {
      university_id: p.university_id || null,
      academic_department_id: p.department_id,
      academic_stage_id: p.stage_id,
      academic_group_id: p.group_id,
      study_shift: p.shift,
      display_name: p.name,
    };
  }
  async function syncProfile(user, p) {
    if (!db || !user || !p) return false;
    const r = await db.from('profiles').update(toProfile(p)).eq('id', user.id).select('id').maybeSingle();
    if (r.error || !r.data) {
      window.RiwaqDebug?.warn('Unable to sync preferences', r.error);
      return false;
    }
    return true;
  }
  async function accountWelcome(claim) {
    try {
      const { data, error } = await db.rpc('riwaq_first_welcome_v72', { p_claim: claim });
      return !error && data === true;
    } catch {
      return false;
    }
  }

  async function getAccountPrefs(user) {
    const { data, error } = await db.from('profiles')
      .select('display_name,university_id,academic_department_id,academic_stage_id,academic_group_id,study_shift')
      .eq('id', user.id).maybeSingle();
    if (error || !data) throw Error('تعذّر قراءة ملف الحساب.');
    const d = deps.find((item) => item.id === data.academic_department_id &&
      (!item.university_id || item.university_id === university.id));
    const s = d && stages.find((item) => item.id === data.academic_stage_id && item.department_id === d.id);
    const shift = ['morning', 'evening'].includes(data.study_shift) ? data.study_shift : '';
    const g = s && groups.find((item) => item.id === data.academic_group_id &&
      item.stage_id === s.id && item.shift === shift);
    return {
      university_id: d?.university_id || university.id,
      university_name: UNIVERSITY,
      name: String(data.display_name || user.user_metadata?.display_name || '').trim(),
      department_id: d?.id || '',
      department_name: d?.name || '',
      stage_id: s?.id || '',
      stage_name: s?.name || '',
      shift,
      group_id: g?.id || '',
      group_code: g?.code || '',
      saved_at: new Date().toISOString(),
    };
  }

  async function loadCatalog() {
    if (!db) throw Error('اتصال قاعدة البيانات غير مهيأ.');
    const results = await Promise.all([
      db.from('academic_departments').select('*').eq('active', true).order('sort_order'),
      db.from('academic_stages').select('id,name,department_id,active').eq('active', true).order('sort_order'),
      db.from('academic_groups').select('id,code,stage_id,shift,active').eq('active', true).order('sort_order'),
      db.from('riwaq_universities').select('id,name').eq('active', true).order('name'),
    ]);
    if (results.some((result) => result.error)) throw Error('تعذّر تحميل الهيكل الدراسي.');
    [deps, stages, groups] = results.slice(0, 3).map((result) => result.data || []);
    university = results[3].data?.find((item) => item.name === UNIVERSITY) ||
      results[3].data?.find((item) => item.name.includes('الشيخ الطوسي'));
    if (!university) throw Error('تعذّر تحميل جامعة الشيخ الطوسي.');
    refreshDepartments();
    if (!edited) fillFrom(readLocalPrefs());
  }

  let catalogReady;
  function catalog() {
    catalogReady ||= loadCatalog().catch((error) => {
      catalogReady = null;
      throw error;
    });
    return catalogReady;
  }

  function completeMissing(prefs) {
    fillFrom(prefs);
    if (!prefs.shift) {
      $('study-shift').value = '';
      refreshGroups();
    }
    const saved = [
      ['study-name', prefs.name],
      ['study-department', prefs.department_id],
      ['study-stage', prefs.stage_id],
      ['study-shift', prefs.shift],
      ['study-group', prefs.group_id],
    ];
    for (const [id, value] of saved) {
      const label = $(id).closest('label');
      label.hidden = Boolean(value);
      label.toggleAttribute('data-study-restored', Boolean(value));
    }
    wizardSteps = [!prefs.name && 0, (!prefs.department_id || !prefs.stage_id) && 1,
      (!prefs.shift || !prefs.group_id) && 2].filter((index) => index !== false);
    openWizard();
    message('تم تسجيل الدخول. أكمل البيانات الناقصة في مسارك.');
  }

  async function restoreAccount(user, { edit = false } = {}) {
    pendingUser = user;
    try {
      // Resolve staff scope on the server before asking for any student-only information.
      const [owner, assignments, grants] = await Promise.all([
        db.rpc('riwaq_is_owner'), db.rpc('rq85_assignments'),
        db.from('riwaq_delegations').select('permission').eq('user_id',user.id).eq('enabled',true)
          .or('expires_at.is.null,expires_at.gt.'+new Date().toISOString())
          .or('can_view.eq.true,can_create.eq.true,can_update.eq.true,can_publish.eq.true,can_hide.eq.true,can_delete.eq.true').limit(1)
      ]);
      if (owner.data === true || grants.data?.length || assignments.data?.some(row => row.active && row.teacher_id === user.id)) {
        const teaching = assignments.data?.some(row => row.active && row.teacher_id === user.id);
        try {
          localStorage.setItem('riwaq-owner-hint', owner.data === true || grants.data?.length ? '1' : '0');
          localStorage.setItem('riwaq-owner-only', owner.data === true ? '1' : '0');
          localStorage.setItem('riwaq-teacher-hint', teaching ? '1' : '0');
        } catch {}
        if (!allowRedirect()) { message('تم إيقاف التحويل التلقائي لحماية الصفحة من التكرار. افتح الرئيسية من الأعلى.'); return; }
        location.replace(owner.data !== true && teaching ? 'attendance.html?view=teacher' : 'index.html');
        return;
      }
      await catalog();
      const saved = await getAccountPrefs(user);
      if (!saved.name || !saved.department_id || !saved.stage_id || !saved.shift || !saved.group_id) {
        completeMissing(saved);
        return;
      }
      persist(saved);
      if (edit) {
        fillFrom(saved);
        openWizard(false);
        return;
      }
      if (await accountWelcome(false)) completed(saved, user, true);
      else returnToRiwaq(saved);
    } catch (error) {
      window.RiwaqDebug?.warn('Unable to restore study preferences', error);
      $('study-wizard').hidden = true;
      $('study-access').hidden = false;
      $('study-access-actions').hidden = true;
      $('study-auth-form').hidden = true;
      $('study-access-title').textContent = 'استرجاع المسار الدراسي';
      $('study-access-hint').hidden = true;
      message('تم تسجيل الدخول. تعذّر تحميل مسارك المحفوظ.', () => restoreAccount(user, { edit }));
      retryButton.focus({ preventScroll: true });
    }
  }

  $('study-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submitting || !validateStep()) return;
    if (step !== wizardSteps.at(-1)) {
      setStep(wizardSteps[wizardSteps.indexOf(step) + 1]);
      return;
    }
    const prefs = prefsFromForm();
    if (!prefs) return;
    submitting = true;
    finalButton.disabled = true;
    message('');
    try {
      if (signup) {
        message('جارٍ إنشاء الحساب…');
        const result = await db.auth.signUp({
          email: signup.email,
          password: signup.password,
          options: {
            emailRedirectTo: new URL('study-setup.html', location.href).href,
            data: { ...toProfile(prefs), group_code:prefs.group_code },
          },
        });
        if (result.error) throw result.error;
        signup = null;
        if (!result.data.session) {
          persist(prefs);
          openAccess();
          message('تم طلب إنشاء الحساب. افتح رسالة التأكيد في بريدك ثم سجّل الدخول.');
          return;
        }
        pendingUser = result.data.user;
      }
      pendingUser ||= await accountReady;
      if (pendingUser) {
        message('جارٍ حفظ مسارك على الحساب…');
        if (!(await syncProfile(pendingUser, prefs))) {
          message('تعذّر حفظ المسار على الحساب. حاول مرة أخرى.');
          return;
        }
      }
      persist(prefs);
      await completed(prefs, pendingUser, pendingUser ? await accountWelcome(false) : firstSetup);
    } catch (error) {
      window.RiwaqDebug?.warn('Unable to save study preferences', error);
      message('تعذّر حفظ المسار أو إنشاء الحساب. تحقّق من الاتصال والبريد ثم حاول مجددًا.');
    } finally {
      submitting = false;
      finalButton.disabled = false;
    }
  });

  function showAuth(mode) {
    authMode = mode;
    $('study-access-actions').hidden = true;
    $('study-auth-form').hidden = false;
    $('study-access-title').textContent = mode === 'login' ? 'تسجيل الدخول' : 'إنشاء حساب';
    $('study-auth-heading').hidden = true;
    $('study-access-hint').hidden = true;
    $('study-auth-submit').textContent = mode === 'login' ? 'تسجيل الدخول' : 'التالي';
    $('study-password').autocomplete = mode === 'login' ? 'current-password' : 'new-password';
    $('study-password').minLength = mode === 'signup' ? 8 : 1;
    $('study-email').focus();
    message('');
  }

  $('study-login-tab').onclick = () => showAuth('login');
  $('study-signup-tab').onclick = () => showAuth('signup');
  $('study-auth-cancel').onclick = openAccess;
  $('study-auth-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submitting || !authMode) return;
    if (!db) return message('تعذّر الاتصال بخدمة الحسابات.');
    const email = $('study-email').value.trim().toLowerCase();
    const password = $('study-password').value;
    if (authMode === 'signup') {
      signup = { email, password };
      $('study-password').value = '';
      openWizard();
      return;
    }
    const button = $('study-auth-submit');
    submitting = true;
    button.disabled = $('study-auth-cancel').disabled = true;
    message('جارٍ تسجيل الدخول…');
    try {
      const result = await db.auth.signInWithPassword({ email, password });
      if (result.error) throw result.error;
      $('study-password').value = '';
      authMode = null;
      await restoreAccount(result.data.user);
    } catch (error) {
      window.RiwaqDebug?.warn('Unable to sign in',error);
      message('تعذّر تسجيل الدخول. تأكد من البريد وكلمة المرور ثم حاول ثانية.');
    } finally {
      submitting = false;
      button.disabled = $('study-auth-cancel').disabled = false;
    }
  });

  $('study-form').addEventListener('input', () => { edited = true; });
  $('study-form').addEventListener('change', () => { edited = true; });
  const params = new URLSearchParams(location.search);
  const edit = params.has('change') || Boolean(initialPrefs && !params.has('signin') && !params.has('return'));
  if (edit) openWizard(false);
  async function initialize() {
    const user = await accountReady;
    if (submitting || authMode || edited) return;
    if (user) {
      await restoreAccount(user, { edit });
      return;
    }
    try {
      await catalog();
    } catch (error) {
      window.RiwaqDebug?.warn(error);
      message('تعذّر تحميل الخيارات الدراسية.', initialize);
    }
  }
  initialize();
})();
