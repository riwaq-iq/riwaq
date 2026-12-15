/* Riwaq v43: shared visitor experience. Presentation-only maintenance; access control lives in Supabase RLS. */
(() => {
  'use strict';
  const page = location.pathname.split('/').pop() || 'index.html';
  const home = page === 'index.html',
    reader = page === 'reader.html';
  const el = (t, c, txt) => {
    const n = document.createElement(t);
    if (c) n.className = c;
    if (txt !== undefined) n.textContent = txt;
    return n;
  };
  const safeLink = (v) => {
    try {
      let u = new URL(v);
      return u.protocol === 'https:' ? u.href : null;
    } catch {
      return null;
    }
  };
  function maintenance(message) {
    if (document.querySelector('.riwaq-maintenance')) return;
    const overlay = el('section', 'riwaq-maintenance riwaq-maintenance-v43');
    overlay.setAttribute('role', 'alertdialog');
    overlay.setAttribute('aria-modal', 'true');
    const card = el('article', 'riwaq-maintenance-card');
    card.append(
      el('span', 'riwaq-lettermark', 'ر'),
      el('h1', '', 'رِواق في وضع الصيانة'),
      el('p', '', message || 'نعمل على تحسين تجربتك. يرجى العودة لاحقًا.'),
    );
    card.append(el('small', '', 'شكرًا لتفهمك، نراك قريبًا.'));
    overlay.append(card);
    document.body.append(overlay);
    document.querySelectorAll('body > :not(.riwaq-maintenance)').forEach((n) => {
      n.inert = true;
    });
    document.documentElement.style.overflow = 'hidden';
  }
  function urgent(s) {
    if (!home || !s.urgent_enabled || !s.urgent_title || !s.urgent_message) return;
    if (s.urgent_expires_at && new Date(s.urgent_expires_at).getTime() <= Date.now()) return;
    const key = 'riwaq-urgent-v43:' + s.urgent_title + ':' + s.urgent_expires_at;
    if (sessionStorage.getItem(key)) return;
    const bar = el('section', 'riwaq-urgent riwaq-urgent-v43');
    bar.setAttribute('role', 'status');
    const info = el('div');
    info.append(
      el('small', '', 'تنبيه من إدارة رِواق'),
      el('strong', '', s.urgent_title),
      el('p', '', s.urgent_message),
    );
    const close = el('button', '', 'إخفاء');
    close.type = 'button';
    close.setAttribute('aria-label', 'إخفاء التنبيه');
    close.onclick = () => {
      sessionStorage.setItem(key, '1');
      bar.remove();
    };
    const dest = safeLink(s.urgent_link_url || '');
    if (dest) {
      const a = el('a', 'riwaq-popup-link', s.urgent_link_label || 'عرض التفاصيل');
      a.href = dest;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      info.append(a);
    }
    bar.append(info, close);
    (document.querySelector('main') || document.body).prepend(bar);
  }
  function popup(s) {
    if (!s.popup_enabled || !s.popup_title || !s.popup_message) return;
    const target = s.popup_page || 'home';
    const pageMatch =
      target === 'home'
        ? home
        : target === 'reader'
          ? reader
          : target === 'my-study'
            ? page === 'my-study.html'
            : target === 'student-tools'
              ? page === 'student-tools.html'
              : target === 'profile'
                ? page === 'settings.html'
                : target === 'help'
                  ? page === 'help.html'
                  : true;
    if (!pageMatch) return;
    if (page === 'study-setup.html') return;
    const key = 'riwaq-popup-v43:' + s.popup_title + ':' + s.popup_message;
    if (sessionStorage.getItem(key)) return;
    const overlay = el('div', 'riwaq-popup-backdrop');
    const modal = el('section', 'riwaq-popup-card');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', 'إعلان رِواق');
    const header = el('div', 'riwaq-popup-head');
    header.append(el('span', 'riwaq-lettermark', 'ر'), el('small', '', 'إعلان من رِواق'));
    const title = el('h2', '', s.popup_title),
      body = el('p', '', s.popup_message),
      actions = el('div', 'riwaq-popup-actions');
    const close = el('button', '', 'إغلاق');
    close.onclick = () => {
      sessionStorage.setItem(key, '1');
      overlay.remove();
    };
    close.type = 'button';
    actions.append(close);
    const link = safeLink(s.popup_link_url || '');
    if (link) {
      const a = el('a', 'riwaq-popup-link', s.popup_link_label || 'فتح الرابط');
      a.href = link;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      actions.prepend(a);
    }
    modal.append(header, title, body, actions);
    overlay.append(modal);
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) close.click();
    });
    document.addEventListener('keydown', function escape(e) {
      if (e.key === 'Escape' && overlay.isConnected) {
        close.click();
        document.removeEventListener('keydown', escape);
      }
    });
    document.body.append(overlay);
    close.focus({ preventScroll: true });
  }
  async function start() {
    const db = window.RiwaqDb.get();
    if (!db) return;
    try {
      const res = await Promise.race([
        db.from('site_settings').select('settings').eq('id', 1).maybeSingle(),
        new Promise((_, reject) => setTimeout(() => reject(Error('timeout')), 7000)),
      ]);
      if (res.error) throw res.error;
      const s = res.data?.settings || {};
      if (s.maintenance_enabled) {
        maintenance(s.maintenance_message);
        return;
      }
      urgent(s);
      popup(s);
    } catch (e) {
      window.RiwaqDebug?.warn('Riwaq public settings could not be checked', e);
    }
  }
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
