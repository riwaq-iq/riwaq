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
    )
      return;
  } catch {}
  // حسابات الإدارة والتدريسيين ليس لها مسار دراسي: لا تُحوَّل لصفحة الترحيب (كان هذا يسبّب حلقة تحويل لا تنتهي).
  try {
    let hasSession = false;
    for (let i = 0; i < localStorage.length; i++) if (/^sb-.*-auth-token$/.test(localStorage.key(i))) hasSession = true;
    if (hasSession && (localStorage.getItem('riwaq-owner-hint') === '1' || localStorage.getItem('riwaq-teacher-hint') === '1')) return;
    // قاطع حلقات: ثلاث تحويلات خلال 15 ثانية = نتوقف ونعرض الصفحة.
    const now = Date.now();
    const log = JSON.parse(sessionStorage.getItem('riwaq-setup-redirects') || '[]').filter((t) => now - t < 15000);
    if (log.length >= 3) return;
    log.push(now);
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
  location.replace(setup.href);
})();
