(() => {
  'use strict';
  const box = document.getElementById('audit-results');
  async function run() {
    box.replaceChildren();
    const cfg = window.PORTAL_CONFIG || {};
    const checks = [
      [
        'اتصال HTTPS',
        location.protocol === 'https:' ||
          location.hostname === 'localhost' ||
          location.hostname === '127.0.0.1',
      ],
      ['عنوان Supabase موجود', !!cfg.SUPABASE_URL],
      ['مفتاح Supabase العام موجود', !!cfg.SUPABASE_ANON_KEY],
      ['بيئة تثبيت التطبيق مدعومة', 'serviceWorker' in navigator],
      ['اتصال إنترنت ظاهر', navigator.onLine],
    ];
    try {
      const m = await fetch('../public/manifest.webmanifest', { cache: 'no-store' });
      checks.push(['ملف manifest قابل للتحميل', m.ok]);
    } catch {
      checks.push(['ملف manifest قابل للتحميل', false]);
    }
    try {
      const w = await navigator.serviceWorker.getRegistration('../public/');
      checks.push(['Service Worker مسجّل', !!w]);
    } catch {
      checks.push(['Service Worker مسجّل', false]);
    }
    for (const [name, ok] of checks) {
      const row = document.createElement('div');
      row.className = 'item';
      row.textContent = (ok ? '✓ ' : '! ') + name;
      row.style.color = ok ? '#b1f0c8' : '#ffd3a8';
      box.append(row);
    }
    const p = document.createElement('p');
    p.textContent =
      'الفحوص لا تتحقق من أمان RLS أو صحة النسخ الاحتياطية أو تسليم Push لجميع الأجهزة.';
    box.append(p);
  }
  document.getElementById('audit-run').onclick = run;
  run();
})();
