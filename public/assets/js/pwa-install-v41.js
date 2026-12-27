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
    // iPadOS 13+ يعرّف نفسه كـ Macintosh، فنكتشفه بعدد نقاط اللمس
    const ipad = /iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const ios = ipad || /iPhone|iPod/.test(navigator.userAgent);
    const message = ios
      ? 'لتثبيت رِواق على ' + (ipad ? 'الآيباد' : 'الآيفون') + ':\n1) افتح الموقع في Safari.\n2) اضغط زر المشاركة (المربع الذي يخرج منه سهم)' + (ipad ? ' في أعلى الشاشة' : ' أسفل الشاشة') + '.\n3) اختر «إضافة إلى الشاشة الرئيسية» ثم «إضافة».\n\nملاحظة: سفاري لا يعرض زر «تثبيت» تلقائياً مثل كروم.'
      : 'لفتحه كتطبيق: افتح قائمة المتصفح (⋮) واختر «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».';
    alert(message);
  });
  window.addEventListener('appinstalled', () => {
    button.hidden = true;
    deferred = null;
  });
})();
