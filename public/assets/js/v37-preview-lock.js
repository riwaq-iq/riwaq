(() => {
  'use strict';
  if (new URLSearchParams(location.search).get('preview') !== '1') return;
  // Preview = public student-facing page only. Never modify authenticated preferences.
  const ids = ['account-open', 'admin-shortcut', 'rv52-settings-link', 'drawer-admin-link'];
  function lock() {
    document.documentElement.classList.add('riwaq-preview-mode');
    ids.forEach((id) => {
      const e = document.getElementById(id);
      if (e) {
        e.hidden = true;
        e.setAttribute('aria-hidden', 'true');
        e.tabIndex = -1;
      }
    });
    document.getElementById('auth-dialog')?.close();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', lock);
  else lock();
  document.addEventListener(
    'click',
    (event) => {
      if (
        event.target.closest('#account-open,#rv52-settings-link,#admin-shortcut,#drawer-admin-link')
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    true,
  );
})();
