(() => {
  'use strict';
  const root = document.querySelector('[data-personal-schedule]');
  if (!root) return;
  const $ = (selector) => root.querySelector(selector);
  const db = window.RiwaqDb?.get?.();
  const form = $('[data-schedule-form]');
  const entries = $('[data-schedule-entries]');
  const list = $('[data-schedule-list]');
  const status = $('[data-schedule-status]');
  const template = $('[data-schedule-row-template]');
  let userId = null;
  let schedules = [];
  let editingId = null;
  const days = ['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'];
  const say = (message) => { status.textContent = message || ''; };
  const make = (tag, text, cls) => { const el = document.createElement(tag); el.textContent = text; if (cls) el.className = cls; return el; };
  function addRow(item = {}) {
    const row = template.content.firstElementChild.cloneNode(true);
    row.querySelector('[data-field="day"]').value = days.includes(item.day) ? item.day : 'الأحد';
    row.querySelector('[data-field="subject"]').value = item.subject || '';
    row.querySelector('[data-field="start"]').value = item.start || '08:00';
    row.querySelector('[data-field="end"]').value = item.end || '09:00';
    row.querySelector('[data-schedule-remove]').addEventListener('click', () => row.remove());
    entries.append(row);
  }
  function readRows() {
    return [...entries.querySelectorAll('.schedule-entry')].map(row => ({
      day: row.querySelector('[data-field="day"]').value,
      subject: row.querySelector('[data-field="subject"]').value.trim(),
      start: row.querySelector('[data-field="start"]').value,
      end: row.querySelector('[data-field="end"]').value,
    })).filter(row => row.subject && row.start && row.end && row.start < row.end);
  }
  function openEditor(schedule = null) {
    editingId = schedule?.id || null;
    form.elements.title.value = schedule?.title || 'جدولي الدراسي';
    entries.replaceChildren();
    (schedule?.schedule_data?.length ? schedule.schedule_data : [{}]).forEach(addRow);
    form.hidden = false;
    form.scrollIntoView({behavior:'smooth',block:'center'});
  }
  function render() {
    list.replaceChildren();
    if (!schedules.length) { list.append(make('p','لم تنشئ جدولاً بعد. ابدأ بإضافة جدولك الأسبوعي.','tasks-empty')); return; }
    for (const schedule of schedules) {
      const card = make('article','', 'schedule-card');
      const head = make('div','', 'schedule-card-head');
      head.append(make('strong',schedule.title));
      const actions = make('div','', 'schedule-actions');
      const edit = make('button','تعديل','tasks-secondary'); edit.type='button'; edit.addEventListener('click',()=>openEditor(schedule));
      const share = make('button','مشاركة نسخة','tasks-secondary'); share.type='button'; share.addEventListener('click',()=>shareSchedule(schedule,share));
      const remove = make('button','حذف الجدول','tasks-secondary task-delete'); remove.type='button'; remove.addEventListener('click',()=>deleteSchedule(schedule,remove));
      actions.append(edit,share,remove); head.append(actions); card.append(head);
      const table = document.createElement('div'); table.className='schedule-table';
      const ordered = [...(schedule.schedule_data || [])].sort((a,b)=>days.indexOf(a.day)-days.indexOf(b.day)||a.start.localeCompare(b.start));
      for (const item of ordered) table.append(make('p',`${item.day} · ${item.start}–${item.end} · ${item.subject}`));
      card.append(table); list.append(card);
    }
  }
  async function shareSchedule(schedule, button) {
    button.disabled = true;
    try {
      const {data,error}=await db.rpc('riwaq_share_student_schedule',{p_schedule_id:schedule.id});
      if(error) throw error;
      const code=String(data);
      say(`رمز مشاركة الجدول (صالح 30 يوماً): ${code}`);
      try { await navigator.clipboard.writeText(code); say(`تم نسخ رمز المشاركة: ${code}`); } catch {}
    } catch(error) { say(error.message || 'تعذرت مشاركة الجدول.'); }
    finally { button.disabled=false; }
  }
  async function deleteSchedule(schedule, button) {
    if (!confirm(`هل تريد حذف جدول «${schedule.title}»؟ لن تتأثر النسخ التي استوردها الطلاب الآخرون.`)) return;
    button.disabled = true;
    const result = await db.from('riwaq_student_schedules').delete().eq('id', schedule.id).eq('user_id', userId);
    if (result.error) say(result.error.message);
    else { await load(); say('تم حذف الجدول.'); }
    button.disabled = false;
  }

  async function load() {
    if (!db) { say('تعذر الاتصال بقاعدة البيانات.'); return; }
    const session=await db.auth.getSession(); userId=session.data?.session?.user?.id || null;
    if(!userId) { say('سجّل الدخول لحفظ جدولك ومزامنته بين أجهزتك.'); list.replaceChildren(make('p','يمكنك تسجيل الدخول ثم العودة لحفظ جدولك.','tasks-empty')); return; }
    const result=await db.from('riwaq_student_schedules').select('*').eq('user_id',userId).order('updated_at',{ascending:false});
    if(result.error) { say('لم يتم تجهيز مزامنة الجداول بعد. نفّذ ملف ترحيل v127 أولاً.'); list.replaceChildren(make('p',result.error.message,'tasks-empty')); return; }
    schedules=result.data||[]; render(); say('تُحفظ جداولك في حسابك، ويمكنك مشاركة نسخة مستقلة مع زميلك.');
  }
  $('[data-schedule-new]').addEventListener('click',()=>openEditor());
  $('[data-schedule-add]').addEventListener('click',()=>addRow());
  $('[data-schedule-cancel]').addEventListener('click',()=>{form.hidden=true;editingId=null;});
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(!userId){say('سجّل الدخول أولاً لحفظ الجدول.');return;}
    const title=form.elements.title.value.trim(); const data=readRows();
    if(!title||!data.length){say('أضف فترة صحيحة واحدة على الأقل، وتأكد أن وقت النهاية بعد البداية.');return;}
    const payload={user_id:userId,title,schedule_data:data,updated_at:new Date().toISOString()};
    const result=editingId?await db.from('riwaq_student_schedules').update(payload).eq('id',editingId).eq('user_id',userId).select().single():await db.from('riwaq_student_schedules').insert(payload).select().single();
    if(result.error){say(result.error.message);return;}
    form.hidden=true;editingId=null;await load();say('تم حفظ الجدول.');
  });
  $('[data-schedule-import-button]').addEventListener('click',async()=>{
    if (!db || !userId) { say('سجّل الدخول أولاً لاستيراد الجدول.'); return; }
    const code=$('[data-schedule-import]').value.trim();
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(code)){say('أدخل رمز مشاركة صحيحاً.');return;}
    const {data,error}=await db.rpc('riwaq_import_student_schedule',{p_share_code:code});
    if(error){say(error.message);return;}
    $('[data-schedule-import]').value='';await load();say('تم استيراد نسخة مستقلة إلى جداولك. تعديلاتك لن تغيّر جدول صاحب المشاركة.');
  });
  load().catch(error=>say(error.message||'تعذر تحميل الجداول.'));
})();
