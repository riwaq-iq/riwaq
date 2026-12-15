(() => {
  'use strict';
  let deferred = null;
  const button = document.getElementById('drawer-install-app');
  if (!button) return;
  const standalone =
    matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (standalone) {
    button.hidden = true;
    return;
  }
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferred = event;
  });
  button.addEventListener('click', async () => {
    if (deferred) {
      const p = deferred;
      deferred = null;
      await p.prompt();
      try {
        await p.userChoice;
      } catch {}
      return;
    }
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
    const message = ios
      ? 'لتثبيت رِواق: افتحه في Safari، ثم مشاركة ← إضافة إلى الشاشة الرئيسية.'
      : 'لفتحه كتطبيق: استخدم خيار تثبيت التطبيق في قائمة المتصفح بعد نشر الموقع على HTTPS.';
    alert(message);
  });
  window.addEventListener('appinstalled', () => {
    button.hidden = true;
    deferred = null;
  });
})();
