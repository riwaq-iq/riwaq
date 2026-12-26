(() => {
  'use strict';
  const form = document.getElementById('celebration-form');
  if (!form) return;
  const db = window.RiwaqDb?.get?.();
  const list = document.getElementById('celebration-list');
  const status = document.getElementById('celebration-status');
  const preview = document.getElementById('celebration-preview');
  if (!db) { status.textContent = 'تعذر الاتصال بقاعدة البيانات.'; return; }
  let owner = false;
  let rows = [];
  const $ = (name) => form.elements.namedItem(name);
  const safeUrl = (value) => {
    if (!value) return null;
    const url = new URL(value);
    if (url.protocol !== 'https:') throw new Error('الروابط يجب أن تبدأ بـ https://');
    return url.href;
  };
  const localDate = (value) => value ? new Date(value).toISOString() : null;
  const toLocal = (value) => {
    if (!value) return '';
    const date = new Date(value);
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0,16);
  };
  function reset() {
    form.reset();
    $('id').value = '';
    $('trigger_type').value = 'birthday';
    $('title').value = 'عيد ميلاد سعيد!';
    $('body').value = 'نتمنى لك عاماً مليئاً بالنجاح والفرح والإنجازات.';
    $('effect').value = 'confetti';
    $('custom_html').value = '';
    syncType(); renderPreview();
  }
  function syncType() {
    const seasonal = $('trigger_type').value === 'seasonal';
    form.querySelectorAll('[data-seasonal-date]').forEach((node) => node.hidden = !seasonal);
    $('starts_at').required = seasonal;
    $('ends_at').required = seasonal;
  }
  function safeCustomHtml(source) {
    const cleaned = source
      .replace(/<\s*(script|iframe|object|embed|form|link|meta|base)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
      .replace(/<\s*(script|iframe|object|embed|form|link|meta|base)\b[^>]*\/?\s*>/gi, '')
      .replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/(href|src)\s*=\s*(['"])\s*javascript:[\s\S]*?\2/gi, '$1="#"');
    return `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: data:; media-src https:; style-src 'unsafe-inline'; font-src https:"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;min-height:100%;overflow:hidden;background:transparent}body{display:grid;place-items:center}</style></head><body>${cleaned}</body></html>`;
  }
  function renderPreview() {
    preview.dataset.effect = $('effect').value;
    preview.querySelector('strong').textContent = $('title').value || 'عنوان التهنئة';
    preview.querySelector('p').textContent = $('body').value || 'نص التهنئة سيظهر هنا.';
    const frame = preview.querySelector('.celebration-custom-preview');
    const code = $('custom_html').value.trim();
    frame.hidden = !code;
    if (code) frame.srcdoc = safeCustomHtml(code);
  }
  function fill(row) {
    $('id').value = row.id;
    for (const key of ['trigger_type','title','body','effect','custom_html','media_url','video_url','link_url','link_label']) $(key).value = row[key] || '';
    $('starts_at').value = toLocal(row.starts_at);
    $('ends_at').value = toLocal(row.ends_at);
    syncType(); renderPreview();
    form.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function renderList() {
    list.replaceChildren();
    if (!rows.length) { const p = document.createElement('p'); p.className='muted'; p.textContent='لا توجد مناسبات محفوظة بعد.'; list.append(p); return; }
    for (const row of rows) {
      const card = document.createElement('article'); card.className='celebration-saved-card';
      const title = document.createElement('strong'); title.textContent = row.title;
      const meta = document.createElement('p'); meta.textContent = row.trigger_type === 'birthday' ? 'قالب تهنئة عيد الميلاد · يظهر في يوم ميلاد كل مستخدم مسجّل' : `مناسبة موسمية · ${row.starts_at ? new Date(row.starts_at).toLocaleString('ar-IQ') : 'بلا بداية'} — ${row.ends_at ? new Date(row.ends_at).toLocaleString('ar-IQ') : 'بلا نهاية'}`;
      const state = document.createElement('span'); state.className = row.active ? 'celebration-state is-active' : 'celebration-state'; state.textContent = row.active ? 'مفعّلة' : 'متوقفة';
      const actions = document.createElement('div'); actions.className='celebration-card-actions';
      const edit = document.createElement('button'); edit.type='button'; edit.className='button button-secondary'; edit.textContent='تعديل'; edit.addEventListener('click',()=>fill(row));
      const toggle = document.createElement('button'); toggle.type='button'; toggle.className='button button-secondary'; toggle.textContent=row.active?'إيقاف':'تفعيل'; toggle.addEventListener('click',()=>toggleRow(row));
      const remove = document.createElement('button'); remove.type='button'; remove.className='button button-danger'; remove.textContent='حذف'; remove.addEventListener('click',()=>deleteRow(row));
      actions.append(edit,toggle,remove); card.append(title,meta,state,actions); list.append(card);
    }
  }
  async function load() {
    status.textContent='جارٍ تحميل المناسبات…';
    const result = await db.from('riwaq_celebrations').select('*').order('created_at',{ascending:false});
    if (result.error) { status.textContent='تعذر تحميل المناسبات. تأكد من تنفيذ ترقية قاعدة البيانات v105.'; return; }
    rows = result.data || []; renderList(); status.textContent='';
  }
  async function toggleRow(row) {
    const result = await db.from('riwaq_celebrations').update({active:!row.active,updated_at:new Date().toISOString()}).eq('id',row.id);
    if (result.error) { status.textContent='تعذر تغيير حالة المناسبة.'; return; }
    await load();
  }
  async function deleteRow(row) {
    if (!confirm(`حذف المناسبة «${row.title}»؟`)) return;
    const result = await db.from('riwaq_celebrations').delete().eq('id',row.id);
    if (result.error) { status.textContent='تعذر حذف المناسبة.'; return; }
    if ($('id').value === row.id) reset();
    await load();
  }
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!owner) { status.textContent='هذه الإدارة متاحة لمالك رِواق فقط.'; return; }
    const button = form.querySelector('[type="submit"]'); button.disabled=true; status.textContent='جارٍ الحفظ…';
    try {
      const trigger = $('trigger_type').value;
      const start = trigger === 'seasonal' ? localDate($('starts_at').value) : null;
      const end = trigger === 'seasonal' ? localDate($('ends_at').value) : null;
      if (trigger === 'seasonal' && (!start || !end || Date.parse(end) <= Date.parse(start))) throw new Error('حدد بداية ونهاية صحيحتين للمناسبة.');
      const payload = {
        trigger_type: trigger, title: $('title').value.trim(), body: $('body').value.trim(), effect: $('effect').value, custom_html: $('custom_html').value.trim(),
        media_url: safeUrl($('media_url').value.trim()), video_url: safeUrl($('video_url').value.trim()),
        link_url: safeUrl($('link_url').value.trim()), link_label: $('link_label').value.trim() || 'عرض التفاصيل',
        starts_at: start, ends_at: end, active: true, updated_at: new Date().toISOString()
      };
      if (!payload.title) throw new Error('اكتب عنوان التهنئة.');
      const id = $('id').value;
      const result = id
        ? await db.from('riwaq_celebrations').update(payload).eq('id',id).select('id').single()
        : await db.from('riwaq_celebrations').insert(payload).select('id').single();
      if (result.error) throw result.error;
      if (trigger === 'birthday' && result.data?.id) {
        const cleanup = await db.from('riwaq_celebrations').update({active:false,updated_at:new Date().toISOString()}).eq('trigger_type','birthday').eq('active',true).neq('id',result.data.id);
        if (cleanup.error) throw cleanup.error;
      }
      status.textContent='تم حفظ المناسبة.'; reset(); await load();
    } catch (error) { status.textContent=error.message || 'حدث خطأ أثناء الحفظ.'; }
    finally { button.disabled=false; }
  });
  $('trigger_type').addEventListener('change',syncType);
  $('effect').addEventListener('change',renderPreview);
  $('title').addEventListener('input',renderPreview);
  $('body').addEventListener('input',renderPreview);
  $('custom_html').addEventListener('input',renderPreview);
  document.getElementById('celebration-reset').addEventListener('click',reset);
  document.addEventListener('riwaq:admin-ready', async (event) => {
    owner = event.detail?.owner === true;
    if (!owner) { status.textContent='محرر الاحتفالات متاح لمالك رِواق فقط.'; return; }
    await load();
  });
  reset();
})();
