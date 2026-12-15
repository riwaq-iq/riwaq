(() => {
  'use strict';
  const btn = document.getElementById('reader-share');
  if (!btn) return;
  const legacy = document.getElementById('reader-qr');
  if (legacy) legacy.hidden = true;
  btn.textContent = 'مشاركة الملزمة';
  const dlg = document.createElement('dialog');
  dlg.className = 'riwaq-share-v45';
  dlg.setAttribute('aria-label', 'مشاركة الملزمة');
  dlg.innerHTML = `<div class="share-title"><strong>مشاركة الملزمة</strong><button type="button" data-close aria-label="إغلاق">×</button></div><p>اختر طريقة مشاركة الملزمة.</p><div class="share-grid"><button type="button" data-action="native">مشاركة عبر التطبيقات</button><button type="button" data-action="copy">نسخ الرابط</button><button type="button" data-action="qr">رمز QR</button><a data-app="wa" target="_blank" rel="noopener noreferrer">واتساب</a><a data-app="tg" target="_blank" rel="noopener noreferrer">تليجرام</a><a data-app="fb" target="_blank" rel="noopener noreferrer">فيسبوك</a></div><p class="share-feedback" role="status"></p>`;
  document.body.append(dlg);
  dlg.querySelector('[data-close]').onclick = () => dlg.close();
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg) dlg.close();
  });
  const title = () => document.getElementById('reader-title')?.textContent || 'ملزمة رِواق';
  const url = () => window.RiwaqShareReaderURL?.() || location.href;
  function open() {
    const encoded = encodeURIComponent(url());
    const message = encodeURIComponent(title() + ' ' + url());
    dlg.querySelector('[data-app="wa"]').href = 'https://wa.me/?text=' + message;
    dlg.querySelector('[data-app="tg"]').href =
      'https://t.me/share/url?url=' + encoded + '&text=' + encodeURIComponent(title());
    dlg.querySelector('[data-app="fb"]').href =
      'https://www.facebook.com/sharer/sharer.php?u=' + encoded;
    dlg.showModal();
  }
  btn.addEventListener(
    'click',
    (e) => {
      e.stopImmediatePropagation();
      open();
    },
    true,
  );
  dlg.addEventListener('click', async (e) => {
    const action = e.target.closest('[data-action]')?.dataset.action;
    if (!action) return;
    const status = dlg.querySelector('.share-feedback');
    try {
      if (action === 'copy') {
        try {
          await navigator.clipboard.writeText(url());
          status.textContent = 'تم نسخ الرابط.';
        } catch {
          window.prompt('انسخ رابط الملزمة:', url());
        }
      }
      if (action === 'native') {
        if (navigator.share) await navigator.share({ title: title(), url: url() });
        else status.textContent = 'المشاركة المباشرة غير مدعومة؛ استخدم أحد الأزرار الأخرى.';
      }
      if (action === 'qr') {
        dlg.close();
        if (window.RiwaqQRShare?.open) window.RiwaqQRShare.open(title(), url());
        else status.textContent = 'تعذر تحميل أداة QR.';
      }
    } catch (err) {
      if (err.name !== 'AbortError') status.textContent = 'تعذر تنفيذ المشاركة: ' + err.message;
    }
  });
})();
