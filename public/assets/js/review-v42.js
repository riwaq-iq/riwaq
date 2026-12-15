(() => {
  'use strict';
  let approved = false;
  function install() {
    const form = document.getElementById('edit-form');
    if (!form) return;
    form.addEventListener(
      'submit',
      (event) => {
        if (approved) {
          approved = false;
          return;
        }
        event.preventDefault();
        event.stopImmediatePropagation();
        const heading = document.getElementById('edit-title')?.textContent || 'المحتوى';
        const data = new FormData(form),
          items = [];
        for (const [k, v] of data) {
          if (v instanceof File) continue;
          if (/password|token|key|secret/i.test(k)) continue;
          if (!String(v).trim()) continue;
          items.push(k + ': ' + String(v).slice(0, 110));
        }
        const confirmText =
          'راجع قبل الحفظ: ' +
          heading +
          '\n\n' +
          items.slice(0, 12).join('\n') +
          '\n\nتأكد من القسم والمرحلة والدوام والمجموعة. هل تريد المتابعة؟';
        if (!confirm(confirmText)) return;
        approved = true;
        form.requestSubmit();
      },
      true,
    );
  }
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', install, { once: true });
  else install();
})();
