(() => {
  'use strict';
  const by = (id) => document.getElementById(id);
  const context = window.RiwaqReaderNote;
  const frame = by('reader-frame');
  const share = by('reader-share');
  function preview(url) {
    const u = new URL(url);
    if (u.hostname === 'drive.google.com') {
      let match = u.pathname.match(/\/file\/d\/([^/]+)/),
        fid = match?.[1] || u.searchParams.get('id');
      if (fid && /^[\w-]{10,}$/.test(fid))
        return 'https://drive.google.com/file/d/' + encodeURIComponent(fid) + '/preview';
    }
    if (u.hostname === 'docs.google.com') {
      let match = u.pathname.match(/\/(document|presentation|spreadsheets)\/d\/([^/]+)/);
      if (match)
        return (
          'https://docs.google.com/' + match[1] + '/d/' + encodeURIComponent(match[2]) + '/preview'
        );
    }
    return url;
  }
  function show(n) {
    const source = context.allowedFile(n?.drive_url);
    if (!source) {
      by('reader-title').textContent = 'الملف غير متوفر';
      by('reader-empty').hidden = false;
      return;
    }
    by('reader-title').textContent = n.title || 'ملزمة دراسية';
    const contributor = by('reader-contributor');
    contributor.hidden = !n.contributor_title;
    contributor.textContent = n.contributor_title ? 'آخر مساهمة: ' + n.contributor_title : '';
    frame.src = preview(source);
    frame.addEventListener(
      'error',
      () => {
        by('reader-empty').hidden = false;
      },
      { once: true },
    );
  }
  document.querySelector('.reader-back').addEventListener('click', (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    try {
      const previous = new URL(document.referrer);
      const index = new URL('index.html', location.href);
      const root = new URL('./', location.href);
      const last = JSON.parse(sessionStorage.getItem('riwaq-reader-note') || 'null');
      if (String(last?.id) !== context.id || previous.origin !== index.origin ||
          ![index.pathname, root.pathname].includes(previous.pathname)) return;
      event.preventDefault();
      history.back();
    } catch {}
  });
  by('reader-fullscreen').addEventListener('click', async () => {
    const button = by('reader-fullscreen');
    try {
      if (document.fullscreenElement) return await document.exitFullscreen();
      if (document.documentElement.requestFullscreen) return await document.documentElement.requestFullscreen();
    } catch {}
    const compact = document.body.classList.toggle('reading-focus');
    button.textContent = compact ? 'إنهاء التركيز' : 'ملء الشاشة';
    button.setAttribute('aria-pressed',String(compact));
  });
  window.RiwaqShareReaderURL = () => {
    const page = window.RiwaqReader?.currentPage() ?? context.params.get('page');
    return context.url('reader.html', { at: Number(page) > 1 ? page : null });
  };

  (async () => {
    const wantsPages = context.params.get('mode') === 'pages' || context.params.has('page');
    const saved = context.prefersSaved() || wantsPages ? await context.saved() : null;
    if (saved?.blob && window.RiwaqReader) {
      by('reader-title').textContent = saved.title;
      by('reader-alert').textContent = 'نسخة PDF محفوظة على هذا الجهاز.';
      share.hidden = false;
      await window.RiwaqReader.open(saved.blob, true);
      return;
    }

    const note = await context.load();
    show(note);
    share.hidden = !note;
    if (!wantsPages || !note || !window.RiwaqReader) return;
    const offline = window.RiwaqOffline;
    const campus = window.RiwaqCampus;
    const source = context.allowedFile(note.drive_url);
    const directPdf = source && new URL(source).pathname.toLowerCase().endsWith('.pdf') ? source : null;
    let configuredPdf = campus.https(offline?.settings(note)?.url);
    if (!configuredPdf && !directPdf && context.params.get('mode') === 'pages') {
      await campus.refresh().catch(() => {});
      configuredPdf = campus.https(offline?.settings(note)?.url);
    }
    if (configuredPdf || directPdf) {
      await window.RiwaqReader.open(configuredPdf || directPdf);
    } else if (context.params.get('mode') === 'pages') {
      by('campus-reader-status').textContent = 'هذا المصدر يعرض الملزمة في معاينته. يتاح قارئ الصفحات مع رابط PDF مباشر أو نسخة محفوظة.';
    }
  })();
})();
