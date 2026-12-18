/* إعدادات الخلفية. تغيير الضبابية والقوة مستقل عن اختيار خلفية لكل مظهر. */
(() => {
  'use strict';

  const root = document.documentElement;
  const script = new URL(document.currentScript?.src || 'assets/js/rq-bg-switcher.js', location.href);
  const controls = {
    hue: { property: '--rq-bg-hue', unit: 'deg', initial: 0, min: -180, max: 180, step: 1, label: 'درجة لون الخلفية' },
    blur: { property: '--rq-bg-blur', unit: 'px', initial: 14, min: 0, max: 60, step: 1, label: 'ضبابية الخلفية' },
    op: { property: '--rq-bg-opacity', unit: '', initial: 0.85, min: 0.2, max: 1, step: 0.05, label: 'قوة الخلفية' },
    tint: { property: '--rq-bg-tint', unit: '', initial: 0.25, min: 0, max: 0.8, step: 0.05, label: 'تعتيم الخلفية أو تفتيحها' },
  };
  /* ▼ الإعداد الرسمي للموقع لكل الزوار ▼
     بعد اختيارك: افتح لوحة الخلفيات واضغط «نسخ كإعداد رسمي للموقع»، ثم الصق النص هنا مكان هذا السطر
     وارفع الملف (وزِد version كل مرة تغيّر فيها). القيم null تعني: لا تغيير. */
  const SITE_DEFAULT = { version: 0, dark: null, light: null, hue: null, blur: null, op: null, tint: null };
  let libraryPromise = null;
  let panel = null;
  let currentTab = 'dark';
  let query = '';
  let trigger = null;

  function read(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  }

  function save(key, value) {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, String(value));
    } catch {}
  }

  const pageKey = 'rq-page-' + (location.pathname.split('/').pop() || 'index.html') + '-';
  const activeKey = key => read(pageKey + 'enabled') === '1' ? pageKey + key : 'rq-bg-' + key;
  function setting(key) {
    const control = controls[key];
    const saved = read(activeKey(key)) ?? read('rq-bg-' + key);
    const base = SITE_DEFAULT[key] ?? control.initial;
    const value = saved === null ? base : Number(saved);
    return Number.isFinite(value)
      ? Math.min(control.max, Math.max(control.min, value))
      : (SITE_DEFAULT[key] ?? control.initial);
  }

  // زرع الإعداد الرسمي مرة لكل نسخة (version) في متصفح كل زائر، ليعمل مع نظام الاختيار الحالي.
  (function seedSiteDefault() {
    if (!SITE_DEFAULT.version || read('rq-bg-seed') === String(SITE_DEFAULT.version)) return;
    ['dark', 'light'].forEach((theme) => { if (Number.isInteger(SITE_DEFAULT[theme]) && SITE_DEFAULT[theme] >= 0) save('rq-bg-' + theme, SITE_DEFAULT[theme]); });
    save('rq-bg-seed', SITE_DEFAULT.version);
  })();

  function applySetting(key, value) {
    const control = controls[key];
    root.style.setProperty(control.property, value + control.unit);
  }

  function syncSettings() {
    Object.keys(controls).forEach((key) => applySetting(key, setting(key)));
  }
  syncSettings();

  /* الخلفية المنشورة للجميع: يحفظها المالك من اللوحة في إعدادات الموقع، فيقرؤها كل زائر ويطبّقها تلقائياً. */
  const BG_CACHE = 'riwaq-site-bg-cache';
  function applyPublished(bg) {
    if (!bg || !bg.version) return;
    const pageName = (location.pathname.split('/').pop() || 'index.html');
    const pageBg = bg.pages?.[pageName];
    const chosen = pageBg || bg;
    const seedKey = pageBg ? 'rq-bg-page-seed-' + pageName : 'rq-bg-seed';
    if (read(seedKey) === String(chosen.version)) return;
    const prefix = pageBg ? pageKey : 'rq-bg-';
    ['dark', 'light'].forEach((theme) => {
      if (Number.isInteger(chosen[theme]) && chosen[theme] >= 0) save(prefix + theme, chosen[theme]);
    });
    Object.keys(controls).forEach((key) => {
      if (typeof chosen[key] === 'number') save(prefix + key, chosen[key]);
    });
    if (pageBg) save(pageKey + 'enabled', '1');
    save(seedKey, chosen.version);
    syncSettings();
    loadLibrary().then((lib) => lib?.apply?.()).catch(() => {});
  }
  async function syncPublishedBackground() {
    try { const c = JSON.parse(read(BG_CACHE) || 'null'); if (c && Date.now() - c.t < 3e4) { applyPublished(c.v); return; } } catch {}
    const cfg = window.PORTAL_CONFIG || {};
    if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) return;
    try {
      const r = await fetch(cfg.SUPABASE_URL.replace(/\/$/, '') + '/rest/v1/site_settings?select=settings&id=eq.1',
        { headers: { apikey: cfg.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + cfg.SUPABASE_ANON_KEY } });
      if (!r.ok) return;
      const bg = (await r.json())[0]?.settings?.bg || null;
      save(BG_CACHE, JSON.stringify({ t: Date.now(), v: bg }));
      applyPublished(bg);
    } catch {}
  }
  syncPublishedBackground();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncPublishedBackground(); });
  window.addEventListener('focus', syncPublishedBackground);

  function asset(path) {
    const url = new URL('../' + path, script);
    url.search = script.search;
    return url.href;
  }

  function loadLibrary() {
    if (window.RQ_BG) return Promise.resolve(window.RQ_BG);
    if (libraryPromise) return libraryPromise;
    if (!document.getElementById('rq-background-styles')) {
      const styles = document.createElement('link');
      styles.id = 'rq-background-styles';
      styles.rel = 'stylesheet';
      styles.href = asset('css/rq-bg-gallery.css');
      document.head.append(styles);
    }
    libraryPromise = new Promise((resolve, reject) => {
      const library = document.createElement('script');
      library.src = asset('js/rq-bg-gallery.js');
      const timer = setTimeout(failed, 15000);
      function failed() {
        clearTimeout(timer);
        library.remove();
        reject(new Error('تعذّر تحميل الخلفيات. تحقق من اتصالك ثم حاول مجددًا.'));
      }
      library.onload = () => {
        clearTimeout(timer);
        if (window.RQ_BG) resolve(window.RQ_BG);
        else failed();
      };
      library.onerror = failed;
      document.body.append(library);
    }).catch((error) => {
      libraryPromise = null;
      throw error;
    });
    return libraryPromise;
  }

  function tabItems() {
    return window.RQ_BG.items.filter((item) => item.theme === currentTab);
  }

  function render() {
    if (!panel?.open || !window.RQ_BG) return;
    const selected = window.RQ_BG.saved(currentTab);
    const item = window.RQ_BG.items[selected];
    const activeTheme = root.dataset.theme === 'light' ? 'light' : 'dark';
    const status = panel.querySelector('#rqs-info');
    status.textContent = (currentTab === 'dark' ? 'الليلي — ' : 'النهاري — ') +
      (item?.name || 'الخلفية الأصلية') +
      (currentTab !== activeTheme ? '. يظهر اختيارك عند الانتقال إلى هذا المظهر.' : '');
    panel.querySelector('#rqs-motion-note').hidden =
      !matchMedia('(prefers-reduced-motion: reduce)').matches;
    for (const tab of panel.querySelectorAll('[data-background-theme]')) {
      tab.setAttribute('aria-pressed', String(tab.dataset.backgroundTheme === currentTab));
    }
    const list = panel.querySelector('#rqs-list');
    list.replaceChildren();
    for (const item of tabItems().filter((item) => item.name.toLowerCase().includes(query))) {
      const choice = document.createElement('button');
      choice.type = 'button';
      choice.className = 'rq-background-choice';
      choice.textContent = item.name;
      choice.setAttribute('aria-pressed', String(item.i === selected));
      choice.addEventListener('click', () => {
        save(activeKey('hue'), '0');
        applySetting('hue', 0);
        fillSettings();
        window.RQ_BG.choose(item.i);
        render();
        panel.querySelectorAll('.rq-background-choice').forEach((button) => {
          if (button.textContent === item.name) button.focus({ preventScroll: true });
        });
      });
      list.append(choice);
    }
    if (!list.childElementCount) {
      const empty = document.createElement('p');
      empty.textContent = 'لا توجد خلفيات مطابقة. جرّب كلمة أخرى.';
      list.append(empty);
    }
  }

  function chooseStep(direction) {
    const choices = tabItems();
    if (!choices.length) return;
    const selected = choices.findIndex((item) => item.i === window.RQ_BG.saved(currentTab));
    const next = selected < 0
      ? (direction > 0 ? 0 : choices.length - 1)
      : (selected + direction + choices.length) % choices.length;
    window.RQ_BG.choose(choices[next].i);
    render();
  }

  function buildPanel() {
    panel = document.createElement('dialog');
    panel.id = 'rq-background-panel';
    panel.className = 'rq-background-panel';
    panel.setAttribute('aria-labelledby', 'rq-background-title');
    panel.innerHTML = `<div class="rq-background-header">
        <h2 id="rq-background-title">الخلفيات</h2>
        <button type="button" data-background-close aria-label="إغلاق الخلفيات">×</button>
      </div>
      <p id="rqs-info" role="status"></p>
      <button type="button" id="rqs-retry" hidden>إعادة المحاولة</button>
      <div class="rq-background-controls" hidden>
        <div class="rq-background-tabs" role="group" aria-label="تخصيص خلفية المظهر">
          <button type="button" data-background-theme="dark">ليلي</button>
          <button type="button" data-background-theme="light">نهاري</button>
        </div>
        <div class="rq-background-actions">
          <button type="button" id="rqs-prev">السابق</button>
          <button type="button" id="rqs-next">التالي</button>
          <button type="button" id="rqs-random">عشوائي</button>
          <button type="button" id="rqs-original">الأصلية</button>
        </div>
        <label><input type="checkbox" id="rq-page-only"> خصّص اللون والضبابية والقوة والتعتيم لهذه الصفحة</label>
        ${Object.entries(controls).map(([key, control]) => `
          <label class="rq-background-slider">${control.label}
            <output id="rqv-${key}" for="rqs-${key}"></output>
            <input id="rqs-${key}" data-background-setting="${key}" type="range"
              min="${control.min}" max="${control.max}" step="${control.step}">
          </label>`).join('')}
        <button type="button" id="rqs-defaults">استعادة إعدادات الخلفية</button>
        <button type="button" id="rqs-publish">نشر هذه الخلفية لكل المستخدمين</button>
        <button type="button" id="rqs-publish-page">نشر إعدادات هذه الصفحة فقط</button>
        <button type="button" id="rqs-export">نسخ كإعداد رسمي للموقع</button>
        <p id="rqs-motion-note" hidden>الحركة متوقفة وفق إعداد تقليل الحركة على جهازك. نحفظ اختيارك لاستخدامه عند تفعيلها.</p>
        <label for="rqs-search">البحث عن خلفية</label>
        <input type="search" id="rqs-search" placeholder="ابحث باسم الخلفية" autocomplete="off">
        <div id="rqs-list" class="rq-background-list" role="group" aria-label="الخلفيات المتاحة"></div>
      </div>`;
    document.body.append(panel);
    panel.querySelector('[data-background-close]').addEventListener('click', () => panel.close());
    panel.addEventListener('click', (event) => {
      if (event.target !== panel) return;
      const bounds = panel.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right ||
          event.clientY < bounds.top || event.clientY > bounds.bottom) panel.close();
    });
    panel.addEventListener('close', () => trigger?.setAttribute('aria-expanded', 'false'));
    panel.querySelectorAll('[data-background-theme]').forEach((button) => {
      button.addEventListener('click', () => {
        currentTab = button.dataset.backgroundTheme;
        render();
      });
    });
    panel.querySelector('#rqs-prev').addEventListener('click', () => chooseStep(-1));
    panel.querySelector('#rqs-next').addEventListener('click', () => chooseStep(1));
    panel.querySelector('#rqs-random').addEventListener('click', () => {
      const choices = tabItems();
      if (choices.length) window.RQ_BG.choose(choices[Math.floor(Math.random() * choices.length)].i);
      render();
    });
    panel.querySelector('#rqs-original').addEventListener('click', () => {
      window.RQ_BG.reset(currentTab);
      render();
    });
    panel.querySelector('#rqs-search').addEventListener('input', (event) => {
      query = event.target.value.trim().toLowerCase();
      render();
    });
    const scope = panel.querySelector('#rq-page-only');
    scope.checked = read(pageKey + 'enabled') === '1';
    scope.onchange = () => {
      save(pageKey + 'enabled', scope.checked ? '1' : null);
      syncSettings();
      fillSettings();
    };
    for (const input of panel.querySelectorAll('[data-background-setting]')) {
      input.addEventListener('input', () => {
        const key = input.dataset.backgroundSetting;
        save(activeKey(key), input.value);
        applySetting(key, setting(key));
        panel.querySelector('#rqv-' + key).textContent = setting(key) + controls[key].unit;
      });
    }
    panel.querySelector('#rqs-defaults').addEventListener('click', () => {
      Object.keys(controls).forEach((key) => save(activeKey(key), null));
      syncSettings();
      fillSettings();
    });
    panel.querySelector('#rqs-publish').addEventListener('click', async (event) => {
      const btn = event.currentTarget;
      const idx = (t) => { const i = Number(read('rq-bg-' + t)); return Number.isInteger(i) && read('rq-bg-' + t) !== null && i >= 0 ? i : null; };
      if (!confirm('ستظهر هذه الخلفية (الليلي والنهاري) وإعداداتها لكل مستخدمي الموقع. متابعة؟')) return;
      btn.disabled = true; btn.textContent = 'جارٍ النشر…';
      try {
        const db = window.RiwaqDb?.get();
        if (!db) throw new Error('db');
        const cur = await db.from('site_settings').select('settings').eq('id', 1).maybeSingle();
        const bg = { version: Date.now(), dark: idx('dark'), light: idx('light') };
        Object.keys(controls).forEach((k) => { const v = read('rq-bg-' + k); bg[k] = v === null ? null : Number(v); });
        const { error } = await db.from('site_settings').upsert({ id: 1, settings: { ...(cur.data?.settings || {}), bg }, updated_at: new Date().toISOString() });
        if (error) throw error;
        save(BG_CACHE, null); save('rq-bg-seed', bg.version);
        btn.textContent = 'تم النشر للجميع ✓';
      } catch { btn.textContent = 'تعذّر النشر (تحقق من صلاحيتك والاتصال)'; }
      setTimeout(() => { btn.disabled = false; btn.textContent = 'نشر هذه الخلفية لكل المستخدمين'; }, 3500);
    });
    panel.querySelector('#rqs-publish-page').addEventListener('click', async (event) => {
      const btn = event.currentTarget;
      if (!confirm('سيُطبّق هذا التخصيص على هذه الصفحة فقط لدى جميع المستخدمين. متابعة؟')) return;
      btn.disabled = true; btn.textContent = 'جارٍ النشر…';
      try {
        const db = window.RiwaqDb?.get();
        if (!db) throw new Error('db');
        const current = await db.from('site_settings').select('settings').eq('id', 1).maybeSingle();
        if (current.error) throw current.error;
        const settings = current.data?.settings || {};
        const pages = { ...(settings.bg?.pages || {}) };
        const pageName = location.pathname.split('/').pop() || 'index.html';
        const pageBg = { version: Date.now(), dark: window.RQ_BG?.saved('dark') ?? null, light: window.RQ_BG?.saved('light') ?? null };
        Object.keys(controls).forEach((key) => { pageBg[key] = setting(key); });
        pages[pageName] = pageBg;
        const bg = { ...(settings.bg || {}), version: settings.bg?.version || 0, pages };
        const { error } = await db.from('site_settings').upsert({
          id: 1, settings: { ...settings, bg }, updated_at: new Date().toISOString()
        });
        if (error) throw error;
        save(BG_CACHE, null);
        btn.textContent = 'تم نشر إعدادات هذه الصفحة ✓';
      } catch (error) {
        btn.textContent = 'تعذّر النشر (تحقق من الصلاحية والاتصال)';
      } finally {
        setTimeout(() => { btn.disabled = false; btn.textContent = 'نشر إعدادات هذه الصفحة فقط'; }, 3500);
      }
    });
    panel.querySelector('#rqs-export').addEventListener('click', async (event) => {
      const idx = (theme) => { const i = window.RQ_BG?.saved(theme); return Number.isInteger(i) && i >= 0 ? i : null; };
      const out = { version: (SITE_DEFAULT.version || 0) + 1, dark: idx('dark'), light: idx('light') };
      Object.keys(controls).forEach((key) => { out[key] = setting(key); });
      const text = 'const SITE_DEFAULT = ' + JSON.stringify(out) + ';';
      try { await navigator.clipboard.writeText(text); event.target.textContent = 'تم النسخ ✓ أرسله لي'; }
      catch { prompt('انسخ هذا السطر', text); }
    });
    panel.querySelector('#rqs-retry').addEventListener('click', preparePanel);
  }

  function fillSettings() {
    for (const [key, control] of Object.entries(controls)) {
      panel.querySelector('#rqs-' + key).value = setting(key);
      panel.querySelector('#rqv-' + key).textContent = setting(key) + control.unit;
    }
  }

  async function preparePanel() {
    const status = panel.querySelector('#rqs-info');
    const retry = panel.querySelector('#rqs-retry');
    retry.hidden = true;
    status.textContent = 'جارٍ تحميل الخلفيات…';
    try {
      await loadLibrary();
      panel.querySelector('.rq-background-controls').hidden = false;
      fillSettings();
      render();
    } catch (error) {
      status.textContent = error.message;
      retry.hidden = false;
    }
  }

  function openPanel() {
    if (!panel) buildPanel();
    if (panel.open) {
      panel.close();
      return;
    }
    currentTab = root.dataset.theme === 'light' ? 'light' : 'dark';
    query = '';
    panel.querySelector('#rqs-search').value = '';
    panel.show();
    panel.querySelector("[data-background-close]").focus({preventScroll:true});
    trigger?.setAttribute('aria-expanded', 'true');
    preparePanel();
  }

  function bind() {
    const db = window.RiwaqDb?.get();
    let generation = 0;
    let owner = false;
    function showButton(yes) {
      owner = yes;
      if (!yes) {panel?.close();trigger?.remove();trigger = null;return;}
      if (trigger) return;
      trigger = document.createElement('button');
      trigger.type = 'button';
      trigger.id = 'rq-bg-btn';
      trigger.textContent = 'إعدادات الخلفيات';
      trigger.setAttribute('aria-haspopup','dialog');
      trigger.addEventListener('click', () => {trigger.closest('dialog')?.close();openPanel();});
      (document.querySelector('#panel-appearance') || document.querySelector('#site-menu nav,#tools-drawer nav'))?.append(trigger);
    }
    async function verify() {
      const ticket = ++generation;
      showButton(false);
      if (!db) return;
      try {
        const {data} = await db.auth.getSession();
        if (!data?.session || ticket !== generation) return;
        const role = await db.rpc('riwaq_is_owner');
        if (ticket === generation) showButton(!role.error && role.data === true);
      } catch {}
    }
    verify();
    db?.auth.onAuthStateChange((event) => {if (['SIGNED_IN','SIGNED_OUT','USER_UPDATED'].includes(event)) setTimeout(verify,0);});
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && panel?.open) {panel.close();trigger.focus();}
    });
    document.addEventListener('pointerdown', e => {
      if (panel?.open && !panel.contains(e.target) && !trigger?.contains(e.target)) panel.close();
    });
    trigger?.setAttribute('aria-haspopup', 'dialog');
    trigger?.setAttribute('aria-expanded', 'false');
    trigger?.setAttribute('aria-controls', 'rq-background-panel');

    addEventListener('keydown', (event) => {
      if (owner && event.altKey && event.key.toLowerCase() === 'b') {
        event.preventDefault();
        openPanel();
      }
    });
    addEventListener('storage', (event) => {
      if (event.key === null || Object.keys(controls).some((key) => event.key === 'rq-bg-' + key)) {
        syncSettings();
        if (panel) fillSettings();
      }
    });
    document.addEventListener('riwaq:theme', render);
    matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', render);
    if (read('rq-bg-dark') !== null || read('rq-bg-light') !== null) {
      loadLibrary().catch(() => {});
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
})();
