(() => {
  'use strict';
  const C = window.RiwaqCampus;
  const $ = (id) => document.getElementById(id);
  const panel = $('panel-campus');
  if (!C || !panel) return;
  const form = $('campus-editor'), fields = form.elements, status = $('campus-admin-status');
  const picker = $('campus-kind-picker');
  const help = {
    hours: 'حدد اليوم ووقت البداية والنهاية. أوقف «يوم دوام» إذا كان اليوم عطلة. لتغيير يوم محفوظ، افتحه من القائمة أدناه.',
  };
  const states = {draft:'مسودة',review:'قيد المراجعة',published:'منشور'};
  const permissions = ['view','create','update','publish','hide','delete'];
  let access, editing = null, records = [], refs = {}, revision = 0, tool = '', area = null;

  const configurations = {
    hours: {scope:'campus',extra:[['day','اليوم','day'],['start','بداية الدوام','time','08:30'],['end','نهاية الدوام','time','14:30'],['active','يوم دوام','checkbox',true]]},
    lecture: {refs:['slot','subject','note']},
    makeup: {refs:['slot','subject','room'],date:'موعد التعويض',extra:[['location','القاعة أو المكان']]},
    lab: {refs:['slot','subject','note'],extra:[['supplies','المستلزمات','textarea'],['page','رقم صفحة القراءة','number']]},
    room: {scope:'department',refs:['room'],extra:[['building','المبنى'],['floor','الطابق'],['entry','أقرب مدخل'],['image','رابط صورة القاعة','url']]},
    exam: {refs:['exam'],extra:[['chapters','الفصول المطلوبة، فصل بكل سطر','textarea'],['excluded','المحذوفات','textarea']]},
    assignment: {refs:['assignment'],extra:[['format','صيغة الملف المطلوبة']]},
    file: {refs:['subject','note'],extra:[['allow_save','إتاحة حفظ PDF على الجهاز','checkbox'],['light_url','رابط نسخة PDF خفيفة','url'],['size_mb','حجم PDF بالميغابايت','number']]},
    paper: {refs:['subject'],extra:[['year','السنة','number'],['round','الدور'],['solution','رابط الحل','url']]},
    quiz: {refs:['subject'],extra:[['choices','الخيارات، خيار بكل سطر','textarea'],['answer','رقم الخيار الصحيح (١ إلى ٥)','number'],['explanation','شرح الجواب','textarea']]},
    term: {refs:['subject'],extra:[['english','المصطلح بالإنجليزية'],['page','رقم الصفحة','number']]},
    summary: {refs:['subject'],extra:[['author','اسم صاحب الملخص إذا وافق']]},
    session: {refs:['subject'],date:'موعد الجلسة',extra:[['location','مكان الاجتماع']]},
    service: {scope:'campus',extra:[['location','مكان المراجعة'],['papers','المستمسكات','textarea']]},
    deadline: {date:'الموعد النهائي'},
    footer: {scope:'campus',extra:[['section','المجموعة','footer']]},
  };
  const referenceLabels = {subject:'المادة',note:'الملزمة',slot:'المحاضرة الأصلية',exam:'الامتحان',assignment:'الواجب',room:'القاعة'};
  const moduleFor = (kind) => C.types[kind]?.[1];
  const grantCurrent = (grant) => grant.enabled === true &&
    (!grant.expires_at || Date.parse(grant.expires_at) > Date.now());
  const guild = (module, scope = track(), strictGroup = false) => access?.grants.filter((grant) =>
    grantCurrent(grant) && grant.permission === module &&
    ['university_id','department_id','stage_id','shift'].every((key) =>
      !grant[key] || (scope && grant[key] === scope[key])) &&
    (!strictGroup || !grant.group_code || (scope && grant.group_code === scope.group_code))) || [];
  function can(kind, action, scope) {
    if (access?.owner) return true;
    return kind !== 'footer' && has(moduleFor(kind), action, scope);
  }
  function has(module, action, scope) {
    if (access?.owner) return true;
    return guild(module, scope || track(), true).some((grant) => grant['can_' + action] === true);
  }
  function any(kind) {
    return access?.owner || (kind !== 'footer' && guild(moduleFor(kind))
      .some((grant) => permissions.some((action) => grant['can_' + action])));
  }
  function tell(value) { status.textContent = value; }
  const selected = () => configurations[tool] ? tool : '';
  const requestKind = () => tool.startsWith('request-') ? tool.slice(8)
    : ['summary','session'].includes(tool) ? tool : '';
  const requestFor = (kind) => C.requestPermissions[kind];
  const allowed = (module) => Boolean(access?.owner || guild(module)
    .some((grant) => permissions.some((action) => grant['can_' + action])));
  const allowedTool = (key) => key.startsWith('request-')
    ? allowed(requestFor(key.slice(8)))
    : any(key);
  function renderPicker() {
    picker.replaceChildren();
    const buttons = C.element('div',null,'campus-tool-buttons');
    for (const key of (area?.tools || []).filter(allowedTool)) {
      const [label,,glyph] = C.types[key] || [];
      const [requestLabel,requestGlyph] = C.requests[key.slice(8)] || [];
      const title = label || C.permissions[requestFor(key.slice(8))] || requestLabel;
      const button = C.control(title,() => choose(key),glyph || requestGlyph);
      button.dataset.campusTool = key;
      button.setAttribute('aria-pressed',String(tool===key));
      buttons.append(button);
    }
    if (buttons.childElementCount) picker.append(buttons);
  }
  function setPanels() {
    const kind = selected();
    const hasEditor = kind && (access.owner || guild(moduleFor(kind))
      .some((grant) => grant.can_create));
    $('campus-form-panel').hidden = !hasEditor;
    $('campus-list-panel').hidden = !kind;
    $('campus-review').hidden = !requestKind();
    if (kind) $('campus-list-title').textContent = kind==='hours' ? 'أيام الدوام المحفوظة' : 'المحتوى المحفوظ';
    if (requestKind()) {
      const request = requestKind();
      $('campus-review-title').textContent = ({
        summary:'ملخصات الطلاب الواردة', session:'اقتراحات جلسات المذاكرة',
        missing:'طلبات الملازم الناقصة', term:'اقتراحات قاموس المادة',
      })[request];
    }
  }
  async function loadTool() {
    await Promise.all([loadItems(),loadRequests()]);
  }
  function choose(key) {
    if (!allowedTool(key)) return;
    tool = key;
    editing = null;
    for (const button of picker.querySelectorAll('[data-campus-tool]'))
      button.setAttribute('aria-pressed',String(button.dataset.campusTool===tool));
    setPanels();
    reload();
  }
  function track() {
    const context = window.RiwaqAdminScope?.get();
    if (!context) return null;
    return { university_id:context.university_id, department_id:context.academic_department_id,
      stage_id:context.academic_stage_id,shift:context.study_shift,group_code:fields.group.value || null };
  }
  function scope(audience = fields.audience.value) {
    const value = track();
    if (audience === 'campus')
      return {university_id:null,department_id:null,stage_id:null,shift:null,group_code:null};
    if (audience === 'department' && value)
      return {...value,stage_id:null,shift:null,group_code:null};
    return value;
  }
  const option = (label,value) => new Option(label,value);
  function sameTrack(row) {
    const value = track();
    return value && row.academic_department_id === value.department_id &&
      row.academic_stage_id === value.stage_id && row.study_shift === value.shift &&
      (!row.group_code || row.group_code === value.group_code);
  }
  function assignChoices(select, entries, wanted) {
    select.replaceChildren(option('اختر…',''), ...entries.map((row) => option(row.label,row.id)));
    if (wanted) select.value = wanted;
  }
  function dateValue(iso) {
    if (!iso) return '';
    const value = C.baghdad(new Date(iso));
    return value.day + 'T' + value.time;
  }
  function syncRefs(row = editing) {
    const host = $('campus-references');
    const active = configurations[selected()]?.refs || [];
    const prior = Object.fromEntries([...host.querySelectorAll('select')].map((el)=>[el.name,el.value]));
    host.replaceChildren();
    for (const kind of active) {
      const label = C.element('label', referenceLabels[kind]);
      const select = C.element('select'); select.name = kind;
      let options;
      if (kind === 'subject') options = refs.subjects?.filter(sameTrack).map((s)=>({id:s.id,label:s.name}));
      if (kind === 'note') {
        const subject = fields.subject?.value;
        options = refs.notes?.filter((n)=>n.subject_id === subject &&
          (!n.group_code || n.group_code === track()?.group_code)).map((n)=>({id:n.id,label:n.title}));
      }
      if (kind === 'room') options = refs.rooms?.filter((r)=>!r.department_id || r.department_id===track()?.department_id).map((r)=>({id:r.id,label:r.name}));
      if (kind === 'slot') options = refs.slots?.filter((s)=>sameTrack(s) && s.group_code && s.slot_type==='lecture')
        .map((s)=>({id:s.id,label:[C.days[s.day_of_week],s.start_time?.slice(0,5),s.subjects?.name || s.title].filter(Boolean).join(' · ')}));
      if (['exam','assignment'].includes(kind)) options = refs.events?.filter((r)=>r.event_type === kind && sameTrack(r))
        .map((r)=>({id:r.id,label:r.title+' · '+C.dateText(r.event_at)}));
      assignChoices(select,options || [],prior[kind] || row?.[(kind==='exam'||kind==='assignment'?'event':kind)+'_id']);
      if (kind === 'subject') select.addEventListener('change', () => syncRefs(null));
      label.append(select); host.append(label);
    }
  }
  function addExtra(host, spec, value) {
    const [key,label,type = 'text',fallback] = spec;
    const wrap = C.element('label',label);
    let input;
    if (['day','footer'].includes(type)) {
      input=C.element('select');
      const options=type==='day'?C.days.map((d,i)=>[d,String(i)]):[['الدراسة','study'],['المساعدة','help']];
      input.append(...options.map(([name,id])=>option(name,id)));
    } else {
      input=C.element(type==='textarea'?'textarea':'input');
      if (type!=='textarea') input.type=type;
      if (type==='number') {input.min='1';input.max='9999';}
      if (type==='textarea') {input.rows=3;input.maxLength=2400;}
      if (type==='text') input.maxLength=240;
    }
    input.name='extra_' + key;
    if (type==='checkbox') {
      input.checked = Boolean(value ?? fallback);
      wrap.classList.add('campus-check');
    } else input.value = Array.isArray(value) ? value.join('\n') : value ?? fallback ?? input.value;
    wrap.append(input); host.append(wrap);
  }
  function syncAccess() {
    const kind=selected();
    $('campus-save').disabled = !kind || !can(kind,editing ? 'update' : 'create',editing || scope()) ||
      (editing?.status==='published' && !can(kind,'publish',editing));
    fields.group.disabled=!!editing || fields.audience.value!=='track';
    fields.group.closest('label').hidden=fields.audience.value!=='track';
    const scopedReferences = configurations[kind]?.refs?.some((key) => key!=='room');
    for (const option of fields.audience.options) {
      const target = option.value;
      const matchesTool = scopedReferences ? target==='track'
        : kind!=='room' || target!=='track';
      option.hidden = target!==fields.audience.value &&
        (!matchesTool || (!access.owner && target!=='track' && !can(kind,'create',scope(target))));
      option.disabled = option.hidden;
    }
    fields.audience.closest('label').hidden = !editing &&
      [...fields.audience.options].filter((option)=>!option.hidden).length===1;
    fields.audience.disabled=!!editing;
  }
  function showEditor(row = null) {
    editing = row;
    const kind = row?.kind || selected(), config = configurations[kind];
    if (!config) return;
    const sameGroup = fields.group.value;
    fields.audience.value = row
      ? row.stage_id ? 'track' : row.department_id ? 'department' : 'campus'
      : config.scope && (config.scope !== 'campus' || access.owner) ? config.scope : 'track';
    fields.group.value = row ? row.group_code || '' : sameGroup;
    if (!row && kind==='hours' && !access.owner) {
      const prior = fields.audience.value;
      const choices = ['campus','department','track'];
      for (const candidate of choices) {
        fields.audience.value = candidate;
        if (can(kind,'create',scope()) || can(kind,'update',scope())) break;
      }
      if (!can(kind,'create',scope()) && !can(kind,'update',scope())) fields.audience.value = prior;
    }
    fields.title.value = row?.title || (kind==='hours'?'ساعات الدوام':'');
    fields.body.value = row?.body || '';
    fields.url.value = row?.url || '';
    fields.date.value = dateValue(row?.starts_at);
    $('campus-title-field').hidden = $('campus-body-field').hidden = $('campus-url-field').hidden = kind==='hours';
    $('campus-form-help').textContent = help[kind] || '';
    $('campus-form-help').hidden = !help[kind];
    $('campus-date-field').hidden=!config.date;
    $('campus-date-label').textContent=config.date||'الموعد';
    const extras=$('campus-admin-extra');
    extras.replaceChildren();
    for (const spec of config.extra || []) {
      const value = row?.data?.[spec[0]];
      addExtra(extras,spec,spec[0]==='answer' && value!=null ? Number(value)+1:value);
    }
    $('campus-references').replaceChildren();
    syncRefs(row);
    syncAccess();
    const [label,,glyph] = C.types[kind];
    $('campus-form-title').replaceChildren(C.icon(glyph), (row ? 'تعديل ' : kind === 'hours' ? 'ضبط ' : 'إضافة ') + label);
  }
  function rowData() {
    const kind=selected(), config=configurations[kind], payload={};
    for(const [name,,type] of config.extra || []) {
      const input=fields['extra_'+name];
      if (type==='checkbox') payload[name]=input.checked;
      else if (name==='answer') payload[name]=input.value ? Number(input.value)-1 : null;
      else if (['choices','chapters'].includes(name)) payload[name]=input.value.split('\n').map(s=>s.trim()).filter(Boolean);
      else if (input.value.trim()) payload[name]=type==='number'||type==='day'?Number(input.value):input.value.trim();
    }
    const reference = {};
    for (const name of config.refs||[])
      reference[(name==='exam'||name==='assignment'?'event':name)+'_id']=fields[name]?.value||null;
    const audience=editing || scope();
    if (!audience) throw Error('اختر المسار الدراسي أولًا.');
    const value = Object.fromEntries(['university_id','department_id','stage_id','shift','group_code'].map((key)=>[key,audience[key]||null]));
    if (kind==='room') value.group_code=null;
    return {...value,...reference,kind,title:fields.title.value.trim(),body:fields.body.value.trim(),
      url:fields.url.value.trim()||null,starts_at:config.date && fields.date.value
        ? new Date(fields.date.value+'+03:00').toISOString() : null,data:payload};
  }
  function adminCard(title, detail) {
    const article=C.element('article',null,'campus-record');
    article.append(C.element('h3',title),C.element('p',detail));
    return article;
  }
  function rowCanSee(row) {
    return permissions.some((action)=>can(row.kind,action,row));
  }
  async function change(row, patch, button) {
    button.disabled=true;
    try {
      let req=access.db.from('riwaq_study_content');
      req=patch?req.update(patch):req.delete();
      await C.query(req.eq('id',row.id).eq('updated_at',row.updated_at).select('id').single());
      await loadItems();
      tell(patch?.status==='published'?'نُشر المحتوى للطلاب.':patch?'حُفظت الحالة.':'حُذف المحتوى.');
    } catch(e) {tell(e.message||'تعذّر حفظ التغيير.');}
    finally {button.disabled=false;}
  }
  async function loadItems() {
    const version=revision, kind=selected();
    const list=$('campus-admin-list');
    list.replaceChildren();
    if (!kind) return;
    const rows=await C.pages(()=>access.db.from('riwaq_study_content').select('*').eq('kind',kind).order('id'));
    if(version!==revision || kind!==selected()) return;
    const current=track();
    records=rows.filter((row)=>rowCanSee(row) && (!row.department_id ||
      (row.department_id===current?.department_id && (!row.stage_id||row.stage_id===current.stage_id) &&
        (!row.shift||row.shift===current.shift))));
    records.sort((a,b)=>String(b.updated_at).localeCompare(String(a.updated_at)));
    if(!records.length) list.append(C.element('p','ماكو محتوى في هذا النطاق.'));
    for(const row of records) {
      const day = row.kind==='hours' && C.days[row.data?.day];
      const detail = day ? row.data.active ? ' · '+row.data.start+'–'+row.data.end : ' · عطلة' : '';
      const scopeName = row.group_code ? ' · المجموعة '+row.group_code : row.stage_id
        ? ' · المرحلة والدوام المحددان' : row.department_id ? ' · القسم' : ' · كل الجامعة';
      const card=adminCard(day || row.title,states[row.status]+detail+scopeName);
      const actions=C.element('div',null,'campus-actions');
      if(can(row.kind,'update',row) && (row.status!=='published' || can(row.kind,'publish',row)))
        actions.append(C.control('تعديل',()=>{$('campus-form-panel').hidden=false;showEditor(row);$('campus-form-panel').scrollIntoView({block:'start'});},'settings'));
      if(row.status==='draft' && (can(row.kind,'update',row)||can(row.kind,'create',row)))
        actions.append(C.control('إرسال للمراجعة',(e)=>change(row,{status:'review'},e.currentTarget),'flag'));
      if(can(row.kind,row.status==='published'?'hide':'publish',row))
        actions.append(C.control(row.status==='published'?'إعادة إلى مسودة':'نشر',(e)=>
          change(row,{status:row.status==='published'?'draft':'published'},e.currentTarget),'check'));
      if(can(row.kind,'delete',row) && (row.status!=='published'||can(row.kind,'hide',row)))
        actions.append(C.control('حذف',(e)=>{if(confirm('حذف هذا المحتوى؟')) change(row,null,e.currentTarget);},'x'));
      if(row.body) {
        const details=C.element('details');
        details.append(C.element('summary','المعاينة'),C.element('p',row.body));
        card.append(details);
      }
      card.append(actions); list.append(card);
    }
  }
  async function loadRequests() {
    const host=$('campus-review-list');
    host.replaceChildren();
    $('campus-review-count').textContent='';
    const current=track(), request=requestKind(), version=revision;
    const module=requestFor(request);
    $('campus-review').hidden=!request || !allowed(module);
    if ($('campus-review').hidden) return;
    let q=access.db.from('riwaq_study_requests').select('*').eq('kind',request).order('created_at',{ascending:false}).limit(150);
    if(current?.department_id) q=q.eq('department_id',current.department_id);
    const rows=await C.query(q);
    if (request!==requestKind() || version!==revision) return;
    const items=(rows||[]).filter((item)=>permissions.some((action)=>has(module,action,item)));
    $('campus-review-count').textContent=items.filter((r)=>r.status==='new'||r.status==='review').length+' بانتظار الرد';
    if (!items.length) host.append(C.element('p','لا توجد طلبات في هذا النطاق.'));
    for(const item of items) {
      const card=adminCard(item.title,C.requests[item.kind]?.[0]+' · المجموعة '+item.group_code+
        (item.page_number?' · الصفحة '+item.page_number:'')+' · '+C.requestStatus(item));
      card.append(C.element('p',item.body));
      const url=C.https(item.url);
      if(url) card.append(C.anchor('فتح المرفق',url,'files'));
      const target = C.requestLink(item);
      if (target && item.note_id) card.append(C.anchor(target.label, target.href, 'book-open'));
      if(item.reply) card.append(C.element('p',item.reply));
      if(item.status!=='approved' && has(module,'update',item)) {
        const isReport = C.isNoteReport(item.kind);
        const label=C.element('label', isReport ? 'الرد للطالب (اختياري)' : 'الرد');
        const reply=C.element('textarea');reply.rows=2;reply.maxLength=3500;reply.value=item.reply;
        label.append(reply);
        const buttons=C.element('div',null,'campus-actions');
        const update=(state)=>(event)=>{
          const button=event.currentTarget;
          button.disabled=true;
          C.query(access.db.rpc('riwaq_review_request_v68',{p_id:item.id,p_status:state,p_reply:reply.value}))
            .then(()=>loadTool())
            .then(()=>tell('حُفظ الرد.')).catch((e)=>tell(e.message)).finally(()=>{button.disabled=false;});
        };
        buttons.append(
          C.control(item.status === 'closed' ? 'إعادة فتح' : 'قيد المراجعة', update('review'), 'flag'),
          C.control(isReport ? 'تم الحل' : 'رد وإغلاق', update('closed'), 'check'),
        );
        if(['summary','session','term'].includes(item.kind) && has(module,'publish',item))
          buttons.append(C.control('اعتماد ونشر',update('approved'),'check','campus-button primary'));
        card.append(label,buttons);
      }
      host.append(card);
    }
  }
  async function reload() {
    if(!access || panel.hidden) return;
    const attempt=++revision;
    if (!tool) return;
    const kind = selected();
    const codes=window.RiwaqAdminScope?.groups()||[];
    const previous = fields.group.value;
    fields.group.replaceChildren(option('كل المجموعات',''),...codes.map((g)=>option('المجموعة '+g.code,g.code)));
    fields.group.value = codes.some((item)=>item.code===previous) ? previous : '';
    if (!access.owner && kind) {
      const grants = guild(moduleFor(kind));
      const context = track();
      const scoped = grants.filter((grant)=>['university_id','department_id','stage_id','shift']
        .every((key)=>!grant[key] || grant[key]===context?.[key]));
      if (scoped.length && !scoped.some((grant)=>!grant.group_code || grant.group_code===fields.group.value)) {
        const next = scoped.find((grant)=>codes.some((item)=>item.code===grant.group_code));
        fields.group.value = next?.group_code || '';
      }
    }
    $('campus-form-panel').hidden=true;
    tell('جارٍ تحميل الأداة…');
    try {
      if (!kind) {
        await loadRequests();
        if (attempt===revision) tell('');
        return;
      }
      const db=access.db;
      const tables={subjects:db.from('subjects').select('id,name,academic_department_id,academic_stage_id,study_shift,group_code'),
        notes:db.from('notes').select('id,title,subject_id,group_code'),
        slots:db.from('weekly_schedule_slots').select('*,subjects(name)'),
        rooms:db.from('riwaq_rooms').select('id,name,department_id').eq('active',true),
        events:db.from('schedule_events').select('id,title,event_at,event_type,academic_department_id,academic_stage_id,study_shift,group_code')};
      const current=track();
      for (const name of ['subjects','slots','events']) {
        if(current?.department_id) tables[name]=tables[name].eq('academic_department_id',current.department_id);
        if(current?.stage_id) tables[name]=tables[name].eq('academic_stage_id',current.stage_id);
      }
      const data=await Promise.all(Object.entries(tables).map(async ([key,query])=>[key,await C.query(query)]));
      if(attempt!==revision) return;
      refs=Object.fromEntries(data);
      setPanels();
      showEditor();
      await loadTool();
      if (attempt===revision) tell('');
    } catch(e) {
      if (attempt===revision) tell('تعذّر تحميل الأداة. تحقق من الاتصال وترقية قاعدة البيانات.');
    }
  }

  form.addEventListener('submit',async(e)=>{
    e.preventDefault();
    const button=$('campus-save'), row=editing;
    button.disabled=true;
    try {
      const value=rowData();
      const table=access.db.from('riwaq_study_content');
      const q=row?table.update(value).eq('id',row.id).eq('updated_at',row.updated_at):
        table.insert({...value,status:'draft'});
      await C.query(q.select('id').single());
      showEditor();
      await loadItems();
      tell(row?'حُفظ التعديل.':'حُفظت المسودة. راجعها ثم انشرها من القائمة.');
    } catch(e2) {tell(e2.message||'تعذّر الحفظ.');}
    finally {syncAccess();}
  });
  $('campus-cancel').onclick=()=>{ setPanels(); showEditor(); };
  fields.audience.addEventListener('change',()=>{syncAccess();syncRefs();});
  fields.group.addEventListener('change',()=>{syncAccess();syncRefs();});
  document.addEventListener('riwaq:scope-changed',reload);
  document.addEventListener('riwaq:admin-panel',(event)=>{
    if(event.detail.panel!=='campus') return;
    access=event.detail;
    area=C.areas[event.detail.area];
    if (!area) return;
    $('campus-area-title').textContent=area.label;
    const available=area.tools.filter(allowedTool);
    if (!available.includes(tool)) tool=available.length===1 ? available[0] : '';
    renderPicker();
    setPanels();
    if (tool) reload();
    else tell('');
  });
})();
