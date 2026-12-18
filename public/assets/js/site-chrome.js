/* رِواق — الهيدر والفوتر الموحّدان + إخفاء الهيدر عند النزول وإظهاره عند السحب للأعلى.
   نفس شكل هيدر الرئيسية بالضبط في كل الصفحات (يستعمل نفس الأصناف ونفس ملفات التنسيق). */
(() => {
  'use strict';
  const d = document;
  const page = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
  const isHome = d.body.classList.contains('home-page');
  const OWN_HEADER = new Set(['reader.html', 'riwaq-control-8f2c.html']); // لكلٍّ منهما شريط أدواته الخاص
  const MINIMAL = new Set(['study-setup.html']);   // الزائر الجديد: شعار + قائمة (المظهر والمساعدة) فقط
  const MARK = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M3.5 5.5c3.3-1.2 6-.8 8.5 1v13c-2.5-1.8-5.2-2.2-8.5-1zM20.5 5.5c-3.3-1.2-6-.8-8.5 1v13c2.5-1.8 5.2-2.2 8.5-1z"></path></svg>';
  const SUN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
  const MOON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
  const minimal = MINIMAL.has(page);
  const NO_FOOTER = new Set(['reader.html']);
  const store = {
    get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} }
  };

  /* ---------- حالة الحساب (تلميح للواجهة فقط؛ الصلاحيات الفعلية تُفرض في قاعدة البيانات) ---------- */
  function signedIn() {
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (/^sb-.*-auth-token$/.test(k) && localStorage.getItem(k)) return true;
      }
    } catch (e) {}
    return false;
  }
  const isOwnerHint = () => store.get('riwaq-owner-hint') === '1';
  const isOwnerOnly = () => store.get('riwaq-owner-only') === '1';
  /* الدور: ضيف | طالب | تدريسي | إدارة. للواجهة فقط (الصلاحيات الفعلية تُفرض في قاعدة البيانات). */
  const roleNow = () => !signedIn() ? 'guest' : isOwnerOnly() ? 'owner' : isOwnerHint() ? 'admin' : (store.get('riwaq-teacher-hint') === '1' ? 'teacher' : 'student');
  function applyRole() {
    const r = roleNow();
    d.documentElement.dataset.rqRole = r;
    d.querySelectorAll('.student-only').forEach((e) => { e.hidden = (r === 'admin' || r === 'teacher'); });
    d.querySelectorAll('.teacher-only').forEach((e) => { e.hidden = r !== 'teacher' && r !== 'owner'; });
    d.querySelectorAll('.admin-only').forEach((e) => { e.hidden = r !== 'admin' && r !== 'owner'; });
    const adm = d.getElementById('rq-admin'); if (adm) adm.hidden = !isOwnerHint();
  }
  function tagStudentLinks() {
    d.querySelectorAll('a[href^="study-campus.html"],a[href^="my-study.html"],a[href^="student-tools.html"],a[href="attendance.html"],a[href^="course-work.html"]').forEach((e) => e.classList.add('student-only'));
    d.querySelectorAll('.home-page .day-nav > *:not(:first-child)').forEach((e) => { if (!e.classList.contains('teacher-only') && !e.classList.contains('admin-only')) e.classList.add('student-only'); });
  }

  /* عرض الأرقام الغربية 0-9 في واجهة الموقع بدل الأرقام الهندية. */
  function normalizeVisibleDigits(node) {
    if (!node) return;
    const walker = d.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const text of nodes) {
      if (/[٠-٩۰-۹]/.test(text.nodeValue)) {
        text.nodeValue = text.nodeValue.replace(/[٠-٩۰-۹]/g, (ch) =>
          String('٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹'.indexOf(ch) % 10));
      }
    }
  }
  normalizeVisibleDigits(d.body);
  new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'characterData') normalizeVisibleDigits(record.target.parentNode);
      else record.addedNodes.forEach((node) => {
        if (node.nodeType === Node.TEXT_NODE) normalizeVisibleDigits(node.parentNode);
        else if (node.nodeType === Node.ELEMENT_NODE) normalizeVisibleDigits(node);
      });
    }
  }).observe(d.body, { subtree: true, childList: true, characterData: true });

  /* ---------- مفتاح الوضع الليلي/النهاري (مكوّن واحد يُستعمل في كل مكان) ---------- */
  const isDark = () => d.documentElement.dataset.theme !== 'light';
  function switchHTML(extra = '') {
    return `<button type="button" class="rq-switch" role="switch" data-theme-switch aria-checked="${isDark()}" ${extra}>
      <span class="rq-switch-label">الوضع الليلي</span>
      <span class="rq-switch-track" aria-hidden="true"><span class="rq-switch-sun">${SUN}</span><span class="rq-switch-moon">${MOON}</span><span class="rq-switch-knob"></span></span>
    </button>`;
  }
  function syncSwitches() { d.querySelectorAll('[data-theme-switch]').forEach((b) => b.setAttribute('aria-checked', String(isDark()))); }
  d.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-theme-switch]');
    if (!b) return;
    const next = isDark() ? 'light' : 'dark';
    window.RiwaqTheme?.set(next);
    d.querySelectorAll('input[name="welcome-theme"]').forEach((r) => { r.checked = r.value === next; });   // يبقي صفحة الترحيب متزامنة
    syncSwitches();
  });
  d.addEventListener('riwaq:theme', syncSwitches);

  /* ---------- الهيدر الموحّد ---------- */
  const BELL = 'M18 8a6 6 0 0 0-12 0c0 7-2 7-2 9h16c0-2-2-2-2-9M10 21h4';
  function headerHTML() {
    const acct = signedIn() ? 'account.html' : 'index.html#login';
    const brand = `<a aria-label="رواق - الرئيسية" class="brand" href="index.html">
        <span class="brand-mark">${MARK}</span>
        <span><strong>رواق</strong><small class="brand-subtitle">بوابتك الجامعية</small></span>
      </a>`;
    const menuBtn = `<button type="button" class="icon-button menu-open-button" id="rq-menu-open" aria-label="فتح قائمة رِواق" aria-haspopup="dialog" aria-controls="site-menu" title="القائمة">
          <svg class="menu-icon" aria-hidden="true"><use href="icons/lucide.svg#menu"></use></svg>
        </button>`;
    if (minimal) return `<header class="topbar rq-unified rq-scroll-header rq-minimal" role="banner">${brand}<div class="top-actions">${menuBtn}</div></header>`;
    return `<header class="topbar rq-unified rq-scroll-header" role="banner">
      ${brand}
      <nav class="day-nav" aria-label="التنقل الرئيسي">
        <a href="index.html">الرئيسية</a><a class="student-only" href="index.html#courses-section">موادي</a><a class="student-only" href="index.html#notes">الملازم</a><a class="student-only" href="study-campus.html#schedule">المحاضرات</a>
        <a class="teacher-only" hidden href="attendance.html?view=teacher">تسجيل الحضور</a><a class="admin-only" hidden href="staff.html">التدريسيون</a><a class="admin-only" hidden href="course-work-admin.html">متطلبات المواد</a>
      </nav>
      <div class="top-actions">
        <span class="rq-hsw">${switchHTML()}</span>
        <a id="rq-bell" class="icon-button" href="index.html#notifications" aria-label="الإشعارات">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="${BELL}"/></svg>
        </a>
        <a class="account-button" id="rq-account" href="${acct}" aria-label="حسابي">
          <span class="account-avatar" aria-hidden="true"> ♙ </span>
          <span class="visually-hidden">حسابي</span><span class="day-chevron" aria-hidden="true"></span>
        </a>
        <a class="admin-link" id="rq-admin" href="riwaq-control-8f2c.html" ${isOwnerHint() ? '' : 'hidden'}>
          <svg class="menu-icon" aria-hidden="true"><use href="icons/lucide.svg#shield"></use></svg> لوحة الإدارة
        </a>
        ${menuBtn}
      </div>
    </header>`;
  }
  function buildMenu() {
    const items = minimal ? [['مركز المساعدة', 'help.html', '']] : [
      ['مركز الدراسة', 'study-campus.html', 'student-only'], ['ملفي الأكاديمي', 'my-study.html', 'student-only'], ['مهامي الشخصية', 'student-tools.html', 'student-only'],
      ['حضوري وغيابي', 'attendance.html', 'student-only'], ['واجباتي وبرامج المواد', 'course-work.html', 'student-only'],
      ['تسجيل الحضور', 'attendance.html?view=teacher', 'teacher-only'],
      ['التدريسيون وقوائم المجموعات', 'staff.html', 'admin-only'], ['متطلبات المواد', 'course-work-admin.html', 'admin-only'], ['لوحة الإدارة', 'riwaq-control-8f2c.html', 'admin-only'],
      ['حسابي', 'account.html', ''], ['الإعدادات', 'settings.html', ''], ['مركز المساعدة', 'help.html', '']
    ];
    if (!minimal && isOwnerOnly()) items.push(['سجل التحديثات (للمالك)', 'updates.html', '']);
    const menu = d.createElement('dialog');
    menu.id = 'site-menu'; menu.setAttribute('aria-labelledby', 'site-menu-title');
    menu.innerHTML = '<header><h2 id="site-menu-title">قائمة رواق</h2><button type="button" aria-label="إغلاق القائمة">×</button></header><nav aria-label="التنقل في رواق"></nav>';
    const nav = menu.querySelector('nav');
    nav.insertAdjacentHTML('beforebegin', `<div class="rq-menu-theme">${switchHTML()}</div>`);
    for (const [label, url, cls] of items) {
      const a = d.createElement('a'); a.href = url; a.textContent = label;
      if (cls) { a.className = cls; if (cls !== 'student-only') a.hidden = true; }
      if (a.pathname.split('/').pop() === page) a.setAttribute('aria-current', 'page');
      nav.append(a);
    }
    menu.querySelector('button').onclick = () => menu.close();
    menu.addEventListener('click', (e) => {
      if (e.target !== menu) return;
      const r = menu.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) menu.close();
    });
    d.body.append(menu);
    d.getElementById('rq-menu-open').onclick = () => menu.showModal();
  }
  if (!isHome && !OWN_HEADER.has(page)) {
    window.RQ_CHROME = true;                          // يمنع site-nav.js من إنشاء هيدره القديم
    d.querySelectorAll('.rq-site-bar').forEach((e) => e.remove());
    const wrap = d.createElement('div');
    wrap.className = 'home-page rq-head';             // نفس سياق التنسيق الذي يعمل عليه هيدر الرئيسية
    wrap.style.display = 'contents';
    wrap.innerHTML = headerHTML();
    d.body.prepend(wrap);
    buildMenu();
    d.body.classList.add('rq-has-chrome');
  }

  /* ---------- الفوتر الموحّد: سطر واحد (الشعار يميناً، «تم تطوير الموقع بواسطة جعفر» في الوسط، الأزرار يساراً) ---------- */
  function footerHTML() {
    const brand = `<a class="site-footer-brand" href="index.html" aria-label="رواق - الرئيسية">
        <span class="brand-mark">${MARK}</span>
        <span><strong>رواق</strong><small>مرجعك الدراسي، مرتب وبسيط.</small></span>
      </a>`;
    const credit = '<p class="site-footer-credit">تم تطوير الموقع بواسطة جعفر</p>';
    if (minimal) return `<div class="site-footer-inner is-minimal">${brand}${credit}</div>`;
    return `<div class="site-footer-inner">${brand}${credit}
        <nav class="site-footer-primary" aria-label="روابط التذييل">
          <a href="help.html">المساعدة</a>
          <a href="settings.html">الإعدادات</a>
          <a id="footer-contact-link" href="help.html#contact">تواصل معنا</a>
        </nav>
      </div>`;
  }
  if (!NO_FOOTER.has(page)) {
    let f = d.querySelector('.site-footer');
    if (!f) { f = d.createElement('footer'); f.className = 'site-footer rq-footer'; d.body.append(f); f.innerHTML = footerHTML(); }
    else if (!isHome) f.innerHTML = footerHTML();
    d.body.classList.add('rq-has-footer');
  }

  /* ---------- روابط التواصل: تيليجرام + واتساب + إيميل (من config.js، وتُغلَّب بإعدادات الموقع إن وُجدت) ---------- */
  const CKEY = 'riwaq-contact-v2';
  const OK = {
    telegram: (u) => /^https:\/\/(t\.me|telegram\.me)\/[^\s]+$/i.test(u || ''),
    whatsapp: (u) => /^https:\/\/(whatsapp\.com\/channel\/|chat\.whatsapp\.com\/|wa\.me\/)[^\s]+$/i.test(u || ''),
    email: (u) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(u || '')
  };
  function fromConfig() {
    const c = window.PORTAL_CONFIG || {};
    return { telegram: c.TELEGRAM_URL || '', whatsapp: c.WHATSAPP_URL || '', email: c.CONTACT_EMAIL || '', message: '' };
  }
  async function contactSettings() {
    const base = fromConfig();
    let remote = null;
    try { const c = JSON.parse(store.get(CKEY) || 'null'); if (c && Date.now() - c.t < 36e5) remote = c.v; } catch (e) {}
    const cfg = window.PORTAL_CONFIG || {};
    if (!remote && cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY) {
      try {
        const r = await fetch(cfg.SUPABASE_URL.replace(/\/$/, '') + '/rest/v1/site_settings?select=settings&id=eq.1',
          { headers: { apikey: cfg.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + cfg.SUPABASE_ANON_KEY } });
        if (r.ok) {
          const s = (await r.json())[0]?.settings || {};
          remote = { telegram: s.telegram_url || '', whatsapp: s.whatsapp_url || '', email: s.contact_email || '', message: s.contact_message || '' };
          store.set(CKEY, JSON.stringify({ t: Date.now(), v: remote }));
        }
      } catch (e) {}
    }
    const pick = (k) => (remote && remote[k]) || base[k];
    const v = { telegram: pick('telegram'), whatsapp: pick('whatsapp'), email: pick('email'), message: (remote && remote.message) || '' };
    return { telegram: OK.telegram(v.telegram) ? v.telegram : '', whatsapp: OK.whatsapp(v.whatsapp) ? v.whatsapp : '', email: OK.email(v.email) ? v.email : '', message: v.message };
  }
  let contactDialog = null;
  async function openContact() {
    const c = await contactSettings();
    if (!contactDialog) {
      contactDialog = d.createElement('dialog');
      contactDialog.id = 'rq-contact'; contactDialog.className = 'rq-contact'; contactDialog.setAttribute('aria-labelledby', 'rq-contact-title');
      d.body.append(contactDialog);
      contactDialog.addEventListener('click', (e) => { if (e.target === contactDialog) contactDialog.close(); });
    }
    const rows = [];
    if (c.telegram) rows.push(`<a class="rq-contact-row" href="${c.telegram}" target="_blank" rel="noopener noreferrer"><span class="rq-contact-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2 11 13M22 2l-7 20-4-9-9-4z"/></svg></span><span><strong>قناة تيليجرام</strong><small>أخبار الموقع والتحديثات</small></span></a>`);
    if (c.whatsapp) rows.push(`<a class="rq-contact-row" href="${c.whatsapp}" target="_blank" rel="noopener noreferrer"><span class="rq-contact-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7.9 20A9 9 0 1 0 4 16.1L2 22z"/></svg></span><span><strong>قناة واتساب</strong><small>تابع الإعلانات على واتساب</small></span></a>`);
    if (c.email) rows.push(`<div class="rq-contact-row"><span class="rq-contact-ico"><svg class="menu-icon" aria-hidden="true"><use href="icons/lucide.svg#mail"></use></svg></span><a href="mailto:${c.email}" class="rq-contact-mail"><strong>البريد الإلكتروني</strong><small dir="ltr">${c.email}</small></a><button type="button" class="rq-copy" data-copy="${c.email}">نسخ</button></div>`);
    contactDialog.innerHTML = `<header><h2 id="rq-contact-title">تواصل معنا</h2><button type="button" class="rq-contact-close" aria-label="إغلاق">×</button></header>
      <p class="rq-contact-note">${rows.length ? (c.message || 'للاستفسارات والاقتراحات والإبلاغ عن مشكلة.') : 'لم تُضف قنوات التواصل بعد. سيُعلن عنها قريباً.'}</p>
      <div class="rq-contact-list">${rows.join('')}</div>`;
    contactDialog.querySelector('.rq-contact-close').onclick = () => contactDialog.close();
    contactDialog.querySelectorAll('.rq-copy').forEach((b) => b.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'تم النسخ ✓'; b.classList.add('done'); setTimeout(() => { b.textContent = 'نسخ'; b.classList.remove('done'); }, 1600); } catch (e) { b.textContent = 'تعذّر النسخ'; }
    }));
    if (!contactDialog.open) contactDialog.showModal();
  }

  // قسم «تواصل معنا» في صفحة المساعدة
  contactSettings().then((c) => {
    const box = d.getElementById('contact-links');
    if (!box) return;
    box.replaceChildren();
    const add = (label, href) => { const a = d.createElement('a'); a.className = 'settings-button'; a.href = href; a.textContent = label; a.rel = 'noopener noreferrer'; if (href.startsWith('http')) a.target = '_blank'; box.append(a); };
    if (c.telegram) add('قناة تيليجرام', c.telegram);
    if (c.whatsapp) add('قناة واتساب', c.whatsapp);
    if (c.email) add('البريد: ' + c.email, 'mailto:' + c.email);
    const note = d.getElementById('contact-note');
    if (note) note.textContent = (c.telegram || c.whatsapp || c.email) ? (c.message || 'تواصل معنا للاستفسارات والاقتراحات.') : 'لم تُضف قنوات التواصل بعد. سيُعلن عنها قريباً.';
  });

  /* ---------- صفحة الترحيب: مفتاح الوضع بدل أزرار الاختيار ---------- */
  const picker = d.querySelector('.welcome-theme-picker');
  if (picker) { picker.hidden = true; picker.insertAdjacentHTML('beforebegin', `<div class="welcome-theme-switch">${switchHTML()}</div>`); }

  /* ---------- مفتاح الوضع في كل هيدر + قائمة الرئيسية الجانبية ---------- */
  d.querySelectorAll('.topbar .top-actions').forEach((ta) => {
    if (!ta.querySelector('[data-theme-switch]')) ta.insertAdjacentHTML('afterbegin', `<span class="rq-hsw">${switchHTML()}</span>`);
  });
  const oldToggle = d.getElementById('drawer-theme-toggle');
  if (oldToggle && !d.querySelector('#tools-drawer [data-theme-switch]')) {
    oldToggle.insertAdjacentHTML('beforebegin', `<div class="rq-menu-theme">${switchHTML()}</div>`);
    oldToggle.hidden = true;
  }
  const homeNav = d.querySelector('.home-page .day-nav');
  if (homeNav && !homeNav.querySelector('.teacher-only')) {
    homeNav.insertAdjacentHTML('beforeend', '<a class="teacher-only" hidden href="attendance.html?view=teacher">تسجيل الحضور</a><a class="admin-only" hidden href="staff.html">التدريسيون</a><a class="admin-only" hidden href="course-work-admin.html">متطلبات المواد</a>');
  }
  tagStudentLinks();
  applyRole();
  window.addEventListener('riwaq:role', applyRole);
  window.addEventListener('storage', applyRole);

  /* ---------- إخفاء الهيدر عند النزول وإظهاره عند أقل سحبة للأعلى (يعمل مع التمرير السلس واللمس) ---------- */
  const headers = [...d.querySelectorAll('.home-page .topbar, .rq-scroll-header, .topbar.rq-unified')];
  const uniq = [...new Set(headers)].filter((h) => !h.closest('dialog'));
  if (uniq.length && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    let lastY = Math.max(0, window.scrollY), acc = 0, dir = 0, ticking = false, hidden = false;
    const setHidden = (v) => { if (v === hidden) return; hidden = v; uniq.forEach((h) => h.classList.toggle('rq-header-hidden', v)); };
    const update = () => {
      ticking = false;
      const y = Math.max(0, window.scrollY), dy = y - lastY; lastY = y;
      if (y < 80) { acc = 0; setHidden(false); return; }
      if (Math.abs(dy) < 0.3) return;
      const nd = dy > 0 ? 1 : -1;
      if (nd !== dir) { dir = nd; acc = 0; }               // نجمع المسافة في الاتجاه الحالي ولا نعتمد على قفزة واحدة
      acc += dy;
      if (dir > 0 && acc > 28) { if (!uniq.some((h) => h.contains(d.activeElement))) setHidden(true); }
      else if (dir < 0 && acc < -4) setHidden(false);
    };
    const onScroll = () => { if (!ticking) { ticking = true; requestAnimationFrame(update); } };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('touchmove', onScroll, { passive: true });
    d.addEventListener('focusin', (e) => { if (uniq.some((h) => h.contains(e.target))) setHidden(false); });
    window.addEventListener('pageshow', () => { lastY = Math.max(0, window.scrollY); acc = 0; });
  }
})();
