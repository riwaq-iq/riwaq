(() => {
  'use strict';

  const key = 'riwaq-theme';
  const scheme = window.matchMedia('(prefers-color-scheme: dark)');
  const root = document.documentElement;
  const choices = ['dark', 'light', 'system'];
  let preference = 'dark';

  function savedPreference() {
    try {
      const value = localStorage.getItem(key);
      return choices.includes(value) ? value : 'dark';
    } catch {
      return preference;
    }
  }

  function syncControls() {
    for (const button of document.querySelectorAll('[data-theme-choice],[data-rv52-theme]')) {
      const selected = (button.dataset.themeChoice || button.dataset.rv52Theme) === preference;
      button.setAttribute('aria-pressed', String(selected));
      button.classList.toggle('active', selected);
    }
    const browserColor = document.querySelector('meta[name="theme-color"]');
    if (browserColor) {
      const color = getComputedStyle(root).getPropertyValue('--bg').trim();
      browserColor.content = color || (root.dataset.theme === 'light' ? '#e3eed4' : '#0e0b1d');
    }
  }

  function render() {
    const appearance = preference === 'system' ? (scheme.matches ? 'dark' : 'light') : preference;
    root.dataset.theme = appearance;
    syncControls();
    document.dispatchEvent(new Event('riwaq:theme'));
  }

  preference = savedPreference();
  window.RiwaqTheme = {
    get: () => preference,
    set(value) {
      if (!choices.includes(value)) return;
      preference = value;
      try { localStorage.setItem(key, preference); } catch {}
      render();
    },
  };

  scheme.addEventListener?.('change', () => {
    if (preference === 'system') render();
  });
  window.addEventListener('storage', (event) => {
    if (event.key !== key && event.key !== null) return;
    preference = savedPreference();
    render();
  });
  document.addEventListener('DOMContentLoaded', syncControls, { once: true });
  render();
})();
