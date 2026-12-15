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
    if (!user) {
      loading.hidden = true;
      $('#profile-login-required').hidden = false;
      return;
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
