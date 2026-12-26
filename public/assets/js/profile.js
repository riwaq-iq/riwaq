(() => {
  'use strict';
  const $ = (s) => document.querySelector(s) || document.createElement('div'),
    msg = $('#profile-edit-message'),
    loading = $('#profile-loading');
  const db = window.RiwaqSettingsClient;
  let user = null;
  let oldAvatar = '';
  let removeAvatar = false;
  let objectUrl = '';
  function clearPreview() {
    if (!objectUrl) return;
    URL.revokeObjectURL(objectUrl);
    objectUrl = '';
  }
  let avatarRequest = 0;
  async function showAvatar(stored) {
    const request = ++avatarRequest;
    const url = await window.RiwaqAvatar.url(db, stored, user?.id);
    if (request !== avatarRequest) return;
    for (const el of [$('#profile-photo-preview')]) {
      if (!el) continue;
      el.style.backgroundImage = Boolean(url) ? `url("${url}")` : '';
      el.classList.toggle('has-photo', Boolean(url));
      el.textContent = Boolean(url)
        ? ''
        : (user?.user_metadata?.display_name || user?.email || 'ط')[0];
    }
  }
  async function start() {
    if (!db) {
      loading.textContent = 'الحساب غير متاح حاليًا.';
      return;
    }
    const {
      data: { session },
    } = await db.auth.getSession();
    user = session?.user;
    if (user?.user_metadata?.riwaq_guest_conversion_pending === true) {
      const refreshed = await db.auth.refreshSession();
      if (!refreshed.error && refreshed.data?.user) user = refreshed.data.user;
      else {
        const current = await db.auth.getUser();
        if (!current.error && current.data?.user) user = current.data.user;
      }
    }
    if (!user) {
      loading.hidden = true;
      $('#profile-login-required').hidden = false;
      return;
    }
    const guestUpgrade = $('#profile-guest-upgrade');
    const guestEmailForm = $('#profile-guest-upgrade-email-form');
    const guestPasswordForm = $('#profile-guest-upgrade-password-form');
    const normalEmailForm = $('#profile-email-form');
    const guestConversionPending = user.user_metadata?.riwaq_guest_conversion_pending === true;
    if (user.is_anonymous || guestConversionPending) {
      if (guestUpgrade) guestUpgrade.hidden = false;
      if (normalEmailForm) normalEmailForm.hidden = true;
      if (guestEmailForm) guestEmailForm.hidden = !user.is_anonymous;
      if (guestPasswordForm) guestPasswordForm.hidden = user.is_anonymous;
      if (!user.is_anonymous && guestPasswordForm) {
        const status = $('#profile-guest-upgrade-password-status');
        if (status) status.textContent = 'تم تأكيد البريد. أنشئ كلمة مرور لإكمال التحويل.';
      }
    } else if (guestUpgrade) {
      guestUpgrade.hidden = true;
    }
    $('#profile-account-name').textContent =
      user.user_metadata?.display_name || user.email?.split('@')[0] || 'الطالب';
    $('#profile-account-email').textContent = user.email || '';
    let { data, error } = await db
      .from('profiles')
      .select('display_name,bio,avatar_url,phone,username')
      .eq('id', user.id)
      .maybeSingle();
    if (error) {
      const fallback = await db
        .from('profiles')
        .select('display_name,department,group_code')
        .eq('id', user.id)
        .maybeSingle();
      data = fallback.data;
    }
    data = data || {};
    const name = data.display_name || user.user_metadata?.display_name || '';
    $('#profile-edit-name').value = name;
    if (name) $('#profile-account-name').textContent = name;
    $('#profile-edit-bio').value = data.bio || '';
    $('#profile-edit-phone').value = data.phone || '';
    $('#profile-edit-username').value = data.username || '';
    oldAvatar = data.avatar_url || '';
    loading.hidden = true;
    $('#profile-panel').hidden = false;
    void showAvatar(oldAvatar);
  }
  $('#profile-photo-file').addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (
      !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
      file.size > 2 * 1024 * 1024
    ) {
      msg.textContent = 'الصورة بصيغة JPG أو PNG أو WebP وبحجم لا يزيد عن 2MB.';
      e.target.value = '';
      return;
    }
    removeAvatar = false;
    avatarRequest += 1;
    clearPreview();
    objectUrl = URL.createObjectURL(file);
    $('#profile-photo-preview').style.backgroundImage = `url("${objectUrl}")`;
    $('#profile-photo-preview').classList.add('has-photo');
    $('#profile-photo-preview').textContent = '';
    msg.textContent = 'الصورة جاهزة للحفظ.';
  });
  $('#profile-photo-remove').addEventListener('click', () => {
    clearPreview();
    removeAvatar = true;
    $('#profile-photo-file').value = '';
    showAvatar('');
    msg.textContent = 'اضغط حفظ لتأكيد إزالة الصورة.';
  });
  $('#profile-edit-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!db || !user) return;
    const btn = e.submitter || e.currentTarget.querySelector('[type="submit"]');
    btn.disabled = true;
    msg.textContent = 'جارٍ الحفظ...';
    try {
      const displayName = $('#profile-edit-name').value.trim();
      if (!displayName) throw Error('اكتب الاسم الكامل.');
      const username = $('#profile-edit-username')?.value.trim() || null;
      if (username && !/^[a-zA-Z0-9_]{3,30}$/.test(username))
        throw Error('اسم المستخدم 3 إلى 30 حرفًا إنجليزيًا أو رقمًا أو شرطة سفلية فقط.');
      const extras = {
        bio: $('#profile-edit-bio').value.trim(),
        phone: $('#profile-edit-phone')?.value.trim() || '',
        username,
      };
      const result = await db
        .from('profiles')
        .update({ display_name: displayName, ...extras })
        .eq('id', user.id)
        .select('id');
      if (result.error) {
        window.RiwaqDebug?.error('Profile save error', result.error);
        throw Error(
          'تعذّر حفظ معلومات الحساب. تأكد من تحديث قاعدة البيانات أو تواصل مع مسؤول الموقع.',
        );
      }
      if (!result.data?.length)
        throw Error('تعذّر حفظ المعلومات. تواصل مع إدارة رِواق إذا استمرت المشكلة.');
      const metadata = await db.auth.updateUser({ data: { display_name: displayName } });
      if (metadata.error) window.RiwaqDebug?.warn('Auth metadata update failed', metadata.error);
      $('#profile-account-name').textContent = displayName;
      let avatar = removeAvatar ? '' : oldAvatar;
      const f = $('#profile-photo-file').files?.[0];
      if (f) {
        const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[f.type],
          path = `${user.id}/avatar-${Date.now()}.${ext}`;
        const r = await window.RiwaqStorageUpload.upload(
          db, 'riwaq-avatars', path, f, $('#profile-photo-file'),
        );
        if (r.error)
          throw Error('تم حفظ المعلومات لكن تعذّر رفع الصورة. جرّب صورة أصغر أو تواصل مع الإدارة.');
        avatar = path;
      }
      if (avatar !== oldAvatar) {
        const saved = await db
          .from('profiles')
          .update({ avatar_url: avatar })
          .eq('id', user.id)
          .select('id');
        if (saved.error || !saved.data?.length)
          throw Error('تم حفظ المعلومات، لكن تعذّر ربط الصورة بالحساب. تواصل مع إدارة رِواق.');
      }
      oldAvatar = avatar;
      removeAvatar = false;
      clearPreview();
      void showAvatar(avatar);
      $('#profile-photo-file').value = '';
      msg.textContent = 'تم حفظ ملفك الشخصي بنجاح.';
    } catch (err) {
      window.RiwaqDebug?.error(err);
      msg.textContent = err.message || 'تعذر حفظ الملف';
    } finally {
      btn.disabled = false;
    }
  });
  $('#profile-guest-upgrade-email-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!db || !user?.is_anonymous) return;
    const button = $('#profile-guest-upgrade-email-submit');
    const status = $('#profile-guest-upgrade-email-status');
    const email = $('#profile-guest-upgrade-email').value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      status.textContent = 'أدخل بريداً إلكترونياً صحيحاً.';
      return;
    }
    button.disabled = true;
    status.textContent = 'جارٍ ربط البريد بالحساب الحالي…';
    try {
      const response = await db.auth.updateUser(
        { email, data: { ...(user.user_metadata || {}), riwaq_guest_conversion_pending: true } },
        { emailRedirectTo: new URL('account.html', location.href).href },
      );
      if (response.error) {
        if (response.error.code === 'email_exists' || /already|exists/i.test(response.error.message || ''))
          throw Error('هذا البريد مرتبط بحساب آخر. سجّل الدخول إلى الحساب الموجود؛ لا ننقل بيانات الزائر تلقائياً إلى حساب آخر حتى لا تختلط بيانات المستخدمين.');
        throw response.error;
      }
      user = response.data?.user || user;
      if (user.is_anonymous === false) {
        guestEmailForm.hidden = true;
        guestPasswordForm.hidden = false;
        status.textContent = 'تم ربط البريد. أكمل بإنشاء كلمة المرور.';
      } else {
        status.textContent = 'أرسلنا رسالة تأكيد إلى بريدك. افتح رابط التأكيد، ثم ارجع إلى صفحة حسابي لإكمال إنشاء كلمة المرور. لا تسجّل الخروج قبل إكمال الخطوة.';
      }
    } catch (error) {
      status.textContent = error.message || 'تعذّر ربط البريد. حاول مرة أخرى.';
    } finally {
      button.disabled = false;
    }
  });

  $('#profile-guest-upgrade-refresh')?.addEventListener('click', async () => {
    const status = $('#profile-guest-upgrade-email-status');
    const button = $('#profile-guest-upgrade-refresh');
    button.disabled = true;
    try {
      const refreshed = await db.auth.refreshSession();
      if (refreshed.error) throw refreshed.error;
      const current = await db.auth.getUser();
      if (current.error) throw current.error;
      user = current.data?.user || user;
      if (user && user.is_anonymous === false && user.user_metadata?.riwaq_guest_conversion_pending === true) {
        $('#profile-guest-upgrade-email-form').hidden = true;
        $('#profile-guest-upgrade-password-form').hidden = false;
        $('#profile-guest-upgrade-password-status').textContent = 'تم تأكيد البريد. أنشئ كلمة المرور لإكمال التحويل.';
      } else {
        status.textContent = 'لم يظهر تأكيد البريد بعد. افتح رابط التأكيد في الرسالة ثم اضغط هذا الزر مرة أخرى.';
      }
    } catch (error) {
      status.textContent = error.message || 'تعذّر تحديث حالة الحساب.';
    } finally {
      button.disabled = false;
    }
  });

  $('#profile-guest-upgrade-password-form')?.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!db) return;
    const status = $('#profile-guest-upgrade-password-status');
    const button = event.currentTarget.querySelector('[type="submit"]');
    const password = $('#profile-guest-upgrade-password').value;
    const confirmPassword = $('#profile-guest-upgrade-password-confirm').value;
    if (password.length < 8) { status.textContent = 'كلمة المرور يجب أن تكون 8 أحرف على الأقل.'; return; }
    if (password !== confirmPassword) { status.textContent = 'كلمتا المرور غير متطابقتين.'; return; }
    button.disabled = true;
    status.textContent = 'جارٍ حفظ كلمة المرور…';
    try {
      const refreshed = await db.auth.refreshSession();
      if (refreshed.error) throw refreshed.error;
      const current = await db.auth.getUser();
      if (current.error) throw current.error;
      if (!current.data?.user || current.data.user.is_anonymous) {
        throw Error('لم يكتمل تأكيد البريد بعد. افتح رسالة التأكيد أولاً، ثم أعد تحميل الصفحة.');
      }
      const saved = await db.auth.updateUser({ password });
      if (saved.error) throw saved.error;
      const clearFlag = await db.auth.updateUser({ data: { riwaq_guest_conversion_pending: null } });
      if (clearFlag.error) window.RiwaqDebug?.warn('Guest conversion flag cleanup failed', clearFlag.error);
      user = clearFlag.data?.user || saved.data?.user || current.data.user;
      $('#profile-guest-upgrade').hidden = true;
      if ($('#profile-email-form')) $('#profile-email-form').hidden = false;
      $('#profile-account-email').textContent = user.email || '';
      status.textContent = 'أصبح حسابك دائماً. بقيت بياناتك ومسارك الدراسي مرتبطة بالحساب نفسه.';
    } catch (error) {
      status.textContent = error.message || 'تعذّر إكمال تحويل الحساب.';
    } finally {
      button.disabled = false;
    }
  });

  $('#profile-email-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!db || !user) return;
    const button = $('#profile-change-email');
    const field = $('#profile-email-message');
    const email = $('#profile-new-email').value.trim();
    if (!confirm('هل تريد إرسال طلب تغيير البريد الإلكتروني؟')) return;
    button.disabled = true;
    try {
      const response = await db.auth.updateUser({ email });
      field.textContent = response.error
        ? 'تعذّر إرسال الطلب. تحقق من العنوان أو حاول لاحقًا.'
        : 'أُرسل طلب تغيير البريد. اتبع رسالة التأكيد التي تصلك.';
    } finally {
      button.disabled = false;
    }
  });
  start().catch((e) => {
    window.RiwaqDebug?.error(e);
    loading.textContent = 'تعذّر تحميل الملف الشخصي. تحقّق من اتصالك.';
  });
})();
