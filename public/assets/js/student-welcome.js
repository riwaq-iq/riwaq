(() => {
  'use strict';

  const key = 'riwaq-welcome-on-entry-v72';
  window.RiwaqWelcome = {
    queue(name) {
      try {
        sessionStorage.setItem(key, String(name || '').slice(0, 80));
      } catch {}
    },
  };

  const scene = document.getElementById('riwaq-entry-scene');
  if (!scene) return;
  let name = null;
  try {
    name = sessionStorage.getItem(key);
    sessionStorage.removeItem(key);
  } catch {}
  if (name === null || document.querySelector('.riwaq-maintenance')) return;

  const nameField = scene.querySelector('[data-entry-name]');
  nameField.textContent = name.trim();
  nameField.hidden = !nameField.textContent;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const hold = Math.max(600, Math.min(5000, Number(scene.dataset.entryHold) || 1400));
  let exitTimer;
  if (!reduced) {
    const sparks = document.createElement('span');
    sparks.className = 'entry-sparks';
    sparks.setAttribute('aria-hidden','true');
    for (let i = 0; i < 18; i++) {
      const star = document.createElement('i');
      star.style.setProperty('--angle', i * 20 + 'deg');
      sparks.append(star);
    }
    scene.querySelector('.entry-box').prepend(sparks);
  }
  scene.showModal();

  const timer = setTimeout(() => {
    if (!scene.open) return;
    if (reduced) {
      scene.close();
      return;
    }
    scene.dataset.entryState = 'leaving';
    exitTimer = setTimeout(() => { if (scene.open) scene.close(); }, 200);
  }, reduced ? 600 : hold);

  scene.addEventListener('close', () => {
    clearTimeout(timer);
    clearTimeout(exitTimer);
    delete scene.dataset.entryState;
    document.dispatchEvent(new Event('riwaq:welcome-closed'));
    document.dispatchEvent(new Event('riwaq:entry-finished'));
  }, { once: true });
})();
