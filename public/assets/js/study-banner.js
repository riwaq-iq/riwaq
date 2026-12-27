(() => {
  'use strict';
  const current = new URL(location.href);
  const preview = current.searchParams.get('preview') === '1';
  try {
    if (preview && window.top !== window && sessionStorage.getItem('riwaq-admin-preview')) return;
    if (preview) {
      current.searchParams.delete('preview');
      history.replaceState(null, '', current);
    }
  } catch {}
  const authReturn =
    current.searchParams.has('code') ||
    current.searchParams.has('error') ||
    /(?:access_token|refresh_token|type=recovery)=/.test(current.hash);
  if (current.searchParams.get('view') === 'teacher') return; // عرض التدريسي في الحضور
  const settings = current.pathname.endsWith('/settings.html');
  if (settings && (authReturn || current.hash === '#password-reset')) return;
  const recovery = /(?:^#|&)type=recovery(?:&|$)/.test(current.hash);
  if (recovery) {
    const reset = new URL('settings.html', current);
    reset.hash = current.hash;
    location.replace(reset.href);
    return;
  }
  try {
    const prefs = JSON.parse(localStorage.getItem('riwaq-study-preferences') || 'null');
    if (
      String(prefs?.name || '').trim().length >= 2 &&
      prefs?.department_id &&
      prefs.stage_id &&
      prefs.group_id &&
      ['morning', 'evening'].includes(prefs.shift)
    ) {
      try {
        let signed = false;
        for (let i = 0; i < localStorage.length; i++) if (/^sb-.*-auth-token$/.test(localStorage.key(i))) signed = true;
        const hinted = localStorage.getItem('riwaq-owner-hint') === '1' || localStorage.getItem('riwaq-teacher-hint') === '1';
        if (signed && !hinted && !sessionStorage.getItem('riwaq-profile-ok')) {
          document.documentElement.style.visibility = 'hidden'; // يُكشف بعد التحقق من الملف الشخصي
          setTimeout(() => { document.documentElement.style.visibility = ''; }, 6000);
        }
      } catch {}
      return;
    }
  } catch {}
  // حسابات الإدارة والتدريسيين ليس لها مسار دراسي: لا تُحوَّل لصفحة الترحيب (كان هذا يسبّب حلقة تحويل لا تنتهي).
  let loopBlocked = false;
  try {
    let hasSession = false;
    for (let i = 0; i < localStorage.length; i++) if (/^sb-.*-auth-token$/.test(localStorage.key(i))) hasSession = true;
    if (hasSession && (localStorage.getItem('riwaq-owner-hint') === '1' || localStorage.getItem('riwaq-teacher-hint') === '1')) return;
    // قاطع حلقات: ثلاث تحويلات خلال 15 ثانية = نتوقف ونعرض الصفحة.
    const now = Date.now();
    const log = JSON.parse(sessionStorage.getItem('riwaq-setup-redirects') || '[]').filter((t) => now - t < 15000);
    if (log.length >= 3) loopBlocked = true;
    else log.push(now);
    sessionStorage.setItem('riwaq-setup-redirects', JSON.stringify(log));
  } catch {}
  const setup = new URL('study-setup.html', current);
  const returnTo = new URL(current);
  if (authReturn) {
    for (const key of ['code', 'error', 'error_code', 'error_description']) {
      if (current.searchParams.has(key)) setup.searchParams.set(key, current.searchParams.get(key));
      returnTo.searchParams.delete(key);
    }
    if (/(?:access_token|refresh_token)=/.test(current.hash)) {
      setup.hash = current.hash;
      returnTo.hash = '';
    }
  }
  setup.searchParams.set('return', returnTo.href);
  if (loopBlocked) {
    // لا نسمح بالتصفح بدون اسم ومسار: نعرض شاشة إكمال إلزامية بدل كشف الصفحة.
    const show = () => {
      document.documentElement.style.visibility = '';
      const wall = document.createElement('div');
      wall.setAttribute('role', 'alertdialog');
      wall.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;padding:24px;text-align:center;background:#0b1020;color:#fff;font:16px/1.9 system-ui,sans-serif';
      const box = document.createElement('div');
      const text = document.createElement('p');
      text.textContent = 'لاستخدام رِواق اكتب اسمك واختر مسارك الدراسي أولاً.';
      const link = document.createElement('a');
      link.href = setup.href;
      link.textContent = 'إكمال البيانات';
      link.style.cssText = 'display:inline-block;margin-top:8px;padding:10px 22px;border-radius:999px;background:#6366f1;color:#fff;text-decoration:none;font-weight:700';
      box.append(text, link);
      wall.append(box);
      document.body.append(wall);
    };
    if (document.body) show(); else document.addEventListener('DOMContentLoaded', show);
    return;
  }
  location.replace(setup.href);
})();
