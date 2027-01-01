/* Public offline shell. Keep settings, accounts and Supabase requests on the network. */
const ROOT = new URL(self.registration.scope);
const CACHE_PREFIX = 'riwaq-shell:' + ROOT.pathname + ':';
const CACHE = CACHE_PREFIX + 'v133-newyear-celebrations-profile-schedule-push-diagnostics';
const CORE = [
  'assets/css/riwaq-v91.css?v=94',
  'assets/css/riwaq-v94.css?v=131',
  'assets/css/v96-mobile-fixes.css?v=97',
  'assets/css/site-header.css?v=93',
  'assets/js/password-meter.js?v=92',
  'assets/js/welcome-motion.js?v=98',
  'assets/js/site-hash-actions.js?v=92',
  'teacher-register.html','assets/js/teacher-register.mjs','assets/js/teacher-cache.mjs',
  'assets/js/roster-file.mjs','assets/js/attendance-sheet-v85.js','assets/css/attendance-v85.css',
  'assets/css/layout-v88.css',
  'assets/css/layout-v87.css?v=87',
  'assets/js/site-nav.js?v=102',
  'assets/css/admin-exams-v109.css?v=128',
  'assets/js/admin-exams-v109.js?v=128',
  'assets/css/admin-celebrations-v110.css?v=133',
  'assets/js/admin-celebrations-v110.js?v=133',
  'assets/css/birthday-celebration-v110.css?v=133',
  'assets/js/new-year-fireworks-v133.js?v=133',
  'assets/js/birthday-celebration-v110.js?v=133',
  'assets/css/study-setup-v110.css?v=110',
  'assets/js/study-setup.js?v=131',
  'assets/css/layout-v90.css?v=90',
  'assets/css/layout-v86.css?v=86',
  'assets/js/appearance.js?v=86',
  'assets/css/riwaq-bg.css?v=86',
  'assets/css/riwaq-glass-layout.css?v=85',
  './',
  'assets/css/day-home.css?v=85',
  'assets/js/absence-notices.js?v=85',
  'assets/js/absence-corrections-v90.js?v=97',
  'assets/js/task-account.js?v=85',
  'assets/js/riwaq-bg.js?v=87',
  'assets/js/rq-bg-switcher.js?v=94',
  'assets/css/rq-bg-gallery.css?v=87',
  'assets/css/riwaq-bits.css?v=87',
  'assets/js/rq-bg-gallery.js?v=87',
  'assets/js/riwaq-bits.js?v=87',
  'assets/vendor/lenis/lenis.min.js?v=87',
  'assets/css/ibm-plex-local.css',
  'assets/fonts/ibm-plex-sans-arabic-arabic-400-normal.woff2',
  'assets/fonts/ibm-plex-sans-arabic-arabic-500-normal.woff2',
  'assets/fonts/ibm-plex-sans-arabic-arabic-600-normal.woff2',
  'assets/fonts/ibm-plex-sans-arabic-arabic-700-normal.woff2',
  'assets/fonts/ibm-plex-sans-arabic-latin-400-normal.woff2',
  'assets/fonts/ibm-plex-sans-arabic-latin-500-normal.woff2',
  'assets/fonts/ibm-plex-sans-arabic-latin-600-normal.woff2',
  'assets/fonts/ibm-plex-sans-arabic-latin-700-normal.woff2',
  'assets/css/v80-interactions.css?v=80',
  'assets/js/security.js?v=80',
  'assets/css/layout-corrections.css?v=1',
  'assets/css/riwaq-release.css?v=77',
  'assets/css/riwaq-motion.css?v=77',
  'assets/js/riwaq-motion.js?v=77',
  'assets/js/upload-controls.js?v=77',
  'assets/js/storage-upload.js?v=80',
  'assets/js/image-to-pdf.mjs?v=77',
  'assets/vendor/pdf-lib/pdf-lib-1.17.1.min.mjs',
  'assets/css/journey-v70.css?v=77',
  'assets/css/uiverse-components.css?v=77',
  'assets/css/campus.css?v=121',
  'assets/css/control-polish.css?v=77',
  'assets/css/daylight.css?v=77',
  'assets/css/home-and-welcome.css?v=77',
  'assets/css/home-book.css?v=77',
  'assets/css/home-motion.css?v=77',
  'assets/css/home-cards.css?v=77',
  'assets/css/home-design.css?v=77',
  'assets/css/home-interactions.css?v=77',
  'assets/css/home-layout.css?v=81.2',
  'assets/css/home-responsive.css?v=77',
  'assets/css/home-status.css?v=77',
  'assets/css/home-utilities.css?v=77',
  'assets/css/launch-polish.css?v=77',
  'assets/css/notifications-and-polls.css?v=77',
  'assets/css/qr-share.css?v=77',
  'assets/css/reader-compact.css?v=77',
  'assets/css/reader-share.css?v=77',
  'assets/css/reader.css?v=93',
  'assets/css/release-ui.css?v=77',
  'assets/css/riwaq-my-edits.css?v=77',
  'assets/css/shared-components.css?v=77',
  'assets/css/site-footer.css?v=98',
  'assets/css/mobile-footer-v99.css?v=99',
  'assets/css/footer-sticky-v100.css?v=101',
  'assets/css/settings-study-alerts-v100.css?v=101',
  'assets/css/auth-and-contact-v100.css?v=100',
  'assets/css/admin-contact-v100.css?v=100',
  'assets/css/permission-editor-v100.css?v=100',
  'assets/css/contact-form-v98.css?v=98',
  'assets/js/contact-form-v100.js?v=102',
  'assets/js/site-chrome.js?v=100',
  'assets/css/site-launch.css?v=77',
  'assets/css/student-announcements.css?v=77',
  'assets/css/student-announcements.css?v=133',
  'assets/css/student-content.css?v=77',
  'assets/css/student-journey.css?v=77',
  'assets/css/student-pages.css?v=77',
  'assets/css/student-tools.css?v=133',
  'assets/css/study-banner.css?v=77',
  'assets/css/study-setup.css?v=86',
  'assets/css/styles.css?v=77',
  'assets/css/typography.css?v=81',
  'assets/css/welcome.css?v=77',
  'assets/js/academic-scope.js',
  'assets/js/academic-scope.js?v=130',
  'assets/js/academic-admin.js?v=108',
  'assets/js/student-accounts-v59.js?v=131',
  'assets/js/admin.js?v=133',
  'assets/js/publication-tools-v60.js?v=133',
  'assets/js/student-detail.js?v=133',
  'assets/css/student-detail.css?v=133',
  'assets/js/campus-admin.js?v=121',
  'assets/js/campus-bulk.js?v=121',
  'assets/js/permission-editor-v59.js?v=100',
  'assets/js/attachments-admin-v41.js?v=100',
  'assets/js/attachments-inline-v43.js?v=100',
  'assets/js/staff-v85.mjs?v=99',
  'assets/js/admin-university-v56.js?v=99',
  'assets/js/app.js?v=131',
  'assets/js/study-setup.js?v=101',
  'assets/js/settings-study-alerts-v100.js?v=101',
  'assets/js/campus-data.js?v=97',
  'assets/js/campus-home.js?v=77',
  'assets/js/campus-offline.js?v=77',
  'assets/js/campus-reader.js?v=90',
  'assets/js/campus.js?v=101',
  'assets/js/experience-v46.js?v=77',
  'assets/js/home-v40.js?v=98',
  'assets/js/inline-index-1.js',
  'assets/js/my-study.js?v=97',
  'assets/js/note-feedback-v46.js?v=77',
  'assets/js/notice-center-v60.js?v=85',
  'assets/js/student-report-notices.js?v=80',
  'assets/js/notifications-public-v50.js?v=85',
  'assets/js/overlays-public-v48.js',
  'assets/js/overlays-public-v48.js?v=133',
  'assets/js/polls-public-v60.js?v=77',
  'assets/js/preview-publications-v58.js?v=77',
  'assets/js/private-avatar-v57.js?v=77',
  'assets/js/pwa-install-v41.js',
  'assets/js/qr-share-v41.js',
  'assets/js/qr-vendor.js',
  'assets/js/reader-share-unified-v45.js?v=77',
  'assets/js/reader.js?v=87',
  'assets/js/reader-note.js?v=90',
  'assets/js/supabase-client.js?v=80',
  'assets/js/release-public-v43.js?v=77',
  'assets/js/site-palette.js?v=77',
  'assets/js/student-guide.js?v=77',
  'assets/js/student-tasks.js?v=128',
  'assets/js/student-schedule-v128.js?v=128',
  'assets/js/profile-gate.js?v=128',
  'assets/js/activity-tracker-v127.js?v=129',
  'assets/js/student-welcome.js?v=86',
  'assets/js/student.js?v=131',
  'assets/js/study-account-sync.js?v=77',
  'assets/js/study-banner.js?v=77',
  'assets/js/study-setup.js?v=93',
  'assets/js/theme.js?v=77',
  'assets/js/v37-preview-lock.js?v=77',
  'assets/js/welcome.js?v=77',
  'assets/vendor/pdfjs/pdf.min.mjs',
  'assets/vendor/supabase/supabase-2.119.0.min.js',
  'assets/vendor/pdfjs/pdf.worker.min.mjs',
  'help.html',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/lucide.svg',
  'index.html',
  'manifest.webmanifest',
  'manifest.webmanifest?v=77',
  'icons/riwaq-book.svg',
  'icons/icon-192.png?v=77',
  'icons/icon-512.png?v=77',
  'icons/icon-maskable-512.png?v=77',
  'my-study.html',
  'reader.html',
  'student-tools.html',
  'study-campus.html',
  'study-setup.html',
];
const PUBLIC_PAGE = /^(?:teacher-register\.html|index\.html|study-setup\.html|student-tools\.html|study-campus\.html|my-study\.html|help\.html|reader\.html|updates\.html)?$/;
const PUBLIC_ASSET = /^(?:assets\/(?:css|fonts|js|vendor\/(?:pdfjs|pdf-lib|supabase|lenis))\/|icons\/|manifest\.webmanifest$)/;
const SAFE_PAGE_PARAMS = new Set(['note','page','saved','subject','slot','room','save','request','reports','mode']);

async function warmShell() {
  const cache = await caches.open(CACHE);
  const results = await Promise.allSettled(CORE.map(async (path) => {
    const request = new Request(new URL(path, ROOT), { cache:'reload' });
    try {
      const response = await fetch(request);
      if (response.ok) { await cache.put(request,response); return true; }
    } catch {}
    return Boolean(await cache.match(request));
  }));
  return results.every((result) => result.status==='fulfilled' && result.value);
}

self.addEventListener('install', (event) => {
  event.waitUntil(warmShell().then(()=>self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE)
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

function offlineResponse() {
  return new Response(
    '<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8">' +
      '<title>رِواق دون اتصال</title><h1>لا يوجد اتصال بالإنترنت</h1>' +
      '<p>اتصل بالإنترنت ثم حاول مجددًا.</p></html>',
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  );
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (
    request.method !== 'GET' ||
    url.origin !== ROOT.origin ||
    !url.pathname.startsWith(ROOT.pathname)
  )
    return;

  const path = url.pathname.slice(ROOT.pathname.length);
  const navigation = request.mode === 'navigate';
  if(navigation && path==='attendance.html' && url.searchParams.get('view')==='teacher' && !url.searchParams.has('session')){
    event.respondWith(fetch(request).catch(()=>Response.redirect(new URL('teacher-register.html',ROOT))));
    return;
  }
  if (
    navigation
      ? !PUBLIC_PAGE.test(path) || [...url.searchParams.keys()].some((key) => !SAFE_PAGE_PARAMS.has(key))
      : !PUBLIC_ASSET.test(path) || [...url.searchParams.keys()].some((key) => key !== 'v')
  )
    return;

  const canonical = navigation ? new URL(path || 'index.html',ROOT) : request;
  const network = fetch(request, { cache: 'no-cache' }).then((response) => ({
    response,
    copy: response.ok ? response.clone() : null,
  }));
  event.waitUntil(
    network
      .then(async ({ copy }) => {
        if (copy) await (await caches.open(CACHE)).put(canonical, copy);
      })
      .catch(() => {}),
  );
  event.respondWith(
    network
      .then(({ response }) => response)
      .catch(async () => {
        const cache = await caches.open(CACHE);
        return (
          (await cache.match(canonical)) ||
          (await cache.match(request, { ignoreSearch: true })) ||
          (navigation ? offlineResponse() : Response.error())
        );
      }),
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'RIWAQ_SKIP_WAITING') event.waitUntil(self.skipWaiting());
  if (event.data?.type === 'RIWAQ_PREPARE_OFFLINE' && event.ports[0])
    event.waitUntil(warmShell().then((ok)=>event.ports[0].postMessage({ok})));
});

function safeDestination(value) {
  const fallback = new URL('index.html', ROOT);
  try {
    const url = new URL(value || fallback.href, ROOT);
    return url.origin === ROOT.origin && url.pathname.startsWith(ROOT.pathname)
      ? url.href
      : fallback.href;
  } catch {
    return fallback.href;
  }
}

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data?.json() || {};
  } catch {}
  event.waitUntil(
    self.registration.showNotification(String(data.title || 'رواق').slice(0, 100), {
      body: String(data.body || '').slice(0, 250),
      icon: new URL('icons/icon-192.png', ROOT).href,
      badge: new URL('icons/icon-192.png', ROOT).href,
      data: { url: safeDestination(data.url) },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow(safeDestination(event.notification.data?.url)));
});
