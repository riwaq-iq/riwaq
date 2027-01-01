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
  let initialized = false;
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
    if ($('active')) $('active').checked = true;
    $('id').value = '';
    $('trigger_type').value = 'birthday';
    if ($('audience')) $('audience').value = 'all';
    if ($('recipient_username')) $('recipient_username').value = '';
    if ($('display_frequency')) $('display_frequency').value = 'once_total';
    $('title').value = 'عيد ميلاد سعيد يا {name}!';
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
    preview.querySelector('strong').textContent = ($('title').value || 'عيد ميلاد سعيد يا {name}!').replaceAll('{name}', 'اسم المستخدم');
    preview.querySelector('p').textContent = ($('body').value || 'نتمنى لك عاماً مليئاً بالنجاح والفرح.').replaceAll('{name}', 'اسم المستخدم');
    const frame = preview.querySelector('.celebration-custom-preview');
    const code = $('custom_html').value.trim();
    frame.hidden = !code;
    if (code) frame.srcdoc = safeCustomHtml(code);
  }
  function fill(row) {
    $('id').value = row.id;
    for (const key of ['trigger_type','title','body','effect','custom_html','media_url','video_url','link_url','link_label','audience','display_frequency']) if ($(key)) $(key).value = row[key] || (key==='display_frequency'?'once_total':'');
    if ($('recipient_username')) $('recipient_username').value = row.recipient_username || row.target_username || '';
    if ($('active')) $('active').checked = Boolean(row.active);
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
      const audienceLabel = row.target_user_id ? `مستخدم محدد (${row.target_username || 'حساب مخصص'})` : (row.audience === 'students' ? 'الطلاب فقط' : 'كل المستخدمين المسجلين');
      const frequencyLabel = ({once_total:'مرة واحدة لكل مستخدم',twice_total:'مرتين لكل مستخدم',once_daily:'مرة واحدة يومياً',all_day:'متاحة طوال اليوم',every_visit:'في كل زيارة'})[row.display_frequency] || 'مرة واحدة لكل مستخدم';
      const meta = document.createElement('p'); meta.textContent = (row.trigger_type === 'birthday' ? 'قالب عيد الميلاد · يوم ميلاد المستخدم' : `مناسبة بتاريخ محدد · ${row.starts_at ? new Date(row.starts_at).toLocaleString('ar-IQ') : 'بلا بداية'} — ${row.ends_at ? new Date(row.ends_at).toLocaleString('ar-IQ') : 'بلا نهاية'}`) + ` · النطاق: ${audienceLabel} · الظهور: ${frequencyLabel}`;
      const state = document.createElement('span'); state.className = row.active ? 'celebration-state is-active' : 'celebration-state'; state.textContent = row.active ? 'مفعّلة — تظهر للمستخدمين' : 'متوقفة — مخفية عن المستخدمين';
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
    if (result.error) { status.textContent='تعذر تحميل المناسبات. تأكد من تنفيذ ترقيات الاحتفالات حتى v109 ثم ترقية الخصوصية v110.'; return; }
    rows = result.data || []; renderList(); status.textContent='';
  }
  async function toggleRow(row) {
    const result = await db.from('riwaq_celebrations').update({active:!row.active,updated_at:new Date().toISOString()}).eq('id',row.id);
    if (result.error) { status.textContent='تعذر تغيير حالة المناسبة.'; return; }
    if (row.trigger_type === 'birthday' && !row.active) {
      let deactivate = db.from('riwaq_celebrations').update({active:false,updated_at:new Date().toISOString()}).eq('trigger_type','birthday').neq('id',row.id);
      deactivate = row.target_user_id ? deactivate.eq('target_user_id',row.target_user_id) : deactivate.is('target_user_id',null);
      const inactive = await deactivate;
      if (inactive.error) { status.textContent='تم تفعيل القالب، لكن تعذر إيقاف القوالب الأخرى.'; return; }
    }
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
        trigger_type: trigger, title: $('title').value.trim(), body: $('body').value.trim(), effect: $('effect').value, custom_html: $('custom_html').value.trim(), active: Boolean($('active')?.checked), audience: $('audience')?.value || 'all', display_frequency: $('display_frequency')?.value || 'once_total', target_user_id: null, target_username: null,
        media_url: safeUrl($('media_url').value.trim()), video_url: safeUrl($('video_url').value.trim()),
        link_url: safeUrl($('link_url').value.trim()), link_label: $('link_label').value.trim() || 'عرض التفاصيل',
        starts_at: start, ends_at: end, updated_at: new Date().toISOString()
      };
      if (!payload.title) throw new Error('اكتب عنوان التهنئة.');
      const recipient = $('recipient_username')?.value.trim();
      if (recipient) {
        const found = await db.from('profiles').select('id,username').ilike('username', recipient).maybeSingle();
        if (found.error) throw found.error;
        if (!found.data) throw new Error('لم نعثر على مستخدم بهذا الاسم. تأكد من اسم المستخدم.');
        payload.target_user_id = found.data.id;
        payload.target_username = found.data.username || recipient;
      }
      const id = $('id').value;
      const result = id
        ? await db.from('riwaq_celebrations').update(payload).eq('id',id).select('id').single()
        : await db.from('riwaq_celebrations').insert(payload).select('id').single();
      if (result.error) throw result.error;
      if (trigger === 'birthday' && payload.active) {
        const keepId = result.data?.id || id;
        let deactivate = db.from('riwaq_celebrations').update({active:false,updated_at:new Date().toISOString()}).eq('trigger_type','birthday').neq('id',keepId);
        deactivate = payload.target_user_id ? deactivate.eq('target_user_id',payload.target_user_id) : deactivate.is('target_user_id',null);
        const inactive = await deactivate;
        if (inactive.error) throw inactive.error;
      }
      status.textContent='تم حفظ المناسبة.'; reset(); await load();
    } catch (error) { status.textContent=error.message || 'حدث خطأ أثناء الحفظ.'; }
    finally { button.disabled=false; }
  });
  $('trigger_type').addEventListener('change',syncType);
  $('effect').addEventListener('change', () => {
    if ($('effect').value === 'new-year-fireworks') {
      $('trigger_type').value = 'seasonal';
      syncType();
      if (!$('title').value.trim() || $('title').value.startsWith('عيد ميلاد سعيد')) $('title').value = 'HAPPY NEW YEAR 2027';
      if (!$('body').value.trim() || $('body').value.startsWith('نتمنى لك عاماً')) $('body').value = 'كل عام وأنت بخير يا {name}، نتمنى لك سنة مليئة بالنجاح والفرح والإنجازات.';
    }
    renderPreview();
  });
  $('title').addEventListener('input',renderPreview);
  $('body').addEventListener('input',renderPreview);
  $('custom_html').addEventListener('input',renderPreview);
  document.getElementById('celebration-reset').addEventListener('click',reset);
  async function initialize(state) {
    if (initialized || !state) return;
    initialized = true;
    owner = state.owner === true;
    if (!owner) { status.textContent='محرر الاحتفالات متاح لمالك رِواق فقط.'; return; }
    await load();
  }
  document.addEventListener('riwaq:admin-ready', (event) => { initialize(event.detail); });
  reset();
  if (window.RiwaqAdminState) initialize(window.RiwaqAdminState);
})();
