(() => {
  const keys = ['light_accent', 'dark_accent'];
  const valid = settings => keys.every(k => /^#[a-f0-9]{6}$/i.test(settings?.[k]));
  function apply(settings) {
    if (!valid(settings)) return;
    keys.forEach(k => document.documentElement.style.setProperty('--' + k, settings[k]));
    try { localStorage.setItem('rq-site-colors', JSON.stringify(settings)); } catch {}
  }
  try { apply(JSON.parse(localStorage.getItem('rq-site-colors'))); } catch {}
  const db = window.RiwaqDb?.get();
  if (!db) return;
  const loaded = db.from('riwaq_appearance').select('dark_accent,light_accent').eq('id',1)
    .maybeSingle().then(({data}) => { apply(data); return data; });
  document.addEventListener('riwaq:admin-ready', async ({detail}) => {
    const panel = document.getElementById('owner-appearance');
    if (!panel) return;
    panel.hidden = !detail.owner;
    if (!detail.owner || panel.dataset.ready) return;
    panel.dataset.ready = '1';
    const saved = await loaded;
    if (valid(saved)) keys.forEach(k => panel.elements[k].value = saved[k]);
    panel.onsubmit = async event => {
      event.preventDefault();
      const colors = Object.fromEntries(keys.map(k => [k,panel.elements[k].value]));
      const button = panel.querySelector('button');
      button.disabled = true;
      try {
        const {error} = await db.from('riwaq_appearance').upsert({id:1,...colors});
        if (error) throw error;
        apply(colors);
        panel.querySelector('output').textContent = 'تم حفظ الألوان للموقع.';
      } catch { panel.querySelector('output').textContent = 'تعذّر الحفظ. تحقق من الاتصال وتحديث قاعدة البيانات وصلاحية المالك.'; }
      finally { button.disabled = false; }
    };
  });
})();

(() => {
  const section = document.getElementById('student-schedule-section');
  if (!section) return;
  const links = ['day-nav-schedule','home-schedule-link'].map(id => document.getElementById(id));
  const sync = () => links.forEach(link => {
    if(link) link.href = section.hidden ? 'study-campus.html#schedule' : '#student-schedule-section';
  });
  sync();
  new MutationObserver(sync).observe(section,{attributes:true,attributeFilter:['hidden']});
})();
