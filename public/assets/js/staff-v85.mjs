import { rosterCode, csvRows, excelSheets, pdfCandidates, validateRoster } from './roster-file.mjs';

const by = id => document.getElementById(id);
const db = window.RiwaqDb?.get();
const catalog = {groups:[], stages:[], departments:[], subjects:[], accounts:[], schools:[], assignments:[]};
const scopeInputs = ['department','stage','shift','group','year','semester'];
let ownerId, scopeVersion = 0, fileVersion = 0, saved = [], draft = [], matrix = [], sheets = [], rosterReady = false, writing = false;
function value(id) { return by(id).value; }
function notice(id, text) { by(id).textContent = text; }
function errorText(err) {
  if (err?.code==='PGRST202' || err?.code==='42P01') return 'خدمة الحضور غير مجهزة. تحقّق من ترقية قاعدة البيانات حتى v90.';
  if (err?.code==='42501') return 'هذه الإدارة متاحة لمالك رواق فقط.';
  if (err instanceof TypeError || /fetch|network/i.test(err?.message||'')) return 'تعذّر الاتصال. تحقّق من الشبكة وحاول مجددًا.';
  return err?.message || 'تعذّرت قراءة البيانات.';
}
function options(id, choices, initial='', keep=true) {
  const select=by(id), prev=select.value;
  select.replaceChildren(...(initial?[new Option(initial,'')]:[]),...choices.map(([v,label])=>new Option(label,v)));
  if(keep && prev && choices.some(([v])=>String(v)===prev)) select.value=prev;
}
function optionLabel(id) { return by(id).selectedOptions[0]?.text || ''; }
async function result(query) {
  const {data,error} = await query;
  if(error) throw error;
  return data;
}
async function pages(query) {
  const records=[];
  for(let i=0;;i+=250) {
    const part=await result(query().range(i,i+249));
    records.push(...part);
    if(part.length<250) return records;
  }
}
function datePair() {
  const year=Number(value('year'));
  return by('year').validity.valid && year>=2000 && year<=2100 ? year+'-'+(year+1)+' / S'+value('semester') : '';
}
function accountLabel(account) {
  const name=account.display_name || account.email || 'حساب';
  const kind=account.is_anonymous ? 'زائر' : 'حساب';
  const handle=account.username ? '@'+account.username : (account.email || account.id.slice(-6));
  return `${name} · ${kind} · ${handle}`;
}
function selectedGroup() { return catalog.groups.find(row=>row.id===value('group')); }
function lockScope(on) {
  for(const id of scopeInputs) by(id).disabled=on;
  by('roster-file').disabled=on; by('read-paste').disabled=on;
  by('assignment-form').querySelector('[type=submit]').disabled=on||!value('group')||!value('subject');
}
function resetPreview() {
  by('confirmed').checked=false; by('save-roster').disabled=true;
}
function clearFile() {
  fileVersion++; matrix=[]; sheets=[]; by('sheet-wrap').hidden=true;
  by('map-cols').hidden=true; by('roster-file').value=''; by('roster-paste').value='';
}
function renderRoster() {
  by('review').hidden=!draft.length;
  by('count').textContent=draft.length+' طالب';
  const rows=document.createDocumentFragment();
  draft.forEach((r,i)=>{
    const tr=document.createElement('tr');
    for(const field of ['code','name']) {
      const td=document.createElement('td'), input=document.createElement('input');
      input.value=r[field]||''; input.dataset.field=field; input.dataset.index=i;
      input.maxLength=field==='code'?30:150; input.autocomplete='off';
      input.setAttribute('aria-label',(field==='code'?'كود الطالب':'اسم الطالب')+' في الصف '+(i+1));
      td.append(input); tr.append(td);
    }
    const linked=document.createElement('td');
    linked.textContent=r.user_id ? catalog.accounts.find(a=>a.id===r.user_id)?.display_name||'حساب مرتبط' : '—';
    tr.append(linked);
    const action=document.createElement('td'),remove=document.createElement('button');
    remove.type='button';remove.textContent='إزالة';remove.setAttribute('aria-label','إزالة '+r.name);
    remove.onclick=()=>{if(!writing){draft.splice(i,1);renderRoster();}};
    action.append(remove);tr.append(action);rows.append(tr);
  });
  by('roster-rows').replaceChildren(rows);
  options('bind-code',draft.map((r,i)=>[String(i),r.code+' · '+r.name]),'اختر طالبًا',false);
  by('bind-user').value=''; resetPreview();
}
by('roster-rows').addEventListener('input',e=>{
  const input=e.target, row=draft[Number(input.dataset.index)];
  if(!row || !['code','name'].includes(input.dataset.field)) return;
  row[input.dataset.field]=input.value;
  by('bind-code').options[Number(input.dataset.index)+1].text=row.code+' · '+row.name;
  resetPreview();
});
by('bind-apply').addEventListener('click',()=>{
  if(!value('bind-code') || !value('bind-user')) { notice('roster-notice','اختر طالب الكشف والحساب المؤكّد أولًا.'); return; }
  draft[Number(value('bind-code'))].user_id=value('bind-user');
  renderRoster(); notice('roster-notice','عُدّل الربط في المعاينة. اعتمد القائمة لحفظه.');
});
function renderAssignments() {
  const host=by('assignments'); host.replaceChildren();
  const assignments=catalog.assignments.filter(a=>a.group_id===value('group')&&a.term===datePair());
  for(const a of assignments) {
    const row=document.createElement('div'), text=document.createElement('div'), sub=document.createElement('small'), button=document.createElement('button');
    row.className='staff-entry'; text.textContent=a.teacher_name+' · '+a.subject_name;
    sub.textContent=a.active?'الإسناد فعّال':'الإسناد موقوف'; text.append(sub);
    button.type='button'; button.textContent=a.active?'إيقاف الإسناد':'إعادة التفعيل';
    button.onclick=async()=>{
      if(writing) return;
      button.disabled=true;
      try {
        if(a.active && !confirm('إيقاف إسناد '+a.subject_name+' لهذا التدريسي؟ سيُوقف التسجيل الإلكتروني المفتوح لهذه المادة.')) return;
        await result(db.rpc('rq85_set_assignment',{p_id:a.id,p_active:!a.active}));
        a.active=!a.active; renderAssignments(); notice('assignment-notice','حُدّث الإسناد.');
      } catch(err){ notice('assignment-notice',errorText(err)); }
      finally {button.disabled=false;}
    };
    row.append(text,button);host.append(row);
  }
  if(!assignments.length) host.textContent='لا توجد مواد مسندة لهذا الفصل والمجموعة.';
}
async function loadScope() {
  const version=++scopeVersion;
  clearFile(); draft=[]; saved=[]; rosterReady=false;
  notice('roster-notice',''); notice('assignment-notice','');
  options('stage',catalog.stages.filter(s=>s.department_id===value('department')).map(s=>[s.id,s.name]));
  options('group',catalog.groups.filter(g=>g.stage_id===value('stage')&&g.shift===value('shift')).map(g=>[g.id,g.code]));
  const g=selectedGroup(), dep=catalog.departments.find(d=>d.id===value('department'));
  options('subject',catalog.subjects.filter(s=>g&&(!s.university_id||s.university_id===dep?.university_id)&&(!s.academic_department_id||s.academic_department_id===value('department'))&&(!s.academic_stage_id||s.academic_stage_id===g.stage_id)&&(!s.study_shift||s.study_shift===g.shift)&&(!s.group_code||s.group_code===g.code)).map(s=>[s.id,s.name]),'اختر المادة');
  by('assignment-form').querySelector('[type=submit]').disabled=!g;
  renderRoster(); renderAssignments();
  const term=datePair();
  if(!g||!term){notice('scope-caption','اختر مجموعة وسنة دراسية صحيحة.'); return;}
  notice('scope-caption',[optionLabel('department'),optionLabel('stage'),optionLabel('shift'),'المجموعة '+g.code,term].join(' · '));
  notice('roster-notice','جارٍ قراءة كشف الفصل…');
  try {
    const data=await pages(()=>db.rpc('rq85_roster',{p_group:g.id,p_term:term}));
    if(version!==scopeVersion) return;
    saved=data; draft=data.map(r=>({...r}));rosterReady=true; renderRoster();
    notice('roster-notice',data.length?'الكشف المعتمد يضم '+data.length+' طالب. استيراد ملف جديد يحدّث قائمة هذا الفصل.':'لا يوجد كشف معتمد لهذا الفصل.');
  } catch(err) { if(version===scopeVersion)notice('roster-notice',errorText(err)); }
}
for(const id of scopeInputs) by(id).addEventListener('change',loadScope);
by('assignment-form').addEventListener('submit',async e=>{
  e.preventDefault();
  if(writing || !ownerId || !datePair() || !value('group') || !value('teacher') || !value('subject')) return;
  writing=true; lockScope(true);
  try {
    await result(db.rpc('rq85_assign',{p_teacher:value('teacher'),p_subject:value('subject'),p_group:value('group'),p_term:datePair()}));
    catalog.assignments=await pages(()=>db.rpc('rq85_assignments').order('id'));
    renderAssignments(); notice('assignment-notice','حُفظ إسناد المادة إلى التدريسي.');
  } catch(err) { notice('assignment-notice',errorText(err)); }
  finally {writing=false;lockScope(false);}
});
function mapColumns() {
  const c=Number(value('code-col')), n=Number(value('name-col'));
  const rows=matrix.slice(by('has-header').checked?1:0);
  draft=rows.map(row=>({code:rosterCode(row[c]),name:(row[n]||'').trim()}));
  if(c===n) {draft=[]; notice('roster-notice','اختر عمودين مختلفين للكود والاسم.');}
  else notice('roster-notice','راجع الأكواد والأسماء وعدد الطلاب قبل اعتماد القائمة.');
  for(const row of draft) {
    const same=saved.find(old=>old.code===row.code && old.name===row.name);
    if(same?.user_id) row.user_id=same.user_id;
  }
  renderRoster();
}
function useMatrix(rows) {
  if(!rows.length) throw Error('الملف لا يحتوي على صفوف.');
  const num=Math.max(...rows.map(row=>row.length));
  if(num<2||num>128) throw Error('نحتاج عمودًا للكود وآخر للاسم. استخدم CSV أو الصق العمودين من Excel.');
  matrix=rows;
  const choices=Array.from({length:num},(_,i)=>[String(i),'عمود '+(i+1)+' · '+String(rows[0][i]||'').slice(0,50)]);
  options('code-col',choices,'',false); options('name-col',choices,'',false);
  const hdr=rows[0];
  const c=hdr.findIndex(v=>/^(code|id|رقم الطالب|كود الطالب|كود|الكود|رقم|الرقم|تسلسل|التسلسل)$/i.test((v||'').trim()));
  const n=hdr.findIndex(v=>/^(name|full name|student name|اسم الطالب|الاسم|الاسم الكامل|اسم)$/i.test((v||'').trim()));
  by('code-col').value=String(c<0?(n===0?1:0):c);
  by('name-col').value=String(n<0?(c===1?0:1):n);
  by('has-header').checked=c>=0||n>=0;
  by('map-cols').hidden=false; mapColumns();
}
for(const id of ['code-col','name-col','has-header']) by(id).onchange=mapColumns;
async function parseSelectedSheet(version) {
  const sheet=sheets[Number(value('sheet'))], rows=await sheet.rows();
  if(version===fileVersion) useMatrix(rows);
}
function discardPreview() {
  by('map-cols').hidden=true;matrix=[];draft=[];renderRoster();
}
by('sheet').onchange=async()=>{
  const v=++fileVersion; discardPreview();
  try {await parseSelectedSheet(v);}
  catch(err) {if(v===fileVersion)notice('roster-notice',errorText(err));}
};
by('roster-file').onchange=async()=>{
  const file=by('roster-file').files[0], v=++fileVersion;
  by('sheet-wrap').hidden=true; discardPreview();
  if(!file)return;
  try {
    if(!rosterReady)throw Error('اختر المجموعة وانتظر تحميل كشف الفصل أولًا.');
    if(file.size>5*1024*1024)throw Error('حجم الملف أكثر من 5 م.ب.');
    const ext=file.name.split('.').pop().toLowerCase();
    notice('roster-notice','جارٍ تجهيز المعاينة…');
    if(ext==='xlsx') {
      const list=await excelSheets(file);
      if(v!==fileVersion)return;
      if(!list.length) throw Error('لم نجد ورقة مرئية في ملف Excel.');
      sheets=list;
      options('sheet',sheets.map((s,i)=>[String(i),s.name]),'',false);
      by('sheet-wrap').hidden=sheets.length<2; await parseSelectedSheet(v);
    } else if(ext==='pdf') {
      const rows=await pdfCandidates(file); if(v!==fileVersion)return;
      useMatrix(rows);
      notice('roster-notice','قراءة PDF أولية. طابق كل صف وعدد الأسماء مع ملف الجامعة؛ الصفوف غير المقروءة قد تحتاج إدخالًا يدويًا.');
    } else if(['csv','tsv'].includes(ext)) {
      const bytes=await file.arrayBuffer(); if(v!==fileVersion)return;
      let text;
      try {text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
      catch { throw Error('احفظ الملف من Excel بصيغة CSV UTF-8 أو استخدم XLSX مباشرة.'); }
      useMatrix(csvRows(text));
    } else throw Error('اختر ملف CSV أو Excel بصيغة XLSX أو PDF.');
  } catch(err){if(v===fileVersion) notice('roster-notice',errorText(err));}
};
by('read-paste').onclick=()=>{
  fileVersion++; by('sheet-wrap').hidden=true; by('roster-file').value=''; discardPreview();
  try {
    if(!rosterReady)throw Error('اختر المجموعة وانتظر تحميل كشف الفصل أولًا.');
    useMatrix(csvRows(value('roster-paste').replace(/،/g,',')));
  }catch(err){notice('roster-notice',errorText(err));}
};
by('confirmed').onchange=()=>{by('save-roster').disabled=!by('confirmed').checked || !rosterReady;};
by('save-roster').onclick=async()=>{
  if(writing||!rosterReady||!by('confirmed').checked||!ownerId)return;
  writing=true;lockScope(true);by('review').inert=true;by('map-cols').inert=true;
  try {
    const rows=validateRoster(draft);
    if(!confirm('اعتماد '+rows.length+' طالبًا بدل '+saved.length+' للمجموعة '+optionLabel('group')+'، '+datePair()+'؟'))return;
    const count=await result(db.rpc('rq85_import_roster',{p_group:value('group'),p_term:datePair(),p_rows:rows}));
    await loadScope();
    if(rosterReady) notice('roster-notice','اعتُمِدت قائمة الفصل. عدد الطلاب '+count+'.');
  }catch(err){notice('roster-notice',errorText(err));}
  finally{writing=false;lockScope(false);by('review').inert=false;by('map-cols').inert=false;}
};
by('add-row').onclick=()=>{
  if(!rosterReady||writing)return;
  draft.push({code:'',name:''});renderRoster();by('roster-rows').lastElementChild.querySelector('input').focus();
};
by('copy-term').onclick=async()=>{
  if(!rosterReady||writing)return;
  const version=scopeVersion,other=datePair().replace(/S[12]$/,value('semester')==='1'?'S2':'S1');
  try{
    const list=await pages(()=>db.rpc('rq85_roster',{p_group:value('group'),p_term:other}));
    if(version!==scopeVersion||writing)return;
    if(!list.length)throw Error('لا توجد أسماء في الفصل الآخر.');
    if(confirm('استبدال المعاينة بأسماء '+other+'؟')){draft=list.map(r=>({...r}));renderRoster();}
  }catch(e){notice('roster-notice',e.message);}
};
by('archive-list').onclick=async()=>{
  if(!ownerId||writing||!rosterReady||!saved.length||!confirm('أرشفة كشف '+optionLabel('group')+' للفصل '+datePair()+' مع الاحتفاظ بسجلات المحاضرات السابقة؟'))return;
  writing=true;lockScope(true);
  try{await result(db.rpc('rq88_archive_roster',{p_group:value('group'),p_term:datePair()}));await loadScope();}
  catch(e){notice('roster-notice',errorText(e));}finally{writing=false;lockScope(false);}
};
async function start() {
  if(!db){notice('staff-gate','يلزم إعداد اتصال رواق بالخادم لفتح إدارة الحضور.');return;}
  const user=await result(db.auth.getUser());
  if(!user?.user || await result(db.rpc('riwaq_is_owner'))!==true){notice('staff-gate','هذه الصفحة متاحة لمالك رواق فقط.');return;}
  ownerId=user.user.id;
  db.auth.onAuthStateChange((event,session)=>{
    if(event==='SIGNED_OUT'||(session?.user && session.user.id!==ownerId))location.reload();
  });
  const lists=[
    ['departments','academic_departments','id,name,university_id,active'],
    ['stages','academic_stages','id,name,department_id,active,sort_order'],
    ['groups','academic_groups','id,code,stage_id,shift,active,sort_order'],
    ['schools','riwaq_universities','id,name'],
    ['subjects','subjects','id,name,university_id,academic_department_id,academic_stage_id,group_code,study_shift'],
    ['accounts','profiles','id,display_name,email,username,is_anonymous,job_title']
  ];
  await Promise.all(lists.map(async([key,table,fields])=>{
    catalog[key]=(await pages(()=>db.from(table).select(fields).order('id'))).filter(r=>r.active!==false);
  }));
  catalog.assignments=await pages(()=>db.rpc('rq85_assignments').order('id'));
  catalog.departments.sort((a,b)=>a.name.localeCompare(b.name,'ar'));
  catalog.stages.sort((a,b)=>a.sort_order-b.sort_order); catalog.groups.sort((a,b)=>a.sort_order-b.sort_order);
  catalog.accounts.sort((a,b)=>accountLabel(a).localeCompare(accountLabel(b),'ar'));
  catalog.subjects.sort((a,b)=>a.name.localeCompare(b.name,'ar'));
  const people=catalog.accounts.map(a=>[a.id,accountLabel(a)]);
  options('teacher',people,'اختر الحساب'); options('bind-user',people,'اختر حساب الطالب');
  options('department',catalog.departments.map(d=>[d.id,[d.name,catalog.schools.find(u=>u.id===d.university_id)?.name].filter(Boolean).join(' · ')]));
  const today=new Date(), month=today.getMonth();
  by('year').value=today.getFullYear()-(month<8?1:0);
  by('semester').value=month<1||month>=8?'1':'2';
  by('owner-workspace').hidden=false; by('staff-gate').hidden=true; await loadScope();
}
start().catch(err=>notice('staff-gate',errorText(err)));
