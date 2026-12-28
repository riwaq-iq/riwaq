(() => {
  'use strict';
  const root = document.querySelector('[data-personal-schedule]');
  if (!root) return;
  const $ = (selector) => root.querySelector(selector);
  const db = window.RiwaqDb?.get?.();
  const form = $('[data-schedule-form]');
  const entries = $('[data-schedule-entries]');
  const board = $('[data-schedule-list]');
  const status = $('[data-schedule-status]');
  const template = $('[data-schedule-row-template]');
  const toolbar = $('[data-schedule-toolbar]');
  const selector = $('[data-schedule-select]');
  const days = ['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'];
  const kinds = {subject:'مادة',revision:'مراجعة',exam:'امتحان',task:'واجب',other:'أخرى'};
  let userId = null, schedules = [], activeId = null, editingId = null;
  const say = (message) => { status.textContent = message || ''; };
  const node = (tag, text, cls) => { const el=document.createElement(tag); if(text) el.textContent=text; if(cls) el.className=cls; return el; };

  function addRow(item = {}) {
    const row = template.content.firstElementChild.cloneNode(true);
    row.querySelector('[data-field="day"]').value = days.includes(item.day) ? item.day : 'الأحد';
    row.querySelector('[data-field="subject"]').value = item.subject || '';
    row.querySelector('[data-field="kind"]').value = kinds[item.kind] ? item.kind : 'subject';
    row.querySelector('[data-field="start"]').value = item.start || '08:00';
    row.querySelector('[data-field="end"]').value = item.end || '09:00';
    row.querySelector('[data-schedule-remove]').addEventListener('click', () => row.remove());
    entries.append(row);
  }
  function readRows() {
    return [...entries.querySelectorAll('.schedule-entry')].map(row => ({
      day: row.querySelector('[data-field="day"]').value,
      subject: row.querySelector('[data-field="subject"]').value.trim(),
      kind: row.querySelector('[data-field="kind"]').value,
      start: row.querySelector('[data-field="start"]').value,
      end: row.querySelector('[data-field="end"]').value,
    })).filter(row => row.subject && row.start && row.end && row.start < row.end);
  }
  function openEditor(schedule = null) {
    editingId = schedule?.id || null;
    form.elements.title.value = schedule?.title || 'جدولي الدراسي';
    $('[data-schedule-editor-title]').textContent = schedule ? 'تعديل المخطط الأسبوعي' : 'إنشاء مخطط أسبوعي';
    entries.replaceChildren();
    (schedule?.schedule_data?.length ? schedule.schedule_data : [{}]).forEach(addRow);
    form.hidden = false;
    form.scrollIntoView({behavior:'smooth',block:'center'});
  }
  function renderBoard(schedule) {
    board.replaceChildren();
    if (!schedule) {
      toolbar.hidden = true;
      const empty=node('div','','schedule-empty-state');
      empty.append(node('span','▦'),node('strong','لم تنشئ مخططك الأسبوعي بعد'),node('p','أضف فترات المواد والمراجعة والامتحانات، وستظهر موزعة على أيام الأسبوع هنا.'));
      board.append(empty); return;
    }
    const grid=node('div','','schedule-week-grid');
    const data=Array.isArray(schedule.schedule_data)?schedule.schedule_data:[];
    days.forEach(day=>{
      const dayRows=data.filter(item=>item.day===day).sort((a,b)=>String(a.start||'').localeCompare(String(b.start||'')));
      const card=node('section','','schedule-day');
      const head=node('div','','schedule-day-head');
      head.append(node('strong',day),node('small',String(dayRows.length)+' فترة'));
      const periods=node('div','','schedule-periods');
      if(!dayRows.length) periods.append(node('p','لا توجد فترات','schedule-day-empty'));
      dayRows.forEach(item=>{
        const period=node('article','','schedule-period');
        period.dataset.kind=kinds[item.kind]?item.kind:'subject';
        period.append(node('strong',item.subject||'نشاط دراسي'),node('time',`${item.start||'--:--'} – ${item.end||'--:--'}`),node('span',kinds[item.kind]||'مادة','schedule-period-kind'));
        periods.append(period);
      });
      card.append(head,periods);grid.append(card);
    });
    board.append(grid);
  }
  function render() {
    selector.replaceChildren(...schedules.map(schedule=>new Option(schedule.title||'جدول دراسي',schedule.id)));
    if(activeId && schedules.some(row=>row.id===activeId)) selector.value=activeId;
    else { activeId=schedules[0]?.id||null; if(activeId) selector.value=activeId; }
    const active=schedules.find(row=>row.id===activeId)||null;
    toolbar.hidden=!active;
    $('[data-schedule-share]').disabled=!active;
    $('[data-schedule-edit]').disabled=!active;
    $('[data-schedule-delete]').disabled=!active;
    renderBoard(active);
  }
  async function loadSubjectSuggestions() {
    const list=document.getElementById('schedule-subject-options');
    const academic=window.RiwaqAcademic;const prefs=academic?.read?.();
    if(!list||!prefs||!db)return;
    try{
      const result=await db.from('subjects').select('id,name,university_id,academic_department_id,academic_stage_id,study_shift,group_code,is_visible,sort_order').eq('is_visible',true).order('sort_order');
      if(result.error)return;
      const subjects=(result.data||[]).filter(subject=>academic.sameScope(subject,prefs));
      list.replaceChildren(...subjects.map(subject=>{const option=document.createElement('option');option.value=subject.name;return option;}));
    }catch{}
  }
  async function load() {
    if(!db){say('تعذر الاتصال بقاعدة البيانات.');return;}
    const session=await db.auth.getSession();userId=session.data?.session?.user?.id||null;
    if(!userId){say('سجّل الدخول لحفظ مخططك ومزامنته بين أجهزتك.');return;}
    const result=await db.from('riwaq_student_schedules').select('*').eq('user_id',userId).order('updated_at',{ascending:false});
    if(result.error){say('تعذّر تحميل المخطط. تأكد من تطبيق ترحيل قاعدة البيانات المحدّث.');return;}
    schedules=result.data||[];render();loadSubjectSuggestions();say(schedules.length?'مخططك محفوظ في حسابك ويمكنك مشاركة نسخة منه.':'ابدأ بإنشاء مخططك الأسبوعي.');
  }
  async function shareActive() {
    const schedule=schedules.find(row=>row.id===activeId);if(!schedule)return;
    const button=$('[data-schedule-share]');button.disabled=true;
    try{
      const {data,error}=await db.rpc('riwaq_share_student_schedule',{p_schedule_id:schedule.id});if(error)throw error;
      const code=String(data);try{await navigator.clipboard.writeText(code);say('تم نسخ رمز المشاركة. أرسله إلى الطالب ليستورد نسخة مستقلة من مخططك.');}
      catch{say('رمز المشاركة: '+code);}
    }catch(error){say(error.message||'تعذرت مشاركة المخطط.');}finally{button.disabled=false;}
  }
  async function deleteActive(){
    const schedule=schedules.find(row=>row.id===activeId);if(!schedule)return;
    if(!confirm(`هل تريد حذف مخطط «${schedule.title}»؟ النسخ التي استوردها الآخرون لن تتأثر.`))return;
    const button=$('[data-schedule-delete]');button.disabled=true;
    const result=await db.from('riwaq_student_schedules').delete().eq('id',schedule.id).eq('user_id',userId);
    if(result.error)say(result.error.message);else{await load();say('تم حذف المخطط.');}
    button.disabled=false;
  }
  $('[data-schedule-new]').addEventListener('click',()=>openEditor());
  $('[data-schedule-add]').addEventListener('click',()=>addRow());
  $('[data-schedule-cancel]').addEventListener('click',()=>{form.hidden=true;editingId=null;});
  $('[data-schedule-edit]').addEventListener('click',()=>openEditor(schedules.find(row=>row.id===activeId)||null));
  $('[data-schedule-share]').addEventListener('click',shareActive);
  $('[data-schedule-delete]').addEventListener('click',deleteActive);
  selector.addEventListener('change',()=>{activeId=selector.value;render();});
  form.addEventListener('submit',async event=>{
    event.preventDefault();if(!userId){say('سجّل الدخول أولاً لحفظ المخطط.');return;}
    const title=form.elements.title.value.trim(),data=readRows();
    if(!title||!data.length){say('أضف فترة واحدة صحيحة على الأقل، وتأكد أن وقت النهاية بعد البداية.');return;}
    const button=form.querySelector('[type="submit"]');button.disabled=true;
    const payload={user_id:userId,title,schedule_data:data,updated_at:new Date().toISOString()};
    try{
      const result=editingId
        ? await db.from('riwaq_student_schedules').update(payload).eq('id',editingId).eq('user_id',userId).select().single()
        : await db.from('riwaq_student_schedules').insert(payload).select().single();
      if(result.error)throw result.error;
      activeId=result.data.id;form.hidden=true;editingId=null;await load();say('تم حفظ مخططك الأسبوعي.');
    }catch(error){say(error.message||'تعذر حفظ المخطط.');}finally{button.disabled=false;}
  });
  $('[data-schedule-import-button]').addEventListener('click',async()=>{
    if(!db||!userId){say('سجّل الدخول أولاً لاستيراد المخطط.');return;}
    const code=$('[data-schedule-import]').value.trim();
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(code)){say('أدخل رمز مشاركة صحيحاً.');return;}
    const {data,error}=await db.rpc('riwaq_import_student_schedule',{p_share_code:code});
    if(error){say(error.message);return;}activeId=data;$('[data-schedule-import]').value='';await load();say('تم استيراد نسخة مستقلة إلى مخططاتك.');
  });
  load().catch(error=>say(error.message||'تعذر تحميل المخطط.'));
})();
