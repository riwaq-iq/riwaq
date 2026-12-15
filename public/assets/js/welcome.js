(() => {
  'use strict';
  const overlay = document.getElementById('riwaq-welcome');
  const button = document.getElementById('riwaq-welcome-start');
  if (!overlay || !button) return;
  const key = 'riwaq-welcome-seen-v2';
  let already = false;
  try {
    already = !!localStorage.getItem(key) || !!localStorage.getItem('riwaq-study-preferences');
  } catch {}
  if (already) return;
  const content = document.querySelector('.study-card');
  const authReturn =
    new URLSearchParams(location.search).has('code') ||
    /(?:access_token|refresh_token|type=recovery)=/.test(location.hash);
  if (authReturn) return;
  document.body.classList.add('welcome-active');
  if (content) content.inert = true;
  overlay.hidden = false;
  const appearance = document.documentElement.dataset.theme;
  const selected = overlay.querySelector(`[name="welcome-theme"][value="${appearance}"]`);
  if (selected) selected.checked = true;
  for (const input of overlay.querySelectorAll('[name="welcome-theme"]')) {
    input.addEventListener('change', () => window.RiwaqTheme.set(input.value));
  }
  const reduced =
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced) overlay.classList.add('reduce-motion');
  button.focus({ preventScroll: true });
  let finishing = false;
  button.addEventListener('click', () => {
    if (finishing) return;
    finishing = true;
    const theme = overlay.querySelector('[name="welcome-theme"]:checked');
    if (theme) window.RiwaqTheme.set(theme.value);
    try {
      localStorage.setItem(key, '1');
    } catch {}
    const finish = () => {
      overlay.hidden = true;
      document.body.classList.remove('welcome-active');
      content?.classList.add('study-entered');
      window.scrollTo(0, 0);
      if (content) content.inert = false;
      const title = document.getElementById('study-access')?.hidden
        ? 'study-wizard-title' : 'study-access-title';
      document.getElementById(title)?.focus({ preventScroll:true });
    };
    if (reduced) {
      finish();
      return;
    }
    overlay.classList.add('welcome-exit');
    overlay.addEventListener(
      'animationend',
      (e) => {
        if (e.target === overlay) finish();
      },
      { once: true },
    );
    setTimeout(() => {
      if (!overlay.hidden) finish();
    }, 600);
    // The animation has no prerequisite network fetch and can always be dismissed by the button.
    button.disabled = true;
  });
})();
