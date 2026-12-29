(() => {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const escapeHTML = (value = '') =>
    String(value).replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  const academicLabel = (value = '') => String(value ?? '').replace(/الكورسات/g, 'الفصول').replace(/الكورس/g, 'الفصل الدراسي');
  let subjects = [];
  let semester = 1,
    activeSemester = 1,
    courses = [
      { id: 1, name: 'الفصل الدراسي الأول', subtitle: 'المواد والملازم', is_visible: true },
      { id: 2, name: 'الفصل الدراسي الثاني', subtitle: 'المواد والملازم', is_visible: true },
    ],
    view = localStorage.getItem('riwaq-view') || 'grid',
    currentSubject = null,
    showAllSubjects = false,
    db = null,
    toastTimer;
  const icons = ['ϟ', '∑', '▤', '⌘', '⌁', '▣', '⌂', '✦'];
  const accentColors = ['#8b7cff', '#4ed6c7', '#f1a86a', '#61a7ff', '#ed80b5', '#9acb6b'];
  const cfg = window.PORTAL_CONFIG || {};
  db = window.RiwaqDb.get();
  const showToast = (msg) => {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 3000);
  };
  const getRecent = () => {
    try {
      return JSON.parse(localStorage.getItem('riwaq-recent') || '[]');
    } catch {
      return [];
    }
  };
  const setRecent = (item) => {
    const all = [item, ...getRecent().filter((x) => x.id !== item.id)].slice(0, 6);
    localStorage.setItem('riwaq-recent', JSON.stringify(all));
    renderRecent();
  };
  const noteCount = (s) => (s.notes || []).length;
  const allNotes = () =>
    subjects.flatMap((s) =>
      (s.notes || []).map((n) => ({
        ...n,
        subjectName: s.name,
        semester: s.semester,
        subjectId: s.id,
      })),
    );
  const shelf = $('#day-library');
  function renderShelf() {
    const query = $('#day-note-filter').value.trim().toLocaleLowerCase('ar');
    const notes = allNotes().filter(n => (n.title+' '+n.subjectName).toLocaleLowerCase('ar').includes(query));
    const list = $('#day-note-list');
    list.replaceChildren();
    for (const note of notes) {
      const link = document.createElement('a');
      link.href = 'reader.html?note='+encodeURIComponent(note.id);
      link.textContent = note.title;
      const subject = document.createElement('small');
      subject.textContent = note.subjectName;
      link.append(subject);
      list.append(link);
    }
    if (!notes.length) list.textContent = query ? 'لا توجد ملازم تطابق بحثك.' : 'لا توجد ملازم متاحة لمسارك حالياً.';
  }
  $('#nav-notes').addEventListener('click',() => {
    $('#day-note-filter').value = '';
    renderShelf();
    shelf.showModal();
    $('#day-note-filter').focus();
  });
  $('#day-note-filter').addEventListener('input',renderShelf);
  let authMode = 'login',
    currentUser = null;
  const authDialog = $('#auth-dialog');
  function setAuthMessage(message, isError = false) {
    const el = $('#auth-message');
    el.textContent = message;
    el.style.color = isError ? 'var(--danger)' : 'var(--accent-2)';
  }
  // Signup uses the same academic hierarchy as the first-visit study setup.
  const signupStudyKey = 'riwaq-study-preferences';
  let signupHierarchy = { universities: [], departments: [], stages: [], groups: [] },
    signupHierarchyReady = false;
  function signupPref() {
    try {
      return JSON.parse(localStorage.getItem(signupStudyKey) || 'null') || {};
    } catch {
      return {};
    }
  }
  function signupFill(id, items, placeholder, label = 'name') {
    const el = $('#' + id),
      old = el.value;
    el.replaceChildren(
      new Option(placeholder, ''),
      ...items.map((x) => new Option(x[label] || x.name, x.id)),
    );
    if (items.some((x) => x.id === old)) el.value = old;
  }
  let signupUniversityId = null;
  function signupDepartments() {
    const uni = signupUniversityId;
    signupFill(
      'auth-department',
      signupHierarchy.departments.filter(
        (x) => x.active !== false && (!x.university_id || x.university_id === uni),
      ),
      'اختر القسم',
    );
    signupStages();
  }
  function signupStages() {
    const id = $('#auth-department').value;
    signupFill(
      'auth-stage',
      signupHierarchy.stages.filter((x) => x.department_id === id),
      'اختر المرحلة',
    );
    signupGroups();
  }
  function signupGroups() {
    const stage = $('#auth-stage').value,
      shift = $('#auth-shift').value;
    signupFill(
      'auth-group',
      signupHierarchy.groups.filter((x) => x.stage_id === stage && x.shift === shift),
      'اختر المجموعة',
      'code',
    );
  }
  // اختيارات المسار عند إنشاء الحساب
  async function loadSignupHierarchy() {
    if (!db) return;
    const msg = $('#signup-study-message');
    try {
      const r = await Promise.all([
        db.from('academic_departments').select('*').eq('active', true).order('sort_order'),
        db
          .from('academic_stages')
          .select('id,name,department_id,active')
          .eq('active', true)
          .order('sort_order'),
        db
          .from('academic_groups')
          .select('id,code,stage_id,shift,active')
          .eq('active', true)
          .order('sort_order'),
      ]);
      const bad = r.find((x) => x.error);
      if (bad) throw bad.error;
      [signupHierarchy.departments, signupHierarchy.stages, signupHierarchy.groups] = r.map(
        (x) => x.data || [],
      );
      signupHierarchyReady = true;
      const pref = signupPref();
      try {
        const unis = await db
          .from('riwaq_universities')
          .select('id,name,active')
          .eq('active', true)
          .order('created_at');
        if (!unis.error && unis.data?.length) {
          signupHierarchy.universities = unis.data.filter((u) =>
            String(u.name || '').includes('الشيخ الطوسي'),
          );
          const sheikh = signupHierarchy.universities[0];
          if (sheikh) signupUniversityId = sheikh.id;
        }
      } catch (e) {
        window.RiwaqDebug?.warn('University picker:', e);
      }
      signupDepartments();
      if (
        pref.department_id &&
        signupHierarchy.departments.some((x) => x.id === pref.department_id)
      )
        $('#auth-department').value = pref.department_id;
      signupStages();
      if (pref.stage_id && signupHierarchy.stages.some((x) => x.id === pref.stage_id))
        $('#auth-stage').value = pref.stage_id;
      $('#auth-shift').value = pref.shift === 'evening' ? 'evening' : 'morning';
      signupGroups();
      if (pref.group_id && signupHierarchy.groups.some((x) => x.id === pref.group_id))
        $('#auth-group').value = pref.group_id;
      if (pref.name && !$('#auth-name').value) $('#auth-name').value = pref.name;
      msg.textContent = pref.department_id
        ? 'استرجعنا اختياراتك من هذا الجهاز؛ يمكنك تعديلها.'
        : 'اختر قسمك ومرحلتك ودوامك ومجموعتك.';
    } catch (e) {
      window.RiwaqDebug?.warn('Signup hierarchy', e);
      msg.textContent = 'تعذّر تحميل الأقسام والمجموعات. حاول تحديث الصفحة بعد التأكد من الاتصال.';
    }
  }
  $('#auth-department').addEventListener('change', signupStages);
  $('#auth-stage').addEventListener('change', signupGroups);
  $('#auth-shift').addEventListener('change', signupGroups);
  function setAuthMode(mode) {
    authMode = mode;
    authDialog.dataset.authMode = mode;
    $('#auth-form').classList.toggle('auth-login-form', mode === 'login');
    $('#auth-form').classList.toggle('auth-signup-form', mode === 'signup');
    document
      .querySelectorAll('button[data-auth-mode]')
      .forEach((b) => b.classList.toggle('active', b.dataset.authMode === mode));
    $('#display-name-wrap').hidden = true;
    $('#student-profile-fields').hidden = true;
    $('#signup-personal-fields').hidden = mode !== 'signup';
    $('#auth-name').required = false;
    $('#auth-name').disabled = mode !== 'signup';
    $('#auth-title').textContent = mode === 'signup' ? 'أنشئ حسابك في رِواق' : 'أهلاً بعودتك';
    $('#auth-subtitle').textContent =
      mode === 'signup'
        ? 'أدخل البريد الإلكتروني واسم المستخدم وكلمة المرور، ويمكنك إضافة تاريخ الميلاد ورقم الهاتف.'
        : 'أدخل بريدك الإلكتروني أو اسم المستخدم مع كلمة المرور.';
    $('#auth-submit').textContent = mode === 'signup' ? 'إنشاء الحساب' : 'تسجيل الدخول';
    $('#auth-password').minLength = mode === 'signup' ? 8 : 1;
    $('#auth-password').autocomplete = mode === 'signup' ? 'new-password' : 'current-password';
    $('#auth-email').type = mode === 'signup' ? 'email' : 'text';
    $('#auth-email').inputMode = mode === 'signup' ? 'email' : 'text';
    $('#auth-email').autocomplete = mode === 'signup' ? 'email' : 'username';
    $('#auth-email').placeholder = mode === 'signup' ? 'example@email.com' : 'البريد الإلكتروني أو اسم المستخدم';
    $('#auth-identity-label').textContent = mode === 'signup' ? 'البريد الإلكتروني' : 'البريد الإلكتروني أو اسم المستخدم';
    $('#auth-username').required = mode === 'signup';
    $('#auth-username').disabled = mode !== 'signup';
    $('#auth-birth-date').disabled = mode !== 'signup';
    $('#auth-phone').disabled = mode !== 'signup';
    $('#auth-name').value = mode === 'signup' ? $('#auth-name').value : '';
    $('#auth-forgot').hidden = mode !== 'login';
    setAuthMessage('');
  }
  async function syncAccount(user) {
    currentUser = user || null;
    if (navigator.onLine && new URLSearchParams(location.search).get('preview') !== '1') {
      window.RiwaqCampus?.write('riwaq-v68-local-profile', user?.id ? {id:user.id} : null);
    }
    const logged = !!user;
    $('#account-label').textContent = logged
      ? user.user_metadata?.display_name || user.email?.split('@')[0] || 'حسابي'
      : 'تسجيل الدخول';
    $('#account-avatar').textContent = logged
      ? (user.user_metadata?.display_name || user.email || 'ط')
          .trim()
          .charAt(0)
          .toLocaleUpperCase('ar')
      : '♙';
    const teacher = $('#day-teacher-entry');
    const quickAttendance = $('#home-teacher-attendance');
    quickAttendance.hidden = teacher.hidden = true;
    let isAdmin = false;
    if (logged && db) {
      try {
        const [assigned, owner, grants] = await Promise.all([
          db.rpc('rq85_assignments'),
          db.rpc('riwaq_is_owner'),
          db
            .from('riwaq_delegations')
            .select('id')
            .eq('user_id', user.id)
            .eq('enabled', true)
            .or('expires_at.is.null,expires_at.gt.' + new Date().toISOString())
            .or('can_view.eq.true,can_create.eq.true,can_update.eq.true,can_hide.eq.true,can_delete.eq.true,can_publish.eq.true')
            .not('permission', 'in', `(${window.RiwaqCampus.retiredPermissions.join(',')})`)
            .limit(1),
        ]);
        if (currentUser?.id === user.id) quickAttendance.hidden = teacher.hidden = !(assigned.data || []).some(a => a.active && a.teacher_id === user.id);
        isAdmin = owner.data === true || Boolean(grants.data?.length);
        try { localStorage.setItem('riwaq-teacher-hint', (assigned.data || []).some(a => a.active && a.teacher_id === user.id) ? '1' : '0'); } catch (_) {}
        try { localStorage.setItem('riwaq-owner-only', owner.data === true ? '1' : '0'); } catch (_) {}
      } catch (e) {
        window.RiwaqDebug?.warn('Role lookup failed', e);
      }
    }
    if (currentUser?.id !== user?.id) return;
    loadAccountFavorites(user?.id);
    $('#admin-shortcut').hidden = !isAdmin;
    try { localStorage.setItem('riwaq-owner-hint', isAdmin ? '1' : '0'); window.dispatchEvent(new Event('riwaq:role')); if (!logged) { localStorage.setItem('riwaq-owner-only', '0'); localStorage.setItem('riwaq-teacher-hint', '0'); } } catch (_) {}
    $('#drawer-admin-link').hidden = !isAdmin;
    $('#account-panel-job-title').hidden = true;
    $('#account-panel-job-title').textContent = '';
    if (logged) {
      // Load trusted profile labels for the greeting; never use client metadata as an authorization source.
      try {
        const profileResult = await db.from('profiles').select('job_title,display_name,birth_date,role')
          .eq('id', user.id).maybeSingle();
        const profile = profileResult.data || {};
        localStorage.setItem('riwaq-greeting-title', String(profile.job_title || '').trim());
        localStorage.setItem('riwaq-profile-role', String(profile.role || 'student'));
        window.dispatchEvent(new CustomEvent('riwaq:profile-ready', { detail: { profile, userId: user.id } }));
      } catch (error) {
        window.RiwaqDebug?.warn('Profile greeting details unavailable', error);
      }
      // The saved academic selection is authoritative on this device; never overwrite it with stale signup metadata.
      let savedStudy = null;
      try {
        savedStudy = JSON.parse(localStorage.getItem('riwaq-study-preferences') || 'null');
      } catch {}
      setStudentGroup(savedStudy?.group_code || user.user_metadata?.group_code);
      $('#auth-forms').hidden = true;
      $('#account-panel').hidden = false;
      $('#account-panel-name').textContent =
        user.user_metadata?.display_name || user.email?.split('@')[0] || 'طالب رِواق';
      $('#account-panel-email').textContent = user.email || '';
      $('#account-panel-avatar').textContent = (
        user.user_metadata?.display_name ||
        user.email ||
        'ط'
      )
        .trim()
        .charAt(0)
        .toLocaleUpperCase('ar');
      return loadAccountSummary(isAdmin).catch((error) => {
        window.RiwaqDebug?.warn('Account profile could not be loaded', error);
      });
    } else {
      setAvatar('', null);
      $('#auth-forms').hidden = false;
      $('#account-panel').hidden = true;
    }
  }
  async function initializeAuth() {
    if (!db) {
      $('#auth-submit').disabled = true;
      setAuthMessage('فعّل الاتصال بـ Supabase أولاً من config.js حتى تعمل الحسابات.', true);
      return;
    }
    try {
      const {
        data: { session },
      } = await db.auth.getSession();
      await syncAccount(session?.user || null);
      db.auth.onAuthStateChange((_event, session) => {
        syncAccount(session?.user || null);
      });
    } catch (err) {
      window.RiwaqDebug?.error(err);
    }
  }
  setAuthMode('login');
  $('#account-open').addEventListener('click', () => {
    if (currentUser) { location.href = 'account.html'; return; } // صفحة الحساب المستقلة
    setAuthMode('login');
    authDialog.showModal();
  });
  $('#auth-close').addEventListener('click', () => authDialog.close());
  authDialog.addEventListener('click', (e) => {
    if (e.target === authDialog) authDialog.close();
  });
  document
    .querySelectorAll('button[data-auth-mode]')
    .forEach((b) => b.addEventListener('click', () => setAuthMode(b.dataset.authMode)));
  $('#auth-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!db) {
      setAuthMessage('الاتصال بقاعدة البيانات غير مهيأ. راجع config.js وREADME.md.', true);
      return;
    }
    const loginIdentity = $('#auth-email').value.trim(),
      email = loginIdentity.toLowerCase(),
      password = $('#auth-password').value;
    const submit = $('#auth-submit');
    submit.disabled = true;
    submit.textContent = 'جارٍ المعالجة...';
    setAuthMessage('');
    try {
      if (authMode === 'signup') {
        const username = $('#auth-username').value.trim().toLowerCase();
        const phone = $('#auth-phone').value.trim();
        const birthDate = $('#auth-birth-date')?.value || '';
        const displayName = username;
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          setAuthMessage('أدخل بريداً إلكترونياً صحيحاً لإنشاء الحساب.', true);
          $('#auth-email').focus();
          return;
        }
        if (!/^[A-Za-z0-9_.-]{4,30}$/.test(username) || username === 'jafar') {
          setAuthMessage('اسم المستخدم مطلوب، من 4 إلى 30 حرفاً، واسم jafar محجوز.', true);
          $('#auth-username').focus();
          return;
        }
        if (phone && !/^\+?[0-9\s()-]{7,20}$/.test(phone)) {
          setAuthMessage('تحقق من رقم الهاتف أو اتركه فارغًا.', true);
          return;
        }
        if (birthDate && (Number.isNaN(Date.parse(birthDate)) || birthDate > new Date().toISOString().slice(0, 10))) {
          setAuthMessage('تحقق من تاريخ الميلاد؛ لا يمكن أن يكون في المستقبل.', true);
          return;
        }
        const metadata = { display_name: displayName, username, phone, birth_date: birthDate || null };
        const { data, error } = await db.auth.signUp({
          email,
          password,
          options: { data: metadata, emailRedirectTo: window.location.href.split('#')[0] },
        });
        if (error) throw error;
        if (data.session) {
          await syncAccount(data.user);
          setAuthMessage('تم إنشاء الحساب بنجاح.');
          authDialog.close();
        } else {
          setAuthMessage('تم إنشاء الحساب. افتح رسالة التأكيد التي أُرسلت إلى بريدك، ثم سجّل الدخول.');
        }
      } else {
        let data;
        if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(loginIdentity)) {
          const result = await db.auth.signInWithPassword({ email, password });
          if (result.error) throw result.error;
          data = result.data;
        } else {
          if (!/^[A-Za-z0-9_.-]{3,30}$/.test(loginIdentity)) {
            setAuthMessage('أدخل بريداً إلكترونياً صحيحاً أو اسم مستخدم صالحاً.', true);
            $('#auth-email').focus();
            return;
          }
          const response = await db.functions.invoke('riwaq-login-username', {
            body: { username: loginIdentity, password },
          });
          if (response.error || !response.data?.access_token || !response.data?.refresh_token) {
            throw response.error || new Error('تعذّر تسجيل الدخول باسم المستخدم.');
          }
          const session = await db.auth.setSession({
            access_token: response.data.access_token,
            refresh_token: response.data.refresh_token,
          });
          if (session.error) throw session.error;
          data = session.data;
        }
        if (
          data.user?.email?.toLowerCase() === localStorage.getItem('riwaq-pending-signup-email')
        ) {
          try {
            const p = signupPref();
            const prev = await db
              .from('profiles')
              .select('academic_department_id')
              .eq('id', data.user.id)
              .maybeSingle();
            if (
              !prev.error &&
              !prev.data?.academic_department_id &&
              p.department_id &&
              p.stage_id &&
              p.group_id
            ) {
              const res = await db
                .from('profiles')
                .update({
                  university_id: p.university_id || null,
                  academic_department_id: p.department_id,
                  academic_stage_id: p.stage_id,
                  academic_group_id: p.group_id,
                  study_shift: p.shift,
                  display_name: p.name,
                  group_code: /^[A-Z0-9_-]{1,15}$/.test(p.group_code || '') ? p.group_code : null,
                })
                .eq('id', data.user.id);
              if (!res.error) localStorage.removeItem('riwaq-pending-signup-email');
            }
          } catch (ex) {
            window.RiwaqDebug?.warn('Signup preference sync pending', ex);
          }
        }
        await syncAccount(data.user);
        try {
          await db
            .from('user_activity')
            .insert({ user_id: data.user.id, event_type: 'login', details: 'تسجيل الدخول' });
        } catch (_) {}
        showToast('تم تسجيل الدخول بنجاح.');
        authDialog.close(); // المالك يبقى في الرئيسية؛ زر «لوحة الإدارة» في الهيدر يوصله للوحة عند الحاجة
      }
    } catch (err) {
      window.RiwaqDebug?.error(err);
      const message = String(err?.message || '').toLowerCase();
      if (err?.status === 429 || String(err?.code || '').includes('rate_limit')) {
        setAuthMessage('محاولات كثيرة. انتظر قليلًا ثم جرّب مرة أخرى.', true);
        return;
      }
      setAuthMessage(
        message.includes('invalid login')
          ? 'البريد الإلكتروني أو كلمة المرور غير صحيحة.'
          : message.includes('already registered')
            ? 'إذا كان البريد صالحًا، راجع صندوق بريدك لإكمال العملية.'
            : message.includes('password')
              ? 'تحقق من كلمة المرور ومتطلبات الحساب.'
              : 'تعذّر إكمال العملية. تحقّق من بياناتك واتصالك ثم حاول مجددًا.',
        true,
      );
    } finally {
      submit.disabled = false;
      submit.textContent = authMode === 'signup' ? 'إنشاء الحساب' : 'تسجيل الدخول';
    }
  });
  $('#auth-forgot').addEventListener('click', async () => {
    if (!db) return setAuthMessage('فعّل الاتصال بـ Supabase أولاً.', true);
    const email = $('#auth-email').value.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      return setAuthMessage('لاستعادة كلمة المرور، اكتب البريد الإلكتروني المرتبط بحسابك.', true);
    const { error } = await db.auth.resetPasswordForEmail(email, {
      redirectTo: new URL('settings.html#password-reset', location.href).href,
    });
    setAuthMessage(
      error ? 'تعذر إرسال رابط الاستعادة. تحقق من إعدادات SMTP في Supabase.' :
        'إذا كان البريد مسجلاً، فستصلك رسالة لاستعادة كلمة المرور.',
      !!error,
    );
  });
  $('#account-signout').addEventListener('click', async () => {
    if (!db) return;
    const { error } = await db.auth.signOut();
    if (error) {
      $('#account-message').textContent = 'تعذر تسجيل الخروج؛ حاول مجدداً.';
      return;
    }
    await syncAccount(null);
    authDialog.close();
    showToast('تم تسجيل الخروج.');
  });
  // إعدادات الموقع والمظهر
  async function loadSiteSettings() {
    const cfg = window.PORTAL_CONFIG || {};
    let settings = {
      site_tagline: 'مرجعك الدراسي، مرتب وبسيط.',
      telegram_url: cfg.TELEGRAM_URL || '',
      contact_email: cfg.CONTACT_EMAIL || '',
      contact_message: 'تواصل معي للاستفسارات والاقتراحات.',
    };
    if (db) {
      try {
        const { data, error } = await db
          .from('site_settings')
          .select('settings')
          .eq('id', 1)
          .maybeSingle();
        if (!error && data?.settings) settings = { ...settings, ...data.settings };
        const configuredSemester = Number(settings.active_semester);
        if ([1, 2].includes(configuredSemester)) {
          activeSemester = configuredSemester;
          semester = configuredSemester;
        }
      } catch (_) {}
    }
    const heroTitle = $('#hero-title');
    if (cfg.USE_DATABASE_HERO_CONTENT === true) {
      if (heroTitle && settings.hero_title) heroTitle.textContent = settings.hero_title;
      const heroDescription = $('#hero-description');
      if (heroDescription && settings.hero_description)
        heroDescription.textContent = settings.hero_description;
    }
    const footerTagline = $('#footer-tagline');
    if (footerTagline)
      footerTagline.textContent = settings.site_tagline || 'مرجعك الدراسي، مرتب وبسيط.';
    const contactText = settings.contact_message || 'للاستفسارات والاقتراحات';
    // هذا العنصر اختياري؛ الرسالة الأساسية موجودة داخل القائمة الجانبية.
    const contactMessage = $('#contact-message');
    if (contactMessage) contactMessage.textContent = contactText;
    const drawerContactMessage = $('#drawer-contact-message');
    if (drawerContactMessage) drawerContactMessage.textContent = contactText;
    const tg = $('#drawer-contact-telegram'),
      mail = $('#drawer-contact-email'),
      empty = $('#drawer-contact-empty');
    if (settings.telegram_url && /^https:\/\/(t\.me|telegram\.me)\//i.test(settings.telegram_url)) {
      tg.href = settings.telegram_url;
      tg.hidden = false;
    } else tg.hidden = true;
    if (settings.contact_email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(settings.contact_email)) {
      mail.href = `mailto:${settings.contact_email}`;
      $('#drawer-email-label').textContent = settings.contact_email;
      mail.hidden = false;
    } else mail.hidden = true;
    empty.hidden = !tg.hidden || !mail.hidden;
    const footerContact = $('#footer-contact-link');
    if (footerContact) {
      const target = tg.hidden ? mail : tg;
      footerContact.hidden = false; // «تواصل معنا» ظاهر دائماً؛ إن لم تُضبط القنوات يفتح قسم التواصل في المساعدة
      footerContact.href = target.hidden ? 'help.html#contact' : target.href;
    }
  }
  function setStudentGroup(group) {
    if (/^[A-Z0-9_-]{1,15}$/.test(group || '')) localStorage.setItem('riwaq-student-group', group);
  }
  function initImageToPdf() {
    const dialog = $('#image-pdf-dialog');
    if (!dialog) return;
    const picker = $('#image-pdf-files');
    const preview = $('#image-pdf-preview');
    const create = $('#image-pdf-create');
    const download = $('#image-pdf-download');
    const size = $('#pdf-page-size');
    const message = $('#image-pdf-message');

    let images = [];
    let pdfUrl = '';
    let creating = false;

    function clearDownload() {
      if (pdfUrl) URL.revokeObjectURL(pdfUrl);
      pdfUrl = '';
      download.removeAttribute('href');
      download.hidden = true;
    }

    function selectionMessage() {
      return images.length ? `تم اختيار ${images.length} صورة.` : 'اختر صورة واحدة على الأقل.';
    }

    function setCreating(value) {
      creating = value;
      picker.disabled = size.disabled = value;
      create.disabled = value || !images.length;
      preview.querySelectorAll('button').forEach((button) => {
        button.disabled = value || button.dataset.boundary === 'true';
      });
    }

    function renderImages() {
      preview.replaceChildren();
      images.forEach(({ file, url }, index) => {
        const card = document.createElement('div');
        card.className = 'pdf-thumb';
        const image = document.createElement('img');
        image.src = url;
        image.alt = '';
        image.decoding = 'async';
        const name = document.createElement('small');
        name.dir = 'auto';
        name.textContent = `${index + 1}. ${file.name}`;
        name.title = file.name;
        card.append(image, name);

        if (images.length > 1) {
          const actions = document.createElement('div');
          actions.className = 'pdf-thumb-actions';
          for (const [step, label] of [[-1, 'تقديم'], [1, 'تأخير']]) {
            const button = document.createElement('button');
            const next = index + step;
            button.type = 'button';
            button.textContent = label;
            button.setAttribute('aria-label', `${label} الصورة ${index + 1}`);
            button.disabled = next < 0 || next >= images.length;
            button.dataset.boundary = String(button.disabled);
            button.addEventListener('click', () => {
              [images[index], images[next]] = [images[next], images[index]];
              clearDownload();
              renderImages();
              preview.children[next].querySelector('button:not(:disabled)')?.focus();
              message.textContent = `تم نقل الصورة إلى الصفحة ${next + 1}.`;
            });
            actions.append(button);
          }
          card.append(actions);
        }
        preview.append(card);
      });
    }

    size.addEventListener('change', () => {
      clearDownload();
      message.textContent = selectionMessage();
    });
    $('#image-pdf-close').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close();
    });
    picker.addEventListener('change', () => {
      if (creating) return;
      clearDownload();
      images.forEach(({ url }) => URL.revokeObjectURL(url));
      const selection = Array.from(picker.files || []);
      images = selection
        .filter((file) => /^image\/(jpeg|png)$/i.test(file.type) || /\.(jpe?g|png)$/i.test(file.name))
        .map((file) => ({ file, url: URL.createObjectURL(file) }));
      renderImages();
      setCreating(false);
      message.textContent = selection.length === images.length
        ? selectionMessage()
        : `${selectionMessage()} تُقبل صور JPG وPNG فقط.`;
    });
    create.addEventListener('click', async () => {
      if (!images.length || creating) return;
      clearDownload();
      setCreating(true);
      message.textContent = 'جارٍ تجهيز ملف PDF…';
      try {
        const { imageToPdf } = await import('./image-to-pdf.mjs?v=77');
        const pdf = await imageToPdf(images.map(({ file }) => file), {
          mode: size.value,
          async onProgress(completed, total) {
            message.textContent = `جارٍ تجهيز الصور (${completed} من ${total})…`;
            await new Promise((resolve) => setTimeout(resolve, 0));
          },
        });
        pdfUrl = URL.createObjectURL(pdf);
        download.href = pdfUrl;
        download.hidden = false;
        message.textContent = 'ملف PDF جاهز للتنزيل.';
        dialog.dispatchEvent(new CustomEvent('riwaq:pdf-ready', { bubbles: true }));
      } catch (error) {
        window.RiwaqDebug?.error(error);
        message.textContent = error instanceof Error && error.message.startsWith('تعذّر قراءة الصورة')
          ? error.message
          : 'تعذّر إنشاء ملف PDF. أعد فتح رِواق وأنت متصل، ثم حاول مجددًا.';
      } finally {
        setCreating(false);
      }
    });
  }
  const OFFLINE_CONTENT_KEY =
    'riwaq-courses-notes-cache-v33-' + (window.RiwaqAcademic?.cacheKey() || 'unconfigured');
  function restoreCachedAcademicContent(notify = true) {
    try {
      const saved = JSON.parse(localStorage.getItem(OFFLINE_CONTENT_KEY) || 'null');
      if (!saved || !Array.isArray(saved.subjects)) return false;
      subjects = saved.subjects;
      if (Array.isArray(saved.courses) && saved.courses.length) courses = saved.courses;
      if (notify) showToast('نعرض آخر نسخة محفوظة من المواد والملازم. قد تكون قديمة.');
      return true;
    } catch {
      return false;
    }
  }
  function saveAcademicContent() {
    if (new URLSearchParams(location.search).get('preview') === '1') return;
    try {
      localStorage.setItem(
        OFFLINE_CONTENT_KEY,
        JSON.stringify({ subjects, courses, savedAt: new Date().toISOString() }),
      );
    } catch (e) {
      window.RiwaqDebug?.warn('Academic cache unavailable', e);
    }
  }
  // تحميل الفصول والمواد والملازم — مع عرض النسخة المحلية فوراً وتقليل حجم طلبات الشبكة.
  async function loadData() {
    if (restoreCachedAcademicContent(false)) render();
    if (db) {
      try {
        const studyPrefs = window.RiwaqAcademic?.read();
        const loadAllRows = async (makeQuery, label) => {
          const rows = [];
          for (let offset = 0; ; offset += 500) {
            const result = await makeQuery().range(offset, offset + 499);
            if (result.error) throw result.error;
            rows.push(...(result.data || []));
            if ((result.data || []).length < 500) break;
          }
          return rows;
        };
        const modernSubjectsQuery = () => db.from('subjects').select('*').eq('is_visible', true)
          .eq('academic_department_id', studyPrefs?.department_id || '__no_scope__')
          .eq('academic_stage_id', studyPrefs?.stage_id || '__no_scope__')
          .eq('study_shift', studyPrefs?.shift || '__no_scope__').order('sort_order').order('id');
        const legacySubjectsQuery = () => db.from('subjects').select('*').eq('is_visible', true)
          .is('academic_department_id', null).is('academic_stage_id', null).is('study_shift', null)
          .order('sort_order').order('id');
        const [modernSubjects, legacySubjects, courseResult] = await Promise.all([
          studyPrefs ? loadAllRows(modernSubjectsQuery, 'subjects') : Promise.resolve([]),
          studyPrefs && window.RiwaqAcademic?.isLegacyScope(studyPrefs) ? loadAllRows(legacySubjectsQuery, 'legacy subjects') : Promise.resolve([]),
          db.from('courses').select('*').order('sort_order'),
          loadSiteSettings().catch((err) => window.RiwaqDebug?.error('تعذر تحميل إعدادات الموقع:', err)),
        ]);
        const { data: courseData, error: courseErr } = courseResult;
        if (courseErr) throw courseErr;
        const subData = [...modernSubjects, ...legacySubjects];
        if (Array.isArray(courseData) && courseData.length) courses = courseData;
        else if (Array.isArray(courseData) && !courseData.length) courses = [
          { id: 1, name: 'الفصل الدراسي الأول', subtitle: 'المواد والملازم', is_visible: true },
          { id: 2, name: 'الفصل الدراسي الثاني', subtitle: 'المواد والملازم', is_visible: true },
        ];

        if (!studyPrefs) {
          subjects = [];
          courses = [];
        } else {
          const scopedSubjects = (subData || []).filter((subject) => window.RiwaqAcademic.sameScope(subject, studyPrefs));
          // If a subject uses a semester ID whose course row is absent, retain a visible tab for it.
          const knownCourseIds = new Set((courses || []).map((course) => String(course.id)));
          for (const semesterId of new Set(scopedSubjects.map((subject) => Number(subject.semester)).filter(Number.isFinite))) {
            if (!knownCourseIds.has(String(semesterId))) {
              courses.push({ id: semesterId, name: semesterId === 1 ? 'الفصل الدراسي الأول' : semesterId === 2 ? 'الفصل الدراسي الثاني' : `الفصل الدراسي ${semesterId}`, subtitle: 'المواد والملازم', is_visible: true });
            }
          }
          const subjectIds = scopedSubjects.map((subject) => subject.id).filter((id) => id != null);
          let noteData = [];
          if (subjectIds.length) {
            noteData = await loadAllRows(() => db.from('notes').select('*').eq('is_visible', true).in('subject_id', subjectIds).order('sort_order').order('id'), 'notes');
          }
          subjects = scopedSubjects.map((subject) => ({
            ...subject,
            semester: Number(subject.semester),
            notes: noteData.filter((note) => String(note.subject_id) === String(subject.id) && window.RiwaqAcademic.noteMatches(note, subject, studyPrefs)),
          }));
          // لا تحذف الفصل المنشور لمجرد أن مواد هذا المسار لم تُحمّل بعد.
          courses = (courses || []).filter((course) => course.is_visible !== false);
          if (courses.some((course) => Number(course.id) === Number(activeSemester))) semester = activeSemester;
          else if (courses.length && !courses.some((course) => Number(course.id) === Number(semester))) semester = Number(courses[0].id);
        }
        saveAcademicContent();
      } catch (err) {
        window.RiwaqDebug?.error('Supabase read failed:', err);
        if (!restoreCachedAcademicContent(false))
          showToast(/42703|PGRST|column|schema/i.test(String(err?.code || '') + ' ' + String(err?.message || ''))
            ? 'بيانات الموقع تحتاج تحديث قاعدة البيانات من المسؤول، ولم يتم حذف المواد.'
            : 'تعذر جلب المواد؛ تحقق من الاتصال وأبلغ المسؤول.');
        else showToast('تعذر تحديث المواد الآن؛ نعرض آخر نسخة محفوظة.');
      }
    } else restoreCachedAcademicContent(false);
    if (shelf.open) renderShelf();
    if (restoreReaderPosition()) return;
    render();
    const target = new URLSearchParams(location.search).get('subject');
    if (target) {
      const match = subjects.find((x) => String(x.id) === target);
      if (match) { semester = Number(match.semester); render(); openSubject(match.id); }
      else showToast('هذه المادة غير متاحة لمسارك الدراسي.');
    }
  }

  // عرض الفصول والمواد
  function renderCourseTabs() {
    const host = $('#semester-tabs');
    const visible = courses.filter((c) => c.is_visible !== false);
    if (!visible.length) {
      host.innerHTML = '';
      $('#subjects').hidden = true;
      $('#empty-state').hidden = false;
      $('#empty-state h3').textContent = 'لا توجد فصول منشورة حالياً';
      $('#empty-state p').textContent = 'سيتم نشر الفصول عند تحديث المحتوى.';
      return;
    }
    if (!visible.some((c) => Number(c.id) === Number(semester))) semester = Number(visible[0].id);
    host.innerHTML = visible
      .map(
        (c, i) =>
          `<button class="semester-tab ${Number(c.id) === Number(semester) ? 'active' : ''}" data-semester="${c.id}" role="tab" aria-selected="${Number(c.id) === Number(semester)}"><span class="tab-number">${String(i + 1).padStart(2, '0')}</span><span><strong>${escapeHTML(academicLabel(c.name))}</strong><small>${escapeHTML(academicLabel(c.subtitle) === academicLabel(c.name) ? 'المواد والملازم' : academicLabel(c.subtitle) || 'المواد والملازم')}</small></span><span class="tab-arrow" aria-hidden="true">←</span></button>`,
      )
      .join('');
  }
  const courseName = (id) =>
    academicLabel(courses.find((c) => Number(c.id) === Number(id))?.name) || `الفصل الدراسي ${id}`;
  function render() {
    renderCourseTabs();
    $('#stat-courses').textContent = courses.filter((c) => c.is_visible !== false).length;
    $('#stat-subjects').textContent = subjects.length;
    $('#stat-notes').textContent = subjects.reduce((sum, s) => sum + noteCount(s), 0);
    renderSubjects();
    renderRecent();
  }
  function getSearch() {
    return $('#global-search').value.trim().toLocaleLowerCase('ar');
  }
  function renderSubjects() {
    const q = getSearch(),
      container = $('#subjects');
    const acrossCourses = Boolean(q && $('#search-all-courses')?.checked);
    const matches = (text) =>
      String(text || '')
        .toLocaleLowerCase('ar')
        .includes(q);
    const filteredAll = subjects.filter(
      (subject) =>
        (acrossCourses || subject.semester === semester) &&
        (!q ||
          matches(`${subject.name} ${subject.description || ''}`) ||
          (subject.notes || []).some((note) => matches(`${note.title} ${note.description || ''}`))),
    );
    const filtered = (!q && !showAllSubjects) ? filteredAll.slice(0, 6) : filteredAll;
    const instant=$('#hero-results');
    instant.replaceChildren();
    instant.hidden=!q;
    const result=(text,action)=>{
      const button=document.createElement('button');button.type='button';button.textContent=text;button.onclick=action;instant.append(button);
    };
    if(q){
      for(const subject of filtered){
        if(instant.childElementCount>=6)break;
        if(matches(subject.name))result(subject.name+' · '+courseName(subject.semester),()=>openSubject(subject.id));
        for(const note of subject.notes||[]){
          if(instant.childElementCount>=6)break;
          if(matches(note.title))result(note.title+' · '+subject.name+' · '+courseName(subject.semester),()=>openFilePreview(note));
        }
      }
      if(!instant.childElementCount)instant.textContent=filtered.length?'تظهر المواد المطابقة في قائمة المواد.':'ما لقينا مادة أو ملزمة بهذا الاسم.';
    }
    $('#semester-title').textContent = acrossCourses
      ? 'نتائج البحث في جميع الفصول'
      : `مواد ${courseName(semester)}`;
    $('#semester-subtitle').textContent = q
      ? 'نتائج البحث في المواد والملازم'
      : 'اختر المادة لعرض الملازم المتوفرة';
    $('#search-scope').hidden = !q;
    $('#semester-tabs').hidden = !courses.some((course) => course.is_visible !== false);
    $('#subject-count').textContent = `${filteredAll.length} مواد`;
    $('#search-result-count').textContent = q ? `${filtered.length} مادة مطابقة` : '';
    $('#clear-search').hidden = !q;
    container.className = `subjects-grid ${view === 'list' ? 'list-view' : ''}`;
    container.innerHTML = '';
    filtered.forEach((s, i) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `subject-card ${view === 'list' ? 'list-card' : ''}`;
      const defaultAccent = accentColors[i % accentColors.length];
      card.style.setProperty('--card-accent', s.accent || `var(--default-card-accent, ${defaultAccent})`);
      card.style.animationDelay = `${i * 35}ms`;
      card.innerHTML = `${/^https:\/\//.test(s.cover_url || '') ? `<img loading="lazy" class="rv46-cover" src="${escapeHTML(s.cover_url)}" alt="غلاف ${escapeHTML(s.name)}">` : ''}<div class="subject-card-top"><span class="subject-icon">${escapeHTML(s.icon || icons[i % icons.length])}</span><div><h4 class="subject-name">${escapeHTML(s.name)}</h4><div class="subject-meta">${q ? escapeHTML(courseName(s.semester)) + ' · ' : ''}${escapeHTML(s.description || 'الملازم والمحاضرات الدراسية')}</div></div></div><div class="subject-card-bottom"><span class="pill">${noteCount(s)} ${noteCount(s) === 1 ? 'ملزمة' : 'ملازم'}</span><span class="subject-link">عرض الملازم <span>←</span></span></div>`;
      card.dataset.subject=String(s.id);
      card.setAttribute('aria-expanded','false');
      card.onclick=()=>{
        const expanded=card.getAttribute('aria-expanded')==='true';
        container.querySelector('.inline-notes')?.remove();
        container.querySelector('[aria-expanded="true"]')?.setAttribute('aria-expanded','false');
        if(expanded)return;
        card.setAttribute('aria-expanded','true');
        const panel=document.createElement('section');panel.className='inline-notes';panel.dataset.subject=String(s.id);
        const title=document.createElement('h4');title.textContent='ملازم '+s.name;panel.append(title);
        for(const n of s.notes||[]){
          const file=document.createElement('button');file.type='button';file.textContent=n.title;file.onclick=()=>openFilePreview(n);panel.append(file);
        }
        const all=document.createElement('button');all.type='button';all.textContent='تفاصيل المادة وجميع الأدوات';all.onclick=()=>openSubject(s.id);panel.append(all);card.after(panel);
      };
      container.appendChild(card);
    });
    $('#empty-state').hidden = filtered.length > 0;
    container.hidden = filtered.length === 0;
    const more = $('#subjects-more-wrap'), moreButton = $('#subjects-show-all');
    if (more && moreButton) {
      more.hidden = Boolean(q) || filteredAll.length <= 6;
      moreButton.textContent = showAllSubjects ? 'عرض أقل' : `عرض الكل (${filteredAll.length})`;
      moreButton.setAttribute('aria-expanded', String(showAllSubjects));
    }
  }
  $('#subjects-show-all')?.addEventListener('click', () => {
    showAllSubjects = !showAllSubjects;
    renderSubjects();
  });
  function openSubject(id) {
    currentSubject = subjects.find((s) => s.id === id);
    if (!currentSubject) return;
    $('#subject-work').href = 'course-work.html?subject='+encodeURIComponent(currentSubject.id);
    const shareButton = $('#riwaq-subject-share');
    if (shareButton) {
      const shareUrl = new URL('index.html', location.href);
      shareUrl.searchParams.set('subject', String(currentSubject.id));
      shareButton.onclick = async () => {
        const payload = { title: 'مادة ' + currentSubject.name + ' | رِواق', text: 'افتح مادة ' + currentSubject.name + ' وملازمها مباشرة عبر رِواق:', url: shareUrl.href };
        try {
          if (navigator.share) await navigator.share(payload);
          else if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(shareUrl.href);
            showToast('تم نسخ رابط المادة وملازمها.');
          } else {
            const helper = document.createElement('textarea'); helper.value = shareUrl.href;
            helper.setAttribute('readonly',''); helper.style.position='fixed'; helper.style.opacity='0';
            document.body.append(helper); helper.select();
            const copied = document.execCommand('copy'); helper.remove();
            if (!copied) throw new Error('clipboard unavailable');
            showToast('تم نسخ رابط المادة وملازمها.');
          }
        } catch (error) {
          if (error?.name !== 'AbortError') showToast('تعذرت مشاركة الرابط؛ حاول مرة أخرى.');
        }
      };
    }
    $('#dialog-title').textContent = currentSubject.name;
    const subjectDetails = [
      currentSubject.description,
      currentSubject.doctor_name && `الدكتور: ${currentSubject.doctor_name}`,
      currentSubject.room && `القاعة: ${currentSubject.room}`,
    ].filter(Boolean);
    $('#dialog-description').textContent =
      subjectDetails.join(' · ') || 'اختر الملزمة التي تريد فتحها أو تحميلها.';
    const noteBox = $('#dialog-handout-note');
    if (noteBox) {
      noteBox.textContent = String(currentSubject.handout_note || '').trim();
      noteBox.hidden = !noteBox.textContent;
    }
    $('#note-search').value = '';
    renderNotes();
    const dlg = $('#subject-dialog');
    if (!dlg.open) dlg.showModal();
    document.dispatchEvent(
      new CustomEvent('riwaq:subject-open', {
        detail: { id: currentSubject.id, name: currentSubject.name },
      }),
    );
    setRecent({
      id: currentSubject.id,
      name: currentSubject.name,
      semester: currentSubject.semester,
      icon: currentSubject.icon || '▤',
      accent: currentSubject.accent || accentColors[0],
    });
  }
  function restoreReaderPosition() {
    const state = history.state?.riwaqReaderReturn;
    if (!state) return false;
    const remaining = { ...history.state };
    delete remaining.riwaqReaderReturn;
    history.replaceState(remaining, '');
    if (state.scopeKey !== window.RiwaqAcademic?.cacheKey()) return false;
    $('#global-search').value = state.search || '';
    $('#search-all-courses').checked = Boolean(state.allCourses);
    if (Number.isFinite(state.semester)) semester = state.semester;
    render();
    if(state.inlineId)Array.from(document.querySelectorAll('.subject-card')).find(c=>c.dataset.subject===state.inlineId)?.click();
    const subject = subjects.find((entry) => entry.id === state.subjectId);
    const dialog = $('#subject-dialog');
    if (subject) {
      openSubject(subject.id);
      $('#note-search').value = state.noteSearch || '';
      renderNotes();
    }
    requestAnimationFrame(() => {
      window.scrollTo({ top: state.pageScroll || 0, behavior: 'instant' });
      if (!subject) return;
      dialog.scrollTop = state.dialogScroll || 0;
      const trigger = [...dialog.querySelectorAll('[data-open]')].find((item) => item.dataset.open === state.noteId);
      trigger?.focus({ preventScroll: true });
    });
    return true;
  }

  window.addEventListener('pageshow', (event) => {
    if (event.persisted) restoreReaderPosition();
  });

  function openFilePreview(note) {
    if (!note?.drive_url && !note?.riwaq_upload_path) {
      showToast('رابط الملزمة غير متوفر.');
      return;
    }
    sessionStorage.setItem(
      'riwaq-reader-note',
      JSON.stringify({
        id: note.id,
        title: note.title,
        drive_url: note.drive_url,
        contributor_title: note.contributor_title,
        scopeKey: window.RiwaqAcademic?.cacheKey(),
      }),
    );
    const dialog = $('#subject-dialog');
    history.replaceState({
      ...history.state,
      riwaqReaderReturn: {
        scopeKey: window.RiwaqAcademic?.cacheKey(),
        inlineId: document.querySelector('.inline-notes')?.dataset.subject,
        subjectId: dialog.open ? currentSubject?.id : null,
        noteId: String(note.id),
        semester,
        search: $('#global-search').value,
        allCourses: $('#search-all-courses').checked,
        noteSearch: $('#note-search').value,
        pageScroll: scrollY,
        dialogScroll: dialog.scrollTop,
      },
    }, '');
    location.href = 'reader.html?note=' + encodeURIComponent(String(note.id));
  }
  // v28: compact local favorites, no extra profile tracking or intrusive reminders.
  const v28Read = (key) => {
    try {
      return JSON.parse(localStorage.getItem(key) || 'null');
    } catch {
      return null;
    }
  };
  const inStudentPreview = new URLSearchParams(location.search).get('preview') === '1';
  let favoriteAccount = null,
    favoriteIds = new Set(),
    favoriteFetch = 0;
  const favoriteWrites = new Set();
  function v28Favs() {
    if (inStudentPreview) return [];
    if (currentUser) {
      if (favoriteAccount !== currentUser.id) return [];
      return subjects
        .flatMap((subject) => subject.notes || [])
        .filter((note) => favoriteIds.has(String(note.id)));
    }
    const saved = v28Read('riwaq-note-favorites');
    return Array.isArray(saved) ? saved : [];
  }
  // مزامنة الملازم المفضلة
  async function loadAccountFavorites(account) {
    const request = ++favoriteFetch;
    if (favoriteAccount !== account) favoriteIds.clear();
    favoriteAccount = account;
    v28RenderLibrary();
    renderNotes();
    if (!account || !db) return;
    const ids = new Set();
    for (let offset = 0; ; offset += 200) {
      const result = await db
        .from('favorites')
        .select('note_id')
        .eq('user_id', account)
        .order('note_id')
        .range(offset, offset + 199);
      if (result.error || request !== favoriteFetch || currentUser?.id !== account) return;
      const page = result.data || [];
      page.forEach((row) => ids.add(String(row.note_id)));
      if (page.length < 200) break;
    }
    favoriteIds = ids;
    v28RenderLibrary();
    renderNotes();
  }
  async function saveFavorite(note, add, button) {
    if (inStudentPreview) return;
    const id = String(note.id);
    const account = currentUser?.id;
    const key = (account || 'guest') + ':' + id;
    if (favoriteWrites.has(key)) return;
    favoriteWrites.add(key);
    button.disabled = true;
    try {
      if (account && db) {
        const table = db.from('favorites');
        const result = await (add
          ? table.upsert(
              { user_id: account, note_id: id },
              { onConflict: 'user_id,note_id', ignoreDuplicates: true },
            )
          : table.delete().eq('user_id', account).eq('note_id', id));
        if (result.error) throw result.error;
        if (currentUser?.id !== account) return;
        // A fresh read also includes any concurrent favorite update from another device.
        await loadAccountFavorites(account);
      } else {
        const next = v28Favs().filter((item) => String(item.id) !== id);
        if (add) next.push({ id, title: note.title, drive_url: note.drive_url });
        localStorage.setItem('riwaq-note-favorites', JSON.stringify(next.slice(-30)));
        v28RenderLibrary();
        renderNotes();
      }
    } catch {
      showToast('تعذّر حفظ المفضلة. حاول مرة ثانية.');
    } finally {
      favoriteWrites.delete(key);
      button.disabled = false;
    }
  }
  function v28RenderLibrary() {
    const host = $('#v28-library-shortcuts'),
      last = $('#v28-last-note'),
      favs = $('#v28-favorites');
    if (!host) return;
    const scopedIds = new Set(subjects.flatMap((s) => (s.notes || []).map((n) => String(n.id))));
    const oldRecent = inStudentPreview ? null : v28Read('riwaq-last-note');
    const recent = oldRecent && scopedIds.has(String(oldRecent.id)) ? oldRecent : null;
    const list = v28Favs().filter((x) => scopedIds.has(String(x.id)));
    host.hidden = !(recent || list.length);
    last.hidden = !recent;
    if (recent)
      last.innerHTML = `<strong>آخر ملزمة فتحتها</strong><span>${escapeHTML(recent.title || 'ملزمة')}</span><button type="button" data-v28-last>فتح مجددًا</button>`;
    favs.innerHTML = list.length
      ? `<h4>الملازم المفضلة</h4>` +
        list
          .map(
            (x) =>
              `<div><span>${escapeHTML(x.title)}</span><button type="button" data-v28-fav-open="${escapeHTML(x.id)}">فتح</button><button type="button" data-v28-fav-remove="${escapeHTML(x.id)}">إزالة</button></div>`,
          )
          .join('')
      : '';
    host
      .querySelectorAll('[data-v28-last]')
      .forEach((b) => (b.onclick = () => v28OpenSaved(recent)));
    host
      .querySelectorAll('[data-v28-fav-open]')
      .forEach(
        (b) =>
          (b.onclick = () => v28OpenSaved(list.find((x) => String(x.id) === b.dataset.v28FavOpen))),
      );
    host
      .querySelectorAll('[data-v28-fav-remove]')
      .forEach(
        (button) =>
          (button.onclick = () => saveFavorite({ id: button.dataset.v28FavRemove }, false, button)),
      );
  }
  function v28OpenSaved(item) {
    if (!subjects.some((s) => (s.notes || []).some((n) => String(n.id) === String(item?.id))))
      return showToast('هذه الملزمة ليست ضمن مسارك الدراسي الحالي.');
    if (
      item?.drive_url &&
      /^https:\/\/(drive\.google\.com|docs\.google\.com)\//.test(item.drive_url)
    )
      openFilePreview(item);
    else showToast('رابط الملزمة غير متوفر. افتح المادة مرة أخرى.');
  }
  function v28TrackNote(note) {
    if (inStudentPreview) return;
    const entry = {
      id: String(note.id),
      title: note.title || 'ملزمة',
      drive_url: note.drive_url || '',
    };
    localStorage.setItem('riwaq-last-note', JSON.stringify(entry));
    v28RenderLibrary();
    if (currentUser && db)
      db.from('user_activity')
        .insert({
          user_id: currentUser.id,
          event_type: 'open_note',
          details: String(note.title || 'ملزمة').slice(0, 150),
        })
        .then(({ error }) => {
          if (error) window.RiwaqDebug?.warn('Activity not recorded', error.message);
        });
  }
  // عرض الملازم وفتحها
  function renderNotes() {
    if (!currentSubject) return;
    const q = $('#note-search').value.trim().toLocaleLowerCase('ar');
    const notes = (currentSubject.notes || []).filter(
      (n) => !q || `${n.title} ${n.description || ''}`.toLocaleLowerCase('ar').includes(q),
    );
    $('#dialog-note-count').textContent = `${notes.length} ملازم`;
    const marked = new Set(v28Favs().map((item) => String(item.id)));
    $('#notes-list').innerHTML = notes
      .map((note) => {
        const id = escapeHTML(note.id);
        const title = escapeHTML(note.title);
        const description = escapeHTML(note.description || 'ملزمة دراسية');
        const cover = /^https:\/\//.test(note.cover_url || '')
          ? `<img loading="lazy" class="rv46-note-cover" src="${escapeHTML(note.cover_url)}" alt="غلاف ${title}">`
          : '<div class="file-icon">PDF</div>';
        const updated = note.updated_at
          ? ' · تحديث ' + escapeHTML(new Date(note.updated_at).toLocaleDateString('ar-IQ', {day:'2-digit',month:'2-digit',year:'numeric',timeZone:'Asia/Baghdad'}))
          : '';
        const favorite = marked.has(String(note.id)) ? '★ إزالة المفضلة' : '☆ مفضلة';
        return `
                <article class="note-row">
                    ${cover}
                    <div class="note-info">
                        <strong>${title}</strong>
                        <small>${description}${updated}</small>
                        ${note.contributor_title ? `<small>آخر مساهمة: ${escapeHTML(note.contributor_title)}</small>` : ''}
                    </div>
                    <div class="note-actions">
                        <button class="note-action primary" data-open="${id}">معاينة الملزمة</button>
                        <button class="note-action" data-v28-favorite="${id}">${favorite}</button>
                        <button class="note-action" data-copy="${id}">نسخ الرابط</button>
                    </div>
                </article>`;
      })
      .join('');
    $('#notes-empty').hidden = notes.length > 0;
    if (inStudentPreview)
      $('#notes-list')
        .querySelectorAll('[data-v28-favorite]')
        .forEach((button) => (button.hidden = true));
    $('#notes-list')
      .querySelectorAll('[data-open]')
      .forEach((btn) =>
        btn.addEventListener('click', () => {
          const n = notes.find((x) => String(x.id) === btn.dataset.open);
          if (n?.riwaq_upload_path || (n?.drive_url && /^https:\/\/(drive\.google\.com|docs\.google\.com)\//.test(n.drive_url)) ||
              (n?.drive_url && /^https:\/\/[^?#]+\.pdf(?:[?#]|$)/i.test(n.drive_url))) {
            openFilePreview(n);
            v28TrackNote(n);
          } else showToast('رابط الملزمة غير مضاف أو غير صالح.');
        }),
      );
    $('#notes-list')
      .querySelectorAll('[data-v28-favorite]')
      .forEach((b) =>
        b.addEventListener('click', () => {
          const n = notes.find((x) => String(x.id) === b.dataset.v28Favorite);
          if (!n) return;
          const already = v28Favs().some((item) => String(item.id) === String(n.id));
          saveFavorite(n, !already, b);
        }),
      );
    $('#notes-list')
      .querySelectorAll('[data-copy]')
      .forEach((btn) =>
        btn.addEventListener('click', async () => {
          const n = notes.find((x) => String(x.id) === btn.dataset.copy);
          if (!n) return;
          try {
            const target = new URL('reader.html',location.href);
            target.searchParams.set('note',n.id);
            await navigator.clipboard.writeText(target.href);
            showToast('تم نسخ رابط الملزمة.');
          } catch {
            showToast('تعذر النسخ تلقائياً؛ افتح الملزمة وانسخ رابطها.');
          }
        }),
      );
  }
  function renderRecent() {
    const list = getRecent().filter((x) => subjects.some((s) => String(s.id) === String(x.id))),
      section = $('#recent-section');
    section.hidden = !list.length;
    $('#recent-list').innerHTML = list
      .map(
        (x) =>
          `<button class="recent-item" data-recent="${escapeHTML(x.id)}"><span class="subject-icon" style="--card-accent:${escapeHTML(x.accent || accentColors[0])}">${escapeHTML(x.icon || '▤')}</span><span><strong>${escapeHTML(x.name)}</strong><small>${escapeHTML(courseName(x.semester))} · فتح المادة</small></span></button>`,
      )
      .join('');
    $('#recent-list')
      .querySelectorAll('[data-recent]')
      .forEach((b) => b.addEventListener('click', () => openSubject(b.dataset.recent)));
  }
  $('#semester-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-semester]');
    if (!b) return;
    semester = Number(b.dataset.semester);
    showAllSubjects = false;
    renderCourseTabs();
    renderSubjects();
  });
  $('#search-all-courses')?.addEventListener('change', renderSubjects);
  $('#global-search').addEventListener('input', renderSubjects);
  $('#home-search-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!getSearch()) {
      $('#global-search').focus();
      return;
    }
    renderSubjects();
    $('#semester-title').focus();
  });
  $('#clear-search').addEventListener('click', () => {
    $('#global-search').value = '';
    renderSubjects();
    $('#global-search').focus();
  });
  $('#reset-search').addEventListener('click', () => {
    $('#global-search').value = '';
    renderSubjects();
  });
  document.querySelectorAll('[data-view]').forEach((b) =>
    b.addEventListener('click', () => {
      view = b.dataset.view;
      localStorage.setItem('riwaq-view', view);
      document
        .querySelectorAll('[data-view]')
        .forEach((x) => x.classList.toggle('active', x === b));
      renderSubjects();
    }),
  );
  $('#close-dialog').addEventListener('click', () => $('#subject-dialog').close());
  $('#subject-dialog').addEventListener('click', (e) => {
    if (e.target === $('#subject-dialog')) $('#subject-dialog').close();
  });
  $('#note-search').addEventListener('input', renderNotes);
  $('#clear-recent').addEventListener('click', () => {
    localStorage.removeItem('riwaq-recent');
    renderRecent();
  });
  // قائمة الطالب. النافذة الأصلية تدير التركيز والإغلاق بلوحة المفاتيح.
  const drawer = $('#tools-drawer');
  const drawerOpen = $('#tools-menu-open');
  function closeToolsDrawer() {
    if (drawer.open) drawer.close();
  }
  drawerOpen.addEventListener('click', () => {
    if (!drawer.open) drawer.showModal();
    drawerOpen.setAttribute('aria-expanded', 'true');
  });
  drawer.addEventListener('close', () => drawerOpen.setAttribute('aria-expanded', 'false'));
  drawer.addEventListener('click', (event) => {
    if (event.target !== drawer) return;
    const rect = drawer.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right) closeToolsDrawer();
  });
  $('#tools-menu-close').addEventListener('click', closeToolsDrawer);
  $('#drawer-courses-link')?.addEventListener('click', closeToolsDrawer);
  $('#image-pdf-open').addEventListener('click', () => {
    closeToolsDrawer();
    $('#image-pdf-dialog').showModal();
  });
  function applyTheme(choice, save = true) {
    if (save) window.RiwaqTheme.set(choice);
    document.querySelectorAll('[data-theme-choice]').forEach((b) => {
      const active = b.dataset.themeChoice === choice;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
    });
  }
  applyTheme(window.RiwaqTheme.get(), false);
  document
    .querySelectorAll('[data-theme-choice]')
    .forEach((b) => b.addEventListener('click', () => applyTheme(b.dataset.themeChoice)));
  document
    .querySelectorAll('[data-view]')
    .forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  if (new URLSearchParams(location.search).get('preview') !== '1') initializeAuth();
  initImageToPdf();
  loadData();
  if (
    'serviceWorker' in navigator &&
    (location.protocol === 'https:' ||
      location.hostname === 'localhost' ||
      location.hostname === '127.0.0.1')
  ) {
    navigator.serviceWorker
      .register('./sw.js', { updateViaCache: 'none' })
      .catch((err) => window.RiwaqDebug?.warn('Offline cache unavailable', err));
  }
  // ملخص الحساب في الهيدر ونافذة الحساب.
  let avatarRequest = 0;
  async function setAvatar(stored, user) {
    const request = ++avatarRequest;
    const url = await window.RiwaqAvatar.url(db, stored, user?.id);
    if (request !== avatarRequest || currentUser?.id !== user?.id) return;
    const headerAvatar = $('#account-avatar');
    const accountAvatar = $('#account-panel-avatar');
    for (const el of [headerAvatar, accountAvatar]) {
      if (!el) continue;
      el.style.backgroundImage = url ? `url("${url}")` : '';
      el.classList.toggle('has-photo', Boolean(url));
      if (!url)
        el.textContent = (user?.user_metadata?.display_name || user?.email || '♙').trim().charAt(0);
      else el.textContent = '';
    }
  }
  async function loadAccountSummary(showTitle = false) {
    if (!currentUser || !db) return;
    const account = currentUser.id;
    const { data } = await db
      .from('profiles')
      .select('group_code,avatar_url,display_name,job_title')
      .eq('id', account)
      .maybeSingle();
    if (!data || currentUser?.id !== account) return;
    const g = String(data.group_code || '').toUpperCase();
    if (/^[A-Z0-9_-]{1,15}$/.test(g)) setStudentGroup(g);
    setAvatar(data.avatar_url || '', currentUser);
    if (data.display_name) $('#account-panel-name').textContent = data.display_name;
    if (showTitle && data.job_title) {
      $('#account-panel-job-title').textContent = data.job_title;
      $('#account-panel-job-title').hidden = false;
    }
    return data.display_name;
  }
  v28RenderLibrary();
  // Both drawer actions open the same working feedback form; report preselects its category.
  function openFeedback(category) {
    closeToolsDrawer();
    const dialog = $('#suggestion-dialog');
    if (!dialog) return;
    $('#suggestion-kind').value = category;
    $('#suggestion-message').textContent = '';
    if (!dialog.open) dialog.showModal();
    setTimeout(() => $('#suggestion-text')?.focus(), 0);
  }
  $('#drawer-suggestion-open')?.addEventListener('click', () => openFeedback('اقتراح'));
  $('#v26-report-open')?.addEventListener('click', () => openFeedback('بلاغ عن خطأ'));
  $('#suggestion-close')?.addEventListener('click', () => $('#suggestion-dialog')?.close());
  $('#suggestion-dialog')?.addEventListener('click', (e) => {
    if (e.target.id === 'suggestion-dialog') e.target.close();
  });
  $('#student-suggestion-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = $('#suggestion-message'),
      kind = $('#suggestion-kind').value,
      body = $('#suggestion-text').value.trim();
    if (body.length < 3 || body.length > 1000) {
      msg.textContent = 'اكتب ملاحظة من 3 إلى 1000 حرف.';
      return;
    }
    if (!db) {
      msg.textContent = 'تعذر الإرسال: قاعدة البيانات غير متصلة.';
      return;
    }
    if (!currentUser) {
      msg.textContent = 'سجّل الدخول لإرسال الملاحظة.';
      return;
    }
    const form = e.currentTarget;
    const submit = form.querySelector('button[type="submit"]');
    if (submit.disabled) return;
    submit.disabled = true;
    let path = null;
    try {
      const file = $('#suggestion-image')?.files?.[0];
      if (file) {
        const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[file.type];
        if (!ext || file.size > 3 * 1024 * 1024) {
          msg.textContent = 'الصورة يجب أن تكون JPG أو PNG أو WebP وبحجم لا يتجاوز 3 MB.';
          return;
        }
        path = currentUser.id + '/' + crypto.randomUUID() + '.' + ext;
        msg.textContent = 'جارٍ رفع الصورة وإرسال الملاحظة...';
        const uploaded = await window.RiwaqStorageUpload.upload(
          db, 'riwaq-feedback-private', path, file, $('#suggestion-image'),
        );
        if (uploaded.error) {
          msg.textContent = 'تعذّر رفع الصورة. تحقّق من نوعها أو أرسل الملاحظة بدون مرفق.';
          return;
        }
      }
      const { error } = await db.from('student_suggestions').insert({
        user_id: currentUser.id, category: kind, message: body, screenshot_path: path,
      });
      if (error) {
        if (path) await db.storage.from('riwaq-feedback-private').remove([path]);
        msg.textContent = error.code === 'PT429'
          ? 'بلغت حد إرسال الملاحظات. حاول لاحقًا.'
          : 'تعذّر إرسال الملاحظة. تحقّق من الاتصال وحاول مجددًا.';
        return;
      }
      msg.textContent = 'وصلت ملاحظتك، شكرًا لمساهمتك!';
      form.reset();
    } catch {
      msg.textContent = 'تعذّر إكمال الإرسال. تحقّق من الاتصال وحاول مجددًا.';
    } finally {
      submit.disabled = false;
    }
  });
})();
