(() => {
  'use strict';
  const root = document.getElementById('schedule-exams-mode');
  if (!root) return;
  const $ = (id) => document.getElementById(id);
  const state = { db:null, owner:false, grants:[], scope:null, groups:[], subjects:[], courses:[], plans:[], rows:[], originalRows:[], planId:null, loaded:false, busy:false };
  const labels = {general:'جدول الامتحانات',theoretical:'امتحانات النظري',practical:'امتحانات العملي',midterm:'الامتحانات الشهرية',quiz:'الكويزات',daily:'الامتحانات اليومية',other:'جدول الامتحانات'};
  const esc = (v='') => String(v ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const say = (v) => { $('exam108-message').textContent = v || ''; };
  const addSay = (v) => { $('exam108-add-message').textContent = v || ''; };
  const stamp = (d,t) => new Date(`${d}T${t}:00+03:00`).toISOString();
  const datePart = (v) => { const d=new Date(v); return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,10); };
  const timePart = (v) => { const d=new Date(v); return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(11,16); };
  const scopeOk = (r) => !state.scope || (r.university_id===state.scope.university_id && r.academic_department_id===state.scope.academic_department_id && r.academic_stage_id===state.scope.academic_stage_id && r.study_shift===state.scope.study_shift);
  function can(action, group=null) {
    if(state.owner) return true;
    return state.grants.some(g=>g.enabled && g.permission==='exams' && g[`can_${action}`]===true && (!g.expires_at||Date.parse(g.expires_at)>Date.now()) && (!g.university_id||g.university_id===state.scope?.university_id) && (!g.department_id||g.department_id===state.scope?.academic_department_id) && (!g.stage_id||g.stage_id===state.scope?.academic_stage_id) && (!g.shift||g.shift===state.scope?.study_shift) && (!g.group_code||g.group_code===group));
  }
  function canNotify(){ return state.owner || state.grants.some(g=>g.enabled&&g.permission==='announcements'&&g.can_create===true&&(!g.expires_at||Date.parse(g.expires_at)>Date.now())); }
  function planGroups(){
    if($('exam108-scope-groups').value!=='selected') return state.groups;
    const selected=[...root.querySelectorAll('[data-plan-group]:checked')].map(x=>x.value);
    return state.groups.filter(g=>selected.includes(String(g.code)));
  }
  function fillSelect(el,items,placeholder,key='id',label='name'){
    el.replaceChildren(new Option(placeholder,''),...items.map(x=>new Option(x[label]||x.code,x[key])));
  }
  function renderGroupPicker(){
    const host=$('exam108-group-picker'); host.hidden=$('exam108-scope-groups').value!=='selected'; host.replaceChildren();
    state.groups.forEach(g=>{const l=document.createElement('label');l.className='exam108-check';const i=document.createElement('input');i.type='checkbox';i.value=g.code;i.dataset.planGroup='';i.checked=true;const t=document.createElement('span');t.textContent=g.name||`المجموعة ${g.code}`;l.append(i,t);host.append(l);});
    host.onchange=()=>{fillSelect($('exam108-one-group'),planGroups(),'اختر المجموعة','code','name');if($('exam108-target').value==='separate')renderSeparateGroups();};
  }
  function renderSeparateGroups(){
    const host=$('exam108-separate-fields');host.replaceChildren();const groups=planGroups();
    if(!groups.length){host.textContent='حدد مجموعة واحدة على الأقل.';return;}
    groups.forEach(g=>{const c=document.createElement('article');c.className='exam108-group-time';c.innerHTML=`<strong>${esc(g.name||g.code)}</strong><label>التاريخ<input type="date" data-date="${esc(g.code)}"></label><label>الوقت<input type="time" value="09:00" data-time="${esc(g.code)}"></label><label>القاعة<input data-room="${esc(g.code)}" maxlength="100"></label>`;host.append(c);});
  }
  function syncTarget(){const mode=$('exam108-target').value;$('exam108-one-wrap').hidden=mode!=='one';$('exam108-shared-fields').hidden=mode==='separate';$('exam108-separate-fields').hidden=mode!=='separate';if(mode==='separate')renderSeparateGroups();}
  function currentMeta(){return {title:$('exam108-title-input').value.trim()||labels[$('exam108-type').value]||labels.general,plan_type:$('exam108-type').value,course_id:$('exam108-course').value&&$('exam108-course').value!=='all'?Number($('exam108-course').value):null,group_mode:$('exam108-scope-groups').value,group_codes:planGroups().map(g=>String(g.code)),...state.scope};}
  function renderPlanSelect(){
    const select=$('exam108-target-plan');const keep=select.value;select.replaceChildren(new Option('بدون جدول — موعد مستقل',''),...state.plans.map(p=>new Option(p.title||labels[p.plan_type]||labels.general,p.id)));if(state.plans.some(p=>String(p.id)===String(keep)))select.value=keep;else if(state.planId)select.value=state.planId;
  }
  function renderItems(){
    const host=$('exam108-items');host.replaceChildren();$('exam108-count').textContent=String(state.rows.length);
    if(!state.rows.length){const e=document.createElement('div');e.className='exam108-empty';e.innerHTML='<strong>لا توجد مواد أو مواعيد في هذا الجدول</strong><span>يمكنك إضافة المواد لاحقاً؛ الجدول نفسه محفوظ.</span>';host.append(e);return;}
    const sortMode=$('exam108-items-sort')?.value||'date-asc';
    const orderedRows=state.rows.map((row,index)=>({row,index})).sort((a,b)=>{
      if(sortMode==='date-desc') return String(b.row.date||'').localeCompare(String(a.row.date||'')) || String(a.row.time||'').localeCompare(String(b.row.time||''));
      if(sortMode==='subject') return String(a.row.subject_name||'').localeCompare(String(b.row.subject_name||''),'ar');
      if(sortMode==='time') return String(a.row.time||'').localeCompare(String(b.row.time||''));
      return String(a.row.date||'').localeCompare(String(b.row.date||'')) || String(a.row.time||'').localeCompare(String(b.row.time||''));
    });
    orderedRows.forEach(({row:r,index})=>{
      const card=document.createElement('article');card.className='exam109-item-editor';
      const subjectOptions=state.subjects.map(s=>`<option value="${s.id}" ${String(s.id)===String(r.subject_id)?'selected':''}>${esc(s.name)}</option>`).join('');
      const activePlan=state.plans.find(p=>String(p.id)===String(state.planId));const itemGroups=activePlan?.group_mode==='selected'?state.groups.filter(g=>(activePlan.group_codes||[]).includes(String(g.code))):state.groups;
      const groupOptions=[new Option('كل المجموعات','').outerHTML,...itemGroups.map(g=>`<option value="${esc(g.code)}" ${String(g.code)===String(r.group_code||'')?'selected':''}>${esc(g.name||g.code)}</option>`)].join('');
      card.innerHTML=`<div class="exam109-item-head"><strong>العنصر ${index+1}</strong><button type="button" class="button button-danger" data-remove="${index}">حذف</button></div><div class="exam109-fields"><label>المادة<select data-field="subject_id"><option value="">اختر المادة</option>${subjectOptions}</select></label><label>النوع<select data-field="exam_kind"><option value="exam" ${r.exam_kind!=='quiz'?'selected':''}>امتحان</option><option value="quiz" ${r.exam_kind==='quiz'?'selected':''}>كويز</option></select></label><label>التاريخ<input type="date" data-field="date" value="${esc(r.date||'')}"></label><label>الوقت<input type="time" data-field="time" value="${esc(r.time||'09:00')}"></label><label>المجموعة<select data-field="group_code">${groupOptions}</select></label><label>القاعة<input data-field="room" value="${esc(r.room||'')}" maxlength="100"></label><label class="exam109-note">ملاحظة<input data-field="note" value="${esc(r.note||'')}" maxlength="250"></label></div>`;
      card.querySelectorAll('[data-field]').forEach(input=>input.addEventListener('change',()=>{const key=input.dataset.field;r[key]=key==='subject_id'?(input.value||null):input.value;if(key==='subject_id')r.subject_name=state.subjects.find(s=>String(s.id)===String(input.value))?.name||'';}));
      card.querySelector('[data-remove]').addEventListener('click',()=>{state.rows.splice(index,1);renderItems();});host.append(card);
    });
  }
  async function loadPlanEvents(planId){
    const result=await state.db.from('schedule_events').select('*,subjects(name)').eq('event_type','exam').eq('exam_plan_id',planId).order('event_at');
    if(result.error)throw result.error;
    state.originalRows=(result.data||[]).map(x=>({...x}));
    state.rows=state.originalRows.map(x=>({id:x.id,subject_id:x.subject_id,subject_name:x.subjects?.name||'',exam_kind:x.exam_kind||'exam',group_code:x.group_code||'',date:datePart(x.event_at),time:timePart(x.event_at),room:x.location||'',note:x.description||'',is_visible:x.is_visible}));
    renderItems();
  }
  async function loadPlans(){
    const host=$('exam108-saved');host.textContent='جارٍ تحميل الجداول…';
    const result=await state.db.from('riwaq_exam_plans').select('*').order('created_at',{ascending:false});
    if(result.error){host.textContent='تعذر تحميل الجداول: '+result.error.message;return;}
    state.plans=(result.data||[]).filter(scopeOk);const mode=$('exam108-plan-sort')?.value||'newest';state.plans.sort((a,b)=>mode==='oldest'?Date.parse(a.created_at||'')-Date.parse(b.created_at||''):mode==='name-asc'?String(a.title||labels[a.plan_type]||'').localeCompare(String(b.title||labels[b.plan_type]||''),'ar'):mode==='name-desc'?String(b.title||labels[b.plan_type]||'').localeCompare(String(a.title||labels[a.plan_type]||''),'ar'):Date.parse(b.created_at||'')-Date.parse(a.created_at||''));renderPlanSelect();host.replaceChildren();
    if(!state.plans.length){const p=document.createElement('p');p.className='exam108-empty';p.textContent='لا توجد جداول محفوظة بعد. أنشئ جدولاً فارغاً وسيظهر هنا مباشرة.';host.append(p);return;}
    for(const plan of state.plans){
      const card=document.createElement('article');card.className='exam108-saved-card';const title=document.createElement('div');const name=document.createElement('strong');name.textContent=plan.title||labels[plan.plan_type]||labels.general;const meta=document.createElement('p');meta.textContent=`${labels[plan.plan_type]||'جدول'} · ${plan.group_mode==='selected'?(plan.group_codes||[]).join('، '):'كل المجموعات'} · ${plan.status==='published'?'منشور':'مسودة'}`;title.append(name,meta);
      const actions=document.createElement('div');actions.className='exam108-saved-actions';const open=document.createElement('button');open.type='button';open.className='button button-secondary';open.textContent='فتح وتعديل';open.addEventListener('click',()=>openPlan(plan));const del=document.createElement('button');del.type='button';del.className='button button-danger';del.textContent='حذف الجدول';del.addEventListener('click',()=>removePlan(plan));actions.append(open,del);card.append(title,actions);host.append(card);
    }
  }
  async function openPlan(plan){
    state.planId=plan.id;$('exam108-title-input').value=plan.title||'';$('exam108-type').value=plan.plan_type||'general';$('exam108-course').value=plan.course_id?String(plan.course_id):'all';$('exam108-scope-groups').value=plan.group_mode||'all';renderGroupPicker();if(plan.group_mode==='selected')root.querySelectorAll('[data-plan-group]').forEach(x=>x.checked=(plan.group_codes||[]).includes(x.value));
    $('exam108-state').textContent='تعديل جدول محفوظ';$('exam108-target-plan').value=plan.id;fillSelect($('exam108-subject'),state.subjects.filter(s=>!plan.course_id||String(s.semester)===String(plan.course_id)),'اختر المادة');
    try{await loadPlanEvents(plan.id);say(`تم فتح «${plan.title||labels[plan.plan_type]}». تستطيع تعديل كل مادة وموعد ثم حفظ التغييرات.`);root.scrollIntoView({behavior:'smooth',block:'start'});}catch(e){say('تعذر تحميل عناصر الجدول: '+e.message);}
  }
  async function createPlan(){
    const scope=window.RiwaqAdminScope?.get();if(!scope){say('حدد القسم والمرحلة والدوام أولاً.');return;}if(!can('create')){say('لا تملك صلاحية إنشاء جدول في هذا النطاق.');return;}
    const meta=currentMeta();if(meta.group_mode==='selected'&&!meta.group_codes.length){say('اختر مجموعة واحدة على الأقل أو اختر كل المجموعات.');return;}
    const result=await state.db.from('riwaq_exam_plans').insert({...meta,status:'draft'}).select('*').single();
    if(result.error){say('تعذر إنشاء الجدول: '+result.error.message);return;}
    state.planId=result.data.id;state.rows=[];state.originalRows=[];$('exam108-state').textContent='جدول محفوظ — فارغ';$('exam108-target-plan').value=state.planId;renderItems();say('تم إنشاء الجدول الفارغ وحفظه فوراً. يمكنك إضافة المواد إليه الآن أو لاحقاً.');await loadPlans();$('exam108-target-plan').value=state.planId;
  }
  async function savePlanMeta(){
    if(!state.planId){say('أنشئ جدولاً أو افتح جدولاً محفوظاً أولاً.');return;}const result=await state.db.from('riwaq_exam_plans').update({...currentMeta(),updated_at:new Date().toISOString()}).eq('id',state.planId);
    if(result.error){say('تعذر تحديث بيانات الجدول: '+result.error.message);return;}say('تم تحديث بيانات الجدول.');await loadPlans();$('exam108-target-plan').value=state.planId;
  }
  function addItems(){
    const selectedPlan=$('exam108-target-plan').value||null;const plan=selectedPlan?state.plans.find(p=>String(p.id)===String(selectedPlan)):null;
    if(selectedPlan&&!plan){addSay('الجدول المحدد غير موجود؛ حدّث قائمة الجداول.');return;}
    const subjectId=$('exam108-subject').value;const subject=state.subjects.find(s=>String(s.id)===String(subjectId));if(!subject){addSay('اختر المادة.');return;}
    const kind=$('exam108-kind').value,mode=$('exam108-target').value,note=$('exam108-note').value.trim();const additions=[];
    const push=(group,date,time,room)=>additions.push({id:null,subject_id:subject.id,subject_name:subject.name,exam_kind:kind,group_code:group||'',date,time,room:room||'',note,is_visible:false});
    if(mode==='separate'){
      const groups=plan?(plan.group_mode==='selected'?state.groups.filter(g=>(plan.group_codes||[]).includes(String(g.code))):state.groups):planGroups();
      if(!groups.length){addSay('لا توجد مجموعات محددة لهذا النطاق.');return;}
      for(const g of groups){const d=$('exam108-separate-fields').querySelector(`[data-date="${CSS.escape(String(g.code))}"]`)?.value;const t=$('exam108-separate-fields').querySelector(`[data-time="${CSS.escape(String(g.code))}"]`)?.value;const room=$('exam108-separate-fields').querySelector(`[data-room="${CSS.escape(String(g.code))}"]`)?.value||'';if(!d||!t){addSay(`أكمل التاريخ والوقت للمجموعة ${g.code}.`);return;}push(g.code,d,t,room);}
    }else{const d=$('exam108-date').value,t=$('exam108-time').value;if(!d||!t){addSay('حدد التاريخ والوقت.');return;}const group=mode==='one'?$('exam108-one-group').value:'';if(mode==='one'&&!group){addSay('اختر المجموعة.');return;}if(mode==='all'&&plan?.group_mode==='selected'){(plan.group_codes||[]).forEach(g=>push(g,d,t,$('exam108-room').value.trim()));}else push(group,d,t,$('exam108-room').value.trim());}
    if(selectedPlan){if(state.planId!==selectedPlan){state.planId=selectedPlan;state.originalRows=[];}state.rows.push(...additions);$('exam108-state').textContent='إضافة إلى جدول محفوظ';}else{state.planId=null;state.originalRows=[];state.rows.push(...additions);$('exam108-state').textContent='مواعيد مستقلة بدون جدول';}
    addSay(`أُضيف ${additions.length} موعداً إلى المحرر. اضغط حفظ التغييرات لإتمام الحفظ.`);renderItems();
  }
  async function saveItems(publish){
    if(state.busy)return;const planId=$('exam108-target-plan').value||null;if(planId)state.planId=planId;
    const scope=window.RiwaqAdminScope?.get();if(!scope){say('حدد النطاق الدراسي أولاً.');return;}
    if(!state.rows.length){say('لا توجد عناصر لحفظها. الجدول الفارغ محفوظ مسبقاً ويمكنك إضافة المواد لاحقاً.');return;}
    const notify=publish&&!$('exam108-silent').checked;if(notify&&!canNotify()){say('لا تملك صلاحية إرسال إشعار. فعّل النشر الصامت.');return;}
    const payload=[];for(const row of state.rows){if(!row.subject_id||!row.date||!row.time){say('أكمل المادة والتاريخ والوقت لكل عنصر.');return;}if(!can(row.id?'update':'create',row.group_code||null)){say('لا تملك صلاحية تعديل أو إضافة هذا الموعد.');return;}payload.push({...scope,...(row.id?{id:row.id}:{}),event_type:'exam',exam_plan_id:state.planId,exam_plan_type:state.planId?($('exam108-type').value||'general'):(row.exam_kind==='quiz'?'quiz':'general'),exam_kind:row.exam_kind||'exam',title:state.planId?($('exam108-title-input').value.trim()||labels[$('exam108-type').value]||labels.general):(row.exam_kind==='quiz'?'كويز مستقل':'امتحان مستقل'),subject_id:row.subject_id,event_at:stamp(row.date,row.time),location:row.room||'',description:row.note||'',group_code:row.group_code||null,academic_group_id:row.group_code?window.RiwaqAdminScope?.groupId(row.group_code)||null:null,is_visible:publish?true:Boolean(row.is_visible)});}
    state.busy=true;$('exam108-save-draft').disabled=true;$('exam108-publish').disabled=true;say('جارٍ حفظ التغييرات…');
    try{
      const original=state.originalRows;const keep=payload.map(x=>x.id).filter(Boolean);const remove=original.filter(x=>!keep.includes(x.id));
      for(const row of payload){const id=row.id;const write={...row};delete write.id;const res=id?await state.db.from('schedule_events').update(write).eq('id',id).select('id').single():await state.db.from('schedule_events').insert(write).select('id').single();if(res.error)throw res.error;}
      if(remove.length){const del=await state.db.from('schedule_events').delete().in('id',remove.map(x=>x.id));if(del.error)throw del.error;}
      if(state.planId){const planUpdate=await state.db.from('riwaq_exam_plans').update({status:publish?'published':'draft',updated_at:new Date().toISOString()}).eq('id',state.planId);if(planUpdate.error)throw planUpdate.error;}
      if(notify){const groups=[...new Set(payload.map(x=>x.group_code||null))];for(const group of groups){const part=payload.filter(x=>(x.group_code||null)===group);const n=await state.db.from('riwaq_notifications').insert({title:part[0]?.exam_kind==='quiz'?'تم نشر كويز جديد':'تم تحديث جدول الامتحانات',body:`${part.length} موعداً.`,kind:'notice',university_id:scope.university_id,department_id:scope.academic_department_id,stage_id:scope.academic_stage_id,shift:scope.study_shift,group_code:group,published:true,publish_at:new Date().toISOString()});if(n.error)throw n.error;}}
      say(publish?'تم نشر العناصر وحفظ التغييرات.':'تم حفظ التغييرات كمسودة.');if(state.planId){const plan=state.plans.find(p=>p.id===state.planId);if(plan)await openPlan(plan);await loadPlans();}else{state.rows=[];state.originalRows=[];renderItems();}
    }catch(e){say('تعذر حفظ التغييرات: '+(e.message||'خطأ غير معروف'));}
    finally{state.busy=false;$('exam108-save-draft').disabled=false;$('exam108-publish').disabled=false;}
  }
  async function removePlan(plan){if(!confirm(`حذف الجدول «${plan.title||labels[plan.plan_type]}» وكل مواعيده؟`))return;const events=await state.db.from('schedule_events').delete().eq('exam_plan_id',plan.id);if(events.error){say('تعذر حذف مواعيد الجدول: '+events.error.message);return;}const result=await state.db.from('riwaq_exam_plans').delete().eq('id',plan.id);if(result.error){say('تعذر حذف الجدول: '+result.error.message);return;}if(state.planId===plan.id){state.planId=null;state.rows=[];state.originalRows=[];renderItems();}say('تم حذف الجدول ومواعيده.');await loadPlans();}
  async function loadStandalone(){const result=await state.db.from('schedule_events').select('*,subjects(name)').eq('event_type','exam').is('exam_plan_id',null).order('event_at');if(result.error){say('تعذر تحميل المواعيد المستقلة: '+result.error.message);return;}state.originalRows=(result.data||[]).filter(scopeOk);state.rows=state.originalRows.map(x=>({id:x.id,subject_id:x.subject_id,subject_name:x.subjects?.name||'',exam_kind:x.exam_kind||'exam',group_code:x.group_code||'',date:datePart(x.event_at),time:timePart(x.event_at),room:x.location||'',note:x.description||'',is_visible:x.is_visible}));state.planId=null;renderItems();$('exam108-target-plan').value='';$('exam108-state').textContent='مواعيد مستقلة';say(`تم تحميل ${state.rows.length} موعداً مستقلاً.`);}
  async function init(detail){
    if(!detail?.db||state.loaded)return;state.loaded=true;state.db=detail.db;state.owner=detail.owner===true;state.grants=detail.grants||[];
    await new Promise(resolve=>{let n=0;const poll=()=>{if(window.RiwaqAdminScope?.ready?.()||n++>60)resolve();else setTimeout(poll,100);};poll();});
    state.scope=window.RiwaqAdminScope?.get();state.groups=window.RiwaqAdminScope?.groups?.()||[];
    const [subs,courses]=await Promise.all([state.db.from('subjects').select('*').order('semester').order('sort_order'),state.db.from('courses').select('*').order('sort_order')]);if(subs.error){say('تعذر تحميل المواد: '+subs.error.message);return;}state.subjects=subs.data||[];state.courses=courses.data||[];
    fillSelect($('exam108-course'),state.courses,'كل الفصول');fillSelect($('exam108-subject'),state.subjects,'اختر المادة');fillSelect($('exam108-one-group'),state.groups,'اختر المجموعة','code','name');renderGroupPicker();syncTarget();
    $('exam108-course').addEventListener('change',()=>fillSelect($('exam108-subject'),state.subjects.filter(s=>$('exam108-course').value==='all'||String(s.semester)===$('exam108-course').value),'اختر المادة'));
    $('exam108-scope-groups').addEventListener('change',()=>{renderGroupPicker();fillSelect($('exam108-one-group'),planGroups(),'اختر المجموعة','code','name');});$('exam108-target').addEventListener('change',syncTarget);
    $('exam108-new-plan').addEventListener('click',createPlan);$('exam108-add-item').addEventListener('click',addItems);$('exam108-save-draft').addEventListener('click',()=>saveItems(false));$('exam108-publish').addEventListener('click',()=>saveItems(true));$('exam108-refresh').addEventListener('click',loadPlans);$('exam108-plan-sort')?.addEventListener('change',loadPlans);$('exam108-items-sort')?.addEventListener('change',renderItems);
    $('exam108-clear-items').addEventListener('click',()=>{if(confirm('مسح كل العناصر من المحرر؟')){state.rows=[];renderItems();}});
    const metaActions=$('exam108-new-plan').parentElement;const update=document.createElement('button');update.type='button';update.className='button button-secondary';update.textContent='حفظ بيانات الجدول';update.addEventListener('click',savePlanMeta);metaActions.append(update);
    const standalone=document.createElement('button');standalone.type='button';standalone.className='button button-secondary';standalone.textContent='تحميل المواعيد بدون جدول';standalone.addEventListener('click',loadStandalone);$('exam108-refresh').parentElement.append(standalone);
    $('exam108-target-plan').addEventListener('change',async()=>{const id=$('exam108-target-plan').value;if(id){const p=state.plans.find(x=>x.id===id);if(p)await openPlan(p);}else{state.planId=null;state.rows=[];state.originalRows=[];renderItems();$('exam108-state').textContent='مواعيد مستقلة بدون جدول';}});
    document.addEventListener('riwaq:scope-changed',async e=>{state.scope=e.detail?.scope||window.RiwaqAdminScope?.get();state.groups=e.detail?.groups||window.RiwaqAdminScope?.groups?.()||[];renderGroupPicker();await loadPlans();});
    await loadPlans();renderItems();
  }
  document.addEventListener('riwaq:admin-ready',e=>init(e.detail));
  document.addEventListener('riwaq:admin-panel',e=>{if(e.detail?.route==='schedule-exams'&&state.loaded){state.scope=window.RiwaqAdminScope?.get();state.groups=window.RiwaqAdminScope?.groups?.()||[];loadPlans();}});
})();
