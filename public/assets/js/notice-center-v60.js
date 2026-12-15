(() => {
  'use strict';

  const center = document.getElementById('riwaq-notifications');
  if (!center) return;
  const content = document.getElementById('rv60-notice-content');
  const empty = document.getElementById('rv60-empty');
  const bell = document.getElementById('rv60-bell');
  const badge = document.getElementById('rv60-badge');
  const preview = new URLSearchParams(location.search).get('preview') === '1';
  let storageKey = null;
  let account = null;

  const seen = new Set();
  function selectAccount(id) {
    const next = id || 'guest';
    if (next === account) return;
    account = next;
    storageKey = 'riwaq-seen-notices-v85:' + next;
    seen.clear();
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || '[]');
      if (!preview && Array.isArray(saved))
        saved.filter((value) => typeof value === 'string').forEach((value) => seen.add(value));
    } catch {}
    requestUpdate();
  }

  let frame;
  let saveNeeded = false;
  function update() {
    frame = null;
    const items = [...content.querySelectorAll('[data-notice-key]')].filter(
      (item) => !item.closest('[hidden]'),
    );

    if (center.open && storageKey) {
      for (const { dataset } of items) {
        if (seen.has(dataset.noticeKey)) continue;
        seen.add(dataset.noticeKey);
        saveNeeded = true;
      }
    }
    if (saveNeeded) {
      saveNeeded = false;
      const recent = [...seen].slice(-400);
      seen.clear();
      recent.forEach((key) => seen.add(key));
      try {
        if (!preview && storageKey) localStorage.setItem(storageKey, JSON.stringify(recent));
      } catch {}
    }

    const count = items.filter((item) => !seen.has(item.dataset.noticeKey)).length;
    badge.hidden = !count;
    badge.textContent = count > 99 ? '+99' : String(count);
    bell.setAttribute('aria-label', count ? `الإشعارات، ${count} جديدة` : 'الإشعارات');
    bell.setAttribute('aria-expanded', String(center.open));
    empty.hidden = items.length > 0;
  }

  function requestUpdate() {
    if (frame == null) frame = requestAnimationFrame(update);
  }

  function openCenter() {
    if (!center.open) center.showModal();
    requestUpdate();
  }
  bell.addEventListener('click', openCenter);
  center
    .querySelector('[data-close-notifications]')
    .addEventListener('click', () => center.close());
  center.addEventListener('click', (event) => {
    if (event.target !== center) return;
    const box = center.getBoundingClientRect();
    if (
      event.clientX < box.left ||
      event.clientX > box.right ||
      event.clientY < box.top ||
      event.clientY > box.bottom
    )
      center.close();
  });

  const fromNotification = () => ['#riwaq-notifications', '#rv46-event'].includes(location.hash);
  center.addEventListener('close', () => {
    if (fromNotification()) history.replaceState(null, '', location.pathname + location.search);
    requestUpdate();
  });
  function followLink() {
    if (fromNotification()) openCenter();
  }
  window.addEventListener('hashchange', followLink);
  followLink();

  new MutationObserver((mutations) => {
    if (mutations.some((change) => change.target !== empty)) requestUpdate();
  }).observe(content, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['hidden'],
  });
  const db = window.RiwaqDb?.get();
  if (!preview && db) {
    db.auth.onAuthStateChange((event, session) => selectAccount(session?.user?.id));
  } else selectAccount(null);
  window.addEventListener('storage', (event) => {
    if (event.key !== storageKey) return;
    account = null;
    selectAccount(storageKey?.slice('riwaq-seen-notices-v85:'.length));
  });
  requestUpdate();

  window.RiwaqNoticeCenter = {
    mark(card, source, row) {
      card.dataset.noticeKey = `${source}:${row.id}`;
    },
  };
})();
