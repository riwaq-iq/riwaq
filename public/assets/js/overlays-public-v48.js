(() => {
  'use strict';
  const path = location.pathname.split('/').pop() || 'index.html';
  const names = {
    'index.html': 'home',
    'reader.html': 'reader',
    'my-study.html': 'my-study',
    'settings.html': 'profile',
    'help.html': 'help',
    'student-tools.html': 'student-tools',
  };
  if (!names[path]) return;
  const page = names[path];
  const preview = new URLSearchParams(location.search).get('preview') === '1';
  const db = window.RiwaqDb.get();
  let generation = 0;
  function node(tag, txt) {
    const e = document.createElement(tag);
    if (txt) e.textContent = txt;
    return e;
  }
  const valid = (s) => {
    try {
      const u = new URL(s);
      return u.protocol === 'https:' ? u.href : null;
    } catch {
      return null;
    }
  };
  function draw(r) {
    const isPopup = r.kind === 'popup',
      key = 'riwaq-v48-notice:' + r.id;
    if (isPopup && sessionStorage.getItem(key)) return;
    const holder = node('div');
    holder.dataset.riwaqOverlay = r.id;
    holder.className = isPopup ? 'rv48-popup-backdrop' : 'rv48-urgent';
    const box = node('section');
    box.className = 'rv48-notice';
    box.setAttribute('role', isPopup ? 'dialog' : 'status');
    if (isPopup) box.setAttribute('aria-modal', 'true');
    const close = node('button', '×');
    close.type = 'button';
    close.className = 'rv48-close';
    close.setAttribute('aria-label', 'إغلاق الإعلان');
    close.onclick = () => {
      holder.remove();
      if (isPopup) sessionStorage.setItem(key, '1');
    };
    const mark = node('small', isPopup ? 'إعلان من رِواق' : 'تنبيه مهم');
    const h = node('h2', r.title),
      text = node('p', r.body);
    box.append(close, mark, h, text);
    const image = valid(r.image_url);
    if (image) {
      const img = node('img');
      img.src = image;
      img.loading = 'lazy';
      img.alt = r.title;
      box.append(img);
    }
    const url = valid(r.link_url);
    if (url) {
      const a = node('a', r.link_label || 'التفاصيل');
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      box.append(a);
    }
    holder.append(box);
    if (isPopup) {
      holder.addEventListener('click', (e) => {
        if (e.target === holder) close.click();
      });
      document.body.append(holder);
      setTimeout(() => close.focus({ preventScroll: true }), 20);
    } else {
      (document.querySelector('main') || document.body).prepend(holder);
    }
  }
  async function load() {
    if (!db) return;
    const run = ++generation;
    try {
      const scopedPreview = window.RiwaqPreviewPublications;
      const r = scopedPreview
        ? await scopedPreview('overlays')
        : await db
            .from('riwaq_overlay_public_v73')
            .select('id,kind,page_key,title,body,starts_on,ends_on,image_url,link_url,link_label')
            .eq('active', true)
            .in('page_key', ['all', page])
            .order('created_at', { ascending: false })
            .limit(50);
      if (run !== generation) return;
      document.querySelectorAll('[data-riwaq-overlay]').forEach((item) => item.remove());
      if (r.error) {
        window.RiwaqDebug?.warn('Riwaq overlays:', r.error.message);
        return;
      }
      const now = new Date();
      const today = new Date(now.getTime() - now.getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 10);
      const list = (r.data || []).filter(
        (x) =>
          (x.page_key === 'all' || x.page_key === page) &&
          (!x.starts_on || x.starts_on <= today) &&
          (!x.ends_on || x.ends_on >= today),
      );
      list
        .filter((x) => x.kind === 'urgent')
        .slice(0, 4)
        .reverse()
        .forEach(draw);
      const popup = list.find(
        (x) => x.kind === 'popup' && !sessionStorage.getItem('riwaq-v48-notice:' + x.id),
      );
      if (popup) draw(popup);
    } catch (e) {
      window.RiwaqDebug?.warn('Riwaq overlay unavailable', e);
    }
  }
  if (db && !preview)
    db.auth.onAuthStateChange((event) => {
      if (['SIGNED_IN', 'SIGNED_OUT'].includes(event)) setTimeout(load, 0);
    });
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', load, { once: true });
  else load();
})();
