(() => {
  'use strict';
  const C = window.RiwaqCampus, O = window.RiwaqOffline;
  const by = (id) => document.getElementById(id);
  const host = by('campus-workspace'), status = by('campus-status'), nav = by('campus-navigation');
  if (!C || !host) return;

  const prefs = C.track();
  const h = C.element, button = C.control, link = C.anchor;
  const tabs = {
    schedule:['الدوام','calendar'],
    review:['المراجعة','graduation-cap'],community:['مساهماتي','message-square'],
    services:['دليل الجامعة','circle-help'],offline:['بدون إنترنت','download'],
  };
  const params = new URLSearchParams(location.search);
  let tab = Object.hasOwn(tabs,location.hash.slice(1)) ? location.hash.slice(1) : 'schedule';
  let renderVersion = 0, pending = false;
  let selectedSubject = params.get('subject') || '';
  let signedIn = null;
  let followedReportLink = false;
  const studentKey = (name) => 'riwaq-campus-personal-v68-' + name + '-' + C.activeProfileKey();
  const get = (name, fallback) => C.read(studentKey(name),fallback);
  const put = (name,value) => {
    if (!C.write(studentKey(name),value)) throw Error('مساحة التخزين غير متاحة.');
  };
  const content = (kind) => C.contents().filter((row) => row.kind===kind);
  const schedule = () => C.snapshot();
  const subject = (id) => schedule().subjects.find((s)=>String(s.id)===String(id));
  const flatNotes = () => schedule().subjects.flatMap((s)=>(s.notes||[]).map((n)=>({...n,subject_id:s.id,subject:s.name})));
  const note = (id) => flatNotes().find((n)=>String(n.id)===String(id));
  const selected = (kind) => content(kind).filter((row)=>!selectedSubject || String(row.subject_id)===selectedSubject);
  const labelDay = (row) => C.days[row.day_of_week] || '';
  const dateOnly = (value) => C.dateText(value + 'T12:00:00+03:00',false);
  const lines = (text) => String(text||'').split('\n').map((s)=>s.trim()).filter(Boolean);
  const clampDate = (date) => new Date(date+'T12:00:00Z');
  const addDays = (date,days) => new Date(+clampDate(date)+days*86400000).toISOString().slice(0,10);
  const currentSlots = () => schedule().slots.filter((row)=>row.group_code===prefs?.group_code&&row.slot_type==='lecture');
  const events = () => schedule().events.filter((row)=>!row.group_code || row.group_code===prefs?.group_code);
  const showStatus = (text) => {status.textContent=text||'';};
  function problem(error) { showStatus(error?.message||'تعذّر إكمال العملية.'); }
  function personal(action) { try {action();} catch(e) {problem(e);} }
  function option(name,value) { return new Option(name,String(value)); }
  function formField(form,label,name,type='text',options=[]) {
    const wrap=h('label',label);
    const input=h(type==='select'?'select':type==='textarea'?'textarea':'input');
    if(type==='select') input.append(...options.map(([name,value])=>option(name,value)));
    else if(type!=='textarea') input.type=type;
    if(type==='textarea') {input.rows=3;input.maxLength=3500;}
    input.name=name; wrap.append(input); form.append(wrap);
    if(type==='checkbox') wrap.classList.add('campus-check');
    return input;
  }
  function submit(form,label,action) {
    const save=h('button',label,'campus-button primary');save.type='submit';form.append(save);
    form.onsubmit=async(e)=>{
      e.preventDefault();save.disabled=true;
      try{await action(form.elements);}catch(error){problem(error);}
      finally{save.disabled=false;}
    };
  }
  function section(title, glyph, parent = host) {
    const box=h('section',null,'campus-section');
    const heading=h('h2'); heading.append(C.icon(glyph),title);
    box.append(heading); parent.append(box); return box;
  }
  function grid(parent) {const box=h('div',null,'campus-grid');parent.append(box);return box;}
  function record(parent,title,description,glyph) {
    const card=h('article',null,'campus-record');
    const heading=h('h3'); if(glyph) heading.append(C.icon(glyph));heading.append(title||'');
    card.append(heading);
    if(description) card.append(h('p',description));
    parent.append(card);return card;
  }
  function actions(parent,...items) {
    const bar=h('div',null,'campus-actions');bar.append(...items.filter(Boolean));parent.append(bar);return bar;
  }
  function pdfLink(n, label='فتح الملزمة',page) {
    return n?.id ? link(label,'reader.html?note='+encodeURIComponent(n.id)+(page?'&page='+encodeURIComponent(page):''),'book-open') : null;
  }
  function external(label,url,glyph='arrow-up-right') {const safe=C.https(url);return safe?link(label,safe,glyph):null;}
  function lessonDetails(slot) {
    const row=content('lecture').find((i)=>String(i.slot_id)===String(slot.id));
    const lab=content('lab').find((i)=>String(i.slot_id)===String(slot.id));
    return {row,lab};
  }
  function personalSelect(parent) {
    const box=h('div',null,'campus-field-row');
    const select=formField(box,'المادة','subject','select',[
      ['كل المواد',''],...schedule().subjects.map((s)=>[s.name,s.id]),
    ]);
    select.value=selectedSubject;
    select.onchange=()=>{selectedSubject=select.value;render();};
    parent.append(box);
  }
  function calendar(title,start,end,description,place,allDay=false) {
    if(!start || Number.isNaN(+new Date(start))) return;
    const esc=(v)=>String(v||'').replace(/[\\;,]/g,'\\$&').replace(/\r?\n/g,'\\n').replace(/\r/g,'');
    const format=(d)=>new Date(d).toISOString().replace(/[-:]|\.\d{3}/g,'');
    const day=String(start).slice(0,10).replace(/-/g,'');
    const rows=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Riwaq//Academic Calendar//AR',
      'BEGIN:VEVENT','UID:'+crypto.randomUUID()+'@riwaq','DTSTAMP:'+format(new Date()),
      allDay?'DTSTART;VALUE=DATE:'+day:'DTSTART:'+format(start)];
    if(end) rows.push('DTEND:'+format(end));
    rows.push('SUMMARY:'+esc(title),'DESCRIPTION:'+esc(description),'LOCATION:'+esc(place),'END:VEVENT','END:VCALENDAR','');
    O?.download(new Blob([rows.join('\r\n')],{type:'text/calendar;charset=utf-8'}),'riwaq-event.ics');
  }
  function eventCard(parent,event,additional) {
    const details=[C.dateText(event.event_at),event.location,event.description,additional?.body].filter(Boolean).join('\n');
    const exam=event.event_type==='exam';
    const item=record(parent,event.title,details,exam?'graduation-cap':'calendar');
    const state=get('assignment-status',{});
    const watch=event.event_type==='assignment';
    if(additional?.data?.format) item.append(h('p','صيغة الملف '+additional.data.format));
    actions(item,button('إضافة إلى تقويم الهاتف',()=>calendar(event.title,event.event_at,null,details,event.location),'calendar'),
      external('رابط التسليم',additional?.url),watch && button(state[event.id]?'تم التسليم · تراجع':'علّم كمسَلّم',()=>personal(()=>{
        state[event.id]=!state[event.id];put('assignment-status',state);render();
      }), 'check'));
    if(exam&&additional) examPlan(item,event,additional);
    return item;
  }
  function examPlan(parent,event,extra) {
    const chapters=Array.isArray(extra.data?.chapters)?extra.data.chapters:[];
    if(extra.data?.excluded) parent.append(h('p','المحذوفات · '+extra.data.excluded));
    if(extra.updated_at) parent.append(h('small','آخر تعديل '+C.dateText(extra.updated_at)));
    if(!chapters.length) return;
    const details=h('details'); details.append(h('summary','المطلوب وخطة المراجعة'));
    const form=h('form',null,'campus-form');
    const boxes=chapters.map((chapter)=>{
      const input=formField(form,chapter,'chapter','checkbox');input.value=chapter;input.checked=true;return input;
    });
    submit(form,'أضف الفصول إلى مهامي',async ()=>{
      await window.RiwaqTaskAccount.ready;
      const today=C.baghdad().day, examDay=C.baghdad(new Date(event.event_at)).day;
      const available=Math.max(1,Math.round((+clampDate(examDay)-+clampDate(today))/86400000));
      const chosen=boxes.filter((box)=>box.checked);
      if(!chosen.length) throw Error('اختر فصلًا واحدًا على الأقل.');
      const current=C.read(window.RiwaqTaskAccount.key(),[]);
      const tasks=Array.isArray(current)?current:[];
      for(const [index,box] of chosen.entries()) {
        const planKey=event.id+'|'+box.value;
        if(tasks.some((task)=>task.planKey===planKey)) continue;
        tasks.unshift({id:crypto.randomUUID(),planKey,kind:'chapter',text:'مراجعة '+box.value+' · '+event.title,
          subjectId:event.subject_id||null,subjectName:subject(event.subject_id)?.name||null,
          due:addDays(today,Math.floor(index*available/chosen.length)),done:false});
      }
      if(!C.write(window.RiwaqTaskAccount.key(),tasks)) throw Error('تعذّر حفظ المهام.');
      showStatus('أُضيفت الفصول المختارة إلى مهامي الشخصية.');
    });
    details.append(form);parent.append(details);
  }
  function schedulePage() {
    const now=C.baghdad(), data=schedule();
    const lesson=params.get('slot') && currentSlots().find((s)=>String(s.id)===params.get('slot'));
    if(lesson) {
      const top=section('تفاصيل المحاضرة','book-open');
      const {row,lab}=lessonDetails(lesson);
      const card=record(top,lesson.subjects?.name||lesson.title,
        [labelDay(lesson),lesson.start_time?.slice(0,5),lesson.room,row?.body].filter(Boolean).join(' · '),'calendar');
      actions(card,pdfLink(note(row?.note_id)),lab&&pdfLink(note(lab.note_id),'صفحات تجهيز المختبر',lab.data?.page));
      if(lab) card.append(h('p',lab.body),h('p',lab.data?.supplies||''));
    }
    const upcoming=events().filter((e)=>['exam','assignment'].includes(e.event_type)&&new Date(e.event_at)>=new Date())
      .sort((a,b)=>String(a.event_at).localeCompare(String(b.event_at)));
    const today=section('اليوم في رواق','sun');
    today.append(h('p',C.dateText(now.day+'T12:00:00+03:00',false)+' · ملخص محاضراتك ومواعيدك لهذا اليوم'));
    const todaySlots=currentSlots().filter((slot)=>Number(slot.day_of_week)===now.weekday)
      .sort((a,b)=>String(a.start_time||'').localeCompare(String(b.start_time||'')));
    const todayEvents=upcoming.filter((event)=>C.baghdad(new Date(event.event_at)).day===now.day);
    const todayGrid=grid(today);
    for(const slot of todaySlots){
      const {row:meta,lab}=lessonDetails(slot);
      const card=record(todayGrid,slot.subjects?.name||slot.title,
        [slot.start_time?.slice(0,5),slot.end_time?.slice(0,5),slot.room].filter(Boolean).join(' · '),'book-open');
      actions(card,pdfLink(note(meta?.note_id)),link('تفاصيل المحاضرة','study-campus.html?slot='+encodeURIComponent(slot.id)+'#schedule','arrow-left'));
      if(lab) card.append(h('small','تجهيز المختبر: '+(lab.body||lab.data?.supplies||'راجع تفاصيل المختبر')));
    }
    for(const event of todayEvents){
      const extra=content(event.event_type).find((row)=>row.event_id===event.id);
      eventCard(todayGrid,event,extra);
    }
    if(!todaySlots.length&&!todayEvents.length) today.append(h('p','ما عندك محاضرات أو امتحانات أو واجبات مسجلة لهذا اليوم.'));
    const week=section('ضغط الأسبوع','activity');
    const strip=h('div',null,'campus-week');
    for(let i=0;i<7;i++) {
      const day=addDays(now.day,i), count=upcoming.filter((e)=>C.baghdad(new Date(e.event_at)).day===day).length;
      const cell=h('div');cell.append(h('strong',C.days[clampDate(day).getUTCDay()]),h('span',count+' موعد'));strip.append(cell);
    }
    week.append(strip);
    const exam=section('الامتحانات والواجبات','graduation-cap'), eg=grid(exam);
    for(const event of upcoming) {
      const extra=content(event.event_type).find((row)=>row.event_id===event.id);
      eventCard(eg,event,extra);
    }
    if(!upcoming.length) exam.append(h('p','ماكو امتحانات أو واجبات قادمة محفوظة.'));
    const missing=section('شنو فاتني؟','calendar');
    missing.append(h('p','يعرض آخر جدول محفوظ لمجموعتك عن الأيام اللي تحددها.'));
    const form=h('form',null,'campus-form campus-inline-form');
    const from=formField(form,'من يوم','from','date'),to=formField(form,'إلى يوم','to','date');
    from.required=to.required=true; from.max=to.max=now.day;from.value=to.value=now.day;
    const result=grid(missing);
    submit(form,'عرض المحاضرات',(f)=>{
      const a=f.from.value,b=f.to.value;
      if(a>b || b>now.day || (+clampDate(b)-+clampDate(a))/86400000>30) throw Error('اختر فترة تصل إلى ٣١ يومًا حتى اليوم.');
      result.replaceChildren();
      for(let day=a;day<=b;day=addDays(day,1)) {
        for(const row of currentSlots().filter((s)=>Number(s.day_of_week)===clampDate(day).getUTCDay())) {
          const {row:meta}=lessonDetails(row);
          const card=record(result,row.subjects?.name||row.title,[dateOnly(day),row.start_time?.slice(0,5),row.room].filter(Boolean).join(' · '),'book-open');
          actions(card,pdfLink(note(meta?.note_id)),link('تفاصيل المحاضرة','study-campus.html?slot='+encodeURIComponent(row.id)+'#schedule','arrow-left'));
        }
      }
      if(!result.childElementCount) result.append(h('p','ماكو محاضرات محفوظة لهالفترة.'));
    });
    result.before(form);
    for(const kind of ['makeup','lab','lecture']) {
      const all=content(kind).filter((item)=>kind==='makeup'||currentSlots().some((s)=>s.id===item.slot_id));
      if(!all.length) continue;
      const group=section(C.types[kind][0],C.types[kind][2]), items=grid(group);
      for(const row of all) {
        const slot=currentSlots().find((s)=>s.id===row.slot_id);
        const text=[row.starts_at&&C.dateText(row.starts_at),slot&&labelDay(slot),
          row.data?.location,row.data?.supplies,row.body].filter(Boolean).join('\n');
        const card=record(items,row.title,text,C.types[kind][2]);
        actions(card,pdfLink(note(row.note_id),'فتح الصفحات',row.data?.page),row.starts_at&&
          button('أضف للتقويم',()=>calendar(row.title,row.starts_at,null,row.body,row.data?.location),'calendar'));
      }
    }
    if(data.savedAt) host.append(h('small','آخر حفظ للجدول '+C.dateText(data.savedAt)));
  }
  function quiz(parent,mistakesOnly=false) {
    const mistakes=get('quiz-mistakes',{}), set=selected('quiz').filter((row)=>!mistakesOnly||mistakes[row.id]);
    const questions=set.slice(0,mistakesOnly?25:6);
    if(!questions.length) {parent.append(h('p',mistakesOnly?'ماكو أسئلة تحتاج تعيدها.':'ماكو اختبار منشور لهالمادة.'));return;}
    for(const item of questions) {
      const choices=item.data?.choices;
      if(!Array.isArray(choices)||choices.length<2) continue;
      const card=record(parent,item.title,item.body,'circle-help');
      const form=h('form',null,'campus-form');
      const feedback=h('p',null,'campus-quiz-feedback');
      feedback.setAttribute('role','status');
      for(const [index,choice] of choices.entries()) {
        const input=formField(form,choice,'answer','radio');
        input.value=String(index);input.required=true;input.parentElement.classList.add('campus-check');
      }
      submit(form,'تحقق من الجواب',(f)=>{
        const correct=Number(f.answer.value)===Number(item.data.answer);
        if(correct) delete mistakes[item.id]; else mistakes[item.id]=true;
        put('quiz-mistakes',mistakes);
        feedback.textContent=(correct?'صحيح. ':'الجواب الصحيح '+choices[item.data.answer]+'. ')+(item.data.explanation||'');
      });
      card.append(form,feedback);
    }
  }
  function personalReview(parent) {
    const details=h('details');details.append(h('summary','إضافة بطاقة مراجعة'));
    const form=h('form',null,'campus-form');
    const q=formField(form,'السؤال','question'),a=formField(form,'الجواب','answer','textarea');
    q.required=a.required=true;q.maxLength=180;
    submit(form,'حفظ البطاقة',(f)=>{
      const cards=get('flashcards',[]);
      cards.push({id:crypto.randomUUID(),question:f.question.value.trim(),answer:f.answer.value.trim(),
        subject:selectedSubject,due:Date.now(),interval:1});
      put('flashcards',cards);render();showStatus('حُفظت البطاقة.');
    });
    details.append(form);parent.append(details);
    const saved=get('flashcards',[]).filter((r)=>!selectedSubject||r.subject===selectedSubject);
    if(saved.length) {
      const board=section('بطاقات المراجعة','files',parent);
      const due=saved.filter((r)=>r.due<=Date.now());
      if(!due.length) board.append(h('p','راجعت كل البطاقات المستحقة.'));
      for(const row of due) {
        const card=record(board,row.question,'','book-open');
        const answer=h('details');answer.append(h('summary','اعرض الجواب'),h('p',row.answer));
        const update=(easy)=>personal(()=>{
          const all=get('flashcards',[]), target=all.find((r)=>r.id===row.id);
          if(!target) return;
          target.interval=easy?Math.min(30,Math.max(1,target.interval*2)):1;
          target.due=Date.now()+(easy?target.interval*86400000:10*60000);
          put('flashcards',all);render();
        });
        actions(answer,button('تذكّرتها',()=>update(true),'check'),button('أعدها بعد قليل',()=>update(false),'calendar'));
        card.append(answer);
      }
    }
    const print=section('ورقة مراجعة للطباعة','file-text',parent);
    const sheet=h('form',null,'campus-form');
    const field=formField(sheet,'ملاحظاتي وقوانيني','summary','textarea');
    field.value=get('review-sheet-'+selectedSubject,'');
    const save=()=>personal(()=>{put('review-sheet-'+selectedSubject,field.value);showStatus('حُفظت ورقة المراجعة.');});
    const printed=h('pre',field.value,'campus-print-sheet');
    print.append(sheet,printed);
    actions(sheet,button('حفظ الورقة',save,'check'),button('طباعة',()=>{
      printed.textContent=field.value;
      document.body.classList.add('campus-printing');
      window.print();
      document.body.classList.remove('campus-printing');
    },'file-text'));
  }
  function reviewPage() {
    personalSelect(host);
    for(const [kind,glyph] of [['paper','files'],['term','book-open']]) {
      const group=section(C.types[kind][0],glyph), rows=selected(kind), list=grid(group);
      for(const row of rows) {
        const card=record(list,row.title,[row.data?.year,row.data?.round,row.data?.english,row.body,
          row.data?.page&&'صفحة '+row.data.page].filter(Boolean).join(' · '),glyph);
        actions(card,external('فتح الملف',row.url),external('الحل',row.data?.solution,'check'));
      }
      if(!rows.length) group.append(h('p','ماكو محتوى منشور لهالمادة.'));
    }
    const quizzes=section('اختبار خمس دقائق','check');
    const list=grid(quizzes);quiz(list);
    if(Object.keys(get('quiz-mistakes',{})).length) quiz(grid(section('راجع أخطاءك','activity')),true);
    personalReview(section('أدوات المراجعة الشخصية','graduation-cap'));
  }
  function communityPage() {
    const forum=section('المجتمع الأكاديمي','message-square');
    forum.append(h('p','مساحة للأسئلة والفوائد العلمية بين الطلبة، مع مراجعة المشاركات قبل نشرها.'));
    actions(forum,link('فتح المجتمع الأكاديمي','community.html','message-square'));
    const own=section('أرسل طلبًا أو مشاركة','message-square');
    const form=h('form',null,'campus-form');
    const kind=formField(form,'نوع المشاركة','kind','select',[
      ['اختر نوع المشاركة',''], ...Object.entries(C.requests).map(([id,[name]])=>[name,id]),
    ]);
    kind.required=true;
    const requestedKind=params.get('request');
    if(Object.hasOwn(C.requests,requestedKind)) kind.value=requestedKind;
    else if(requestedKind) own.append(h('p','هذا النوع من الطلبات غير متاح حاليًا. اختر نوعًا من القائمة.'));
    const course=formField(form,'المادة','subject','select', [['اختر المادة',''],...schedule().subjects.map((row)=>[row.name,row.id])]);
    const title=formField(form,'عنوان الطلب','title');title.required=true;title.minLength=2;title.maxLength=160;
    const body=formField(form,'التفاصيل','body','textarea');body.required=true;body.minLength=2;
    const url=formField(form,'رابط مرفق','url','url');
    const starts=formField(form,'موعد الجلسة بتوقيت بغداد','starts','datetime-local');
    const showName=formField(form,'أظهر اسمي عند نشر الملخص','name_visible','checkbox');
    const change=()=>{
      course.required=['missing','summary','term'].includes(kind.value);
      starts.required=kind.value==='session';starts.parentElement.hidden=!starts.required;
      showName.parentElement.hidden=kind.value!=='summary';
    };
    change();kind.onchange=change;
    submit(form,'إرسال للمراجعة',async(f)=>{
      if(f.url.value && !C.https(f.url.value)) throw Error('استخدم رابط HTTPS للمرفق.');
      const db=C.db();
      if(!db || !navigator.onLine) throw Error('اتصل بالإنترنت لإرسال الطلب.');
      const session=await db.auth.getSession();
      if(!session.data?.session?.user) throw Error('سجّل الدخول بحساب طالب لإرسال الطلب.');
      await C.query(db.rpc('riwaq_submit_request_v68',{p_kind:f.kind.value,p_title:f.title.value,
        p_body:f.body.value,p_subject:course.value||null,p_note:null,p_page:null,p_url:f.url.value||null,
        p_show_name:f.kind.value==='summary'&&f.name_visible.checked,
        p_starts:f.starts.required&&f.starts.value?new Date(f.starts.value+'+03:00').toISOString():null}));
      title.value=body.value=url.value='';
      showStatus('وصل الطلب لمسؤول القسم للمراجعة.');renderRequests(recent);
    });
    own.append(form);
    const recent = section('بلاغاتي وطلباتي', 'flag');
    recent.id = 'study-request-history';
    renderRequests(recent);
    if (params.get('reports') === '1' && !followedReportLink) {
      followedReportLink = true;
      requestAnimationFrame(() => recent.scrollIntoView({ block: 'start' }));
    }
    for(const key of ['summary','session']) {
      const rows=content(key); if(!rows.length) continue;
      const board=section(C.types[key][0],C.types[key][2]), cards=grid(board);
      for(const row of rows) {
        const card=record(cards,row.title,[row.data?.author,row.data?.page&&'صفحة '+row.data.page,
          row.starts_at&&C.dateText(row.starts_at),row.body,row.data?.answer].filter(Boolean).join('\n'),C.types[key][2]);
        actions(card,pdfLink(note(row.note_id),'الصفحة',row.data?.page),external('فتح المرفق',row.url));
        if(key==='session'&&new Date(row.starts_at)>new Date()) sessionButton(card,row);
      }
    }
  }
  async function renderRequests(parent) {
    const db=C.db();
    parent.querySelector('.campus-request-results')?.remove();
    const host=h('div',null,'campus-request-results'); parent.append(host);
    if(!db||!navigator.onLine) {host.append(h('p','اتصل بالإنترنت لمتابعة الطلبات.'));return;}
    try {
      const session=await db.auth.getSession();
      const user=session.data?.session?.user;
      if(!user){host.append(h('p','سجّل الدخول لعرض طلباتك.'));return;}
      const rows = await C.query(db.from('riwaq_study_requests')
        .select('id,title,kind,status,reply,created_at,note_id,subject_id,page_number')
        .eq('author_id', user.id).in('kind', Object.keys(C.requests)).order('created_at', { ascending: false }).limit(40));
      for (const row of rows || []) {
        const card = record(host, row.title, row.reply, 'flag');
        const details = h('div', null, 'campus-request-meta');
        const state = h('strong', C.requestStatus(row), 'campus-request-state');
        state.dataset.status = row.status;
        details.append(state, h('small', C.dateText(row.created_at, false)));
        card.append(details);
        const target = C.requestLink(row);
        if (target) actions(card, link(target.label, target.href, 'book-open'));
      }
      if(!rows?.length) host.append(h('p','ماكو طلبات مرسلة.'));
    }catch(e){host.append(h('p','تعذّر تحميل الطلبات.'));}
  }
  async function sessionButton(card,row) {
    const db=C.db();
    if(!db||!navigator.onLine) return;
    try {
      const result=await db.auth.getSession(), user=result.data?.session?.user;
      const count=await C.query(db.rpc('riwaq_session_count_v68',{p_id:row.id}));
      card.append(h('small',count+' مشارك'));
      if(!user) return;
      const current=await C.query(db.from('riwaq_study_rsvps').select('session_id').eq('session_id',row.id).eq('user_id',user.id).maybeSingle());
      actions(card,button(current?'إلغاء انضمامي':'انضم للجلسة',async(e)=>{
        const target=e.currentTarget;
        target.disabled=true;
        try{
          const table=db.from('riwaq_study_rsvps');
          await C.query(current?table.delete().eq('session_id',row.id).eq('user_id',user.id):
            table.insert({session_id:row.id}));
          render();
        }catch(error){problem(error);target.disabled=false;}
      },'users'));
    }catch{}
  }
  function servicesPage() {
    for(const kind of ['room','service','deadline']) {
      const group=section(C.types[kind][0],C.types[kind][2]), cards=grid(group);
      const target=kind==='room' && params.get('room');
      const all=content(kind).filter((row)=>!target||String(row.room_id)===target);
      for(const row of all) {
        const card=record(cards,row.title,[row.data?.building,row.data?.floor&&'الطابق '+row.data.floor,row.data?.entry,
          row.data?.location,row.data?.papers,row.body,row.starts_at&&C.dateText(row.starts_at)].filter(Boolean).join('\n'),C.types[kind][2]);
        actions(card,external('التفاصيل',row.url),external('صورة القاعة',row.data?.image),
          row.starts_at&&button('أضف للتقويم',()=>calendar(row.title,row.starts_at,null,row.body,row.data?.location),'calendar'));
      }
      if(!all.length) group.append(h('p','ماكو محتوى منشور لهذا المسار بعد.'));
    }
    const box=section('تفضيلات التنبيهات','bell');
    const form=h('form',null,'campus-form');
    const value=get('notices',{schedule:true,subjects:[],quietStart:'',quietEnd:''});
    const weekly=formField(form,'تنبيهات جدول مجموعتي','weekly','checkbox');weekly.checked=value.schedule;
    const subjects=schedule().subjects.map((s)=>{
      const box=formField(form,s.name,'follow','checkbox');box.value=s.id;box.checked=value.subjects.includes(s.id);return box;
    });
    const start=formField(form,'بداية الهدوء','start','time'),end=formField(form,'نهاية الهدوء','end','time');
    start.value=value.quietStart;end.value=value.quietEnd;
    submit(form,'حفظ التفضيلات',async()=>{
      if(Boolean(start.value)!==Boolean(end.value)) throw Error('حدد بداية ونهاية وقت الهدوء.');
      const next={schedule:weekly.checked,subjects:subjects.filter((box)=>box.checked).map((box)=>box.value),
        quietStart:start.value,quietEnd:end.value};
      put('notices',next);
      if(signedIn && navigator.onLine && C.db()) {
        await C.query(C.db().from('riwaq_study_alert_preferences').upsert({
          user_id:signedIn,schedule:next.schedule,subjects:next.subjects,
          quiet_start:next.quietStart||null,quiet_end:next.quietEnd||null,
        },{onConflict:'user_id'}));
        showStatus('حُفظت تفضيلات رِواق والهاتف.');
      }else showStatus('حُفظت التفضيلات في هذا المتصفح. سجّل الدخول أثناء الاتصال لحفظها مع هاتفك.');
    });
    box.append(form);
  }
  async function offlinePage(version) {
    const top=section('جهّز رِواق للدوام','download');
    const data=schedule();
    top.append(h('p',data.savedAt?'آخر جدول محفوظ · '+C.dateText(data.savedAt):'جهّز نسخة من الجدول والامتحانات قبل الدوام.'));
    if(!O) return;
    const preparing=h('progress',null,'riwaq-file-progress');
    preparing.hidden=true;
    preparing.setAttribute('aria-label','جاري تجهيز رِواق للعمل دون إنترنت');
    const prepare=button('جهّز رِواق للدوام',async(e)=>{
      const target=e.currentTarget;target.disabled=true;showStatus('جارٍ تجهيز الصفحات والجدول…');
      preparing.hidden=false;
      try{
        const [,snapshot]=await Promise.all([O.prepare(),refreshSnapshot(true)]);
        if(!snapshot.savedAt || !snapshot.materialsAt) throw Error('صفحات رِواق محفوظة. أعد المحاولة لتنزيل الجدول والفهرس.');
        showStatus('رِواق جاهز. احفظ ملفات PDF اللي تحتاجها من القائمة.');
        await C.refresh().catch(()=>{});
        render();
      }catch(e2){problem(e2);}
      finally{target.disabled=false;preparing.hidden=true;}
    },'download','campus-button primary campus-offline-prepare');
    actions(top,prepare);
    top.append(preparing);
    let saved=[];
    try{saved=await O.list();}catch(e){problem(e);}
    if(version!==renderVersion) return;
    const pack=section('الملازم على هذا الجهاز','files'), rows=grid(pack);
    const picked=[];
    const size=(bytes)=>new Intl.NumberFormat('ar-IQ',{maximumFractionDigits:1}).format(bytes/1048576)+' م.ب';
    for(const item of saved) {
      const card=record(rows,item.title,size(item.size),'files');
      const label=h('label','أضف للحزمة الأسبوعية','campus-check');
      const check=h('input');check.type='checkbox';check.checked=true;check.value=String(item.id);picked.push(check);label.append(check);card.append(label);
      actions(card,link('قراءة دون إنترنت','reader.html?note='+encodeURIComponent(item.id)+'&saved=1','book-open'),button('حذف من الجهاز',async(e)=>{
        const target=e.currentTarget;target.disabled=true;
        try{await O.remove(item.id);render();}catch(error){problem(error);target.disabled=false;}
      },'x'));
    }
    if(!saved.length) rows.append(h('p','بعد ما انحفظ أي ملف PDF.'));
    actions(pack,button('نزّل الحزمة الأسبوعية',async(e)=>{
      const target=e.currentTarget;
      target.disabled=true;
      try{await O.portable(picked.filter((c)=>c.checked).map((c)=>c.value));showStatus('الحزمة جاهزة للمشاركة.');}
      catch(error){problem(error);}finally{target.disabled=false;}
    },'download','campus-button campus-offline-prepare'));
    const eligible=flatNotes().filter((n)=>O.settings(n)?.data?.allow_save&&!saved.some((s)=>s.id===n.id));
    const list=section('ملازم متاحة للحفظ','book-open'), gridBox=grid(list);
    const focus=params.get('save');
    for(const item of eligible.sort((a,b)=>Number(String(b.id)===focus)-Number(String(a.id)===focus))) {
      const config=O.settings(item);
      const card=record(gridBox,item.title,[item.subject,config.data?.size_mb&&config.data.size_mb+' م.ب'].filter(Boolean).join(' · '),'files');
      const input=h('input'); input.type='file';input.accept='application/pdf,.pdf';input.hidden=true;
      const progress=h('progress',null,'riwaq-file-progress');
      progress.hidden=true;
      progress.setAttribute('aria-label','تقدّم حفظ الملزمة');
      card.append(input,progress);
      const save=async(file)=>{
        const controls=[...card.querySelectorAll('button')];
        controls.forEach((x)=>{x.disabled=true;});showStatus('جارٍ حفظ '+item.title+'…');
        progress.hidden=false;
        progress.removeAttribute('value');
        try {
          await O.save(item,file,({loaded,total})=>{
            if (total) { progress.max=total; progress.value=loaded; }
            else progress.removeAttribute('value');
          });
          showStatus('انحفظت الملزمة على الجهاز.');
          render();
        } catch(error) {
          problem(error);
          controls.forEach((x)=>{x.disabled=false;});
        } finally { progress.hidden=true; }
      };
      input.onchange=()=>{if(input.files[0]) save(input.files[0]);input.value='';};
      actions(card,button('حفظ على الجهاز',()=>save(),'download','campus-button campus-offline-prepare'),
        button('استيراد PDF من الجهاز',()=>input.click(),'files'),!item.riwaq_upload_path&&external('تنزيل من المصدر',item.drive_url,'download'));
    }
    if(!eligible.length) gridBox.append(h('p','ماكو ملازم إضافية مفعّلة للحفظ.'));
  }
  const renderers={schedule:schedulePage,review:reviewPage,community:communityPage,services:servicesPage,offline:offlinePage};
  function render() {
    const version=++renderVersion;
    host.replaceChildren();
    for(const a of nav.querySelectorAll('a')) {
      if(a.hash==='#'+tab) a.setAttribute('aria-current','page');
      else a.removeAttribute('aria-current');
    }
    Promise.resolve().then(() => renderers[tab](version)).catch(problem);
  }

  async function refreshSnapshot(requireBoth=false) {
    const p=C.track(), db=C.db(), scope=C.trackKey();
    if(!db||!p||!navigator.onLine) {
      if(requireBoth) throw Error('اتصل بالإنترنت لتحديث نسخة الجدول والملازم.');
      return schedule();
    }
    const selection=(name,columns='*')=>db.from(name).select(columns).eq('is_visible',true)
      .eq('academic_department_id',p.department_id).eq('academic_stage_id',p.stage_id).eq('study_shift',p.shift);
    const [slots,events,subjects]=await Promise.all([
      C.pages(()=>selection('weekly_schedule_slots','*,subjects(name)').order('id')),
      C.pages(()=>selection('schedule_events','*,subjects(name)').order('id')),
      C.pages(()=>selection('subjects').order('id')),
    ]);
    const allowed=(subjects||[]).filter((row)=>window.RiwaqAcademic.sameScope(row,p));
    const notes=[];
    for(let i=0;i<allowed.length;i+=50){
      const ids=allowed.slice(i,i+50).map((s)=>s.id);
      notes.push(...await C.pages(()=>db.from('notes').select('*').eq('is_visible',true).in('subject_id',ids).order('id')));
    }
    const savedAt=new Date().toISOString(), old=schedule();
    const cachedSchedule={slots,events,attachmentsMap:old.attachments,savedAt};
    const cachedLibrary={subjects:allowed.map((s)=>({...s,notes:notes.filter((n)=>n.subject_id===s.id&&window.RiwaqAcademic.noteMatches(n,s,p))})),savedAt};
    if(C.trackKey()!==scope) return schedule();
    const a=C.write('riwaq-public-data-v56-'+scope,cachedSchedule);
    const b=C.write('riwaq-courses-notes-cache-v33-'+scope,{...cachedLibrary,courses:C.read('riwaq-courses-notes-cache-v33-'+scope,{})?.courses});
    if(requireBoth&&(!a||!b)) throw Error('تعذّر حفظ البيانات. تحقّق من مساحة المتصفح.');
    return schedule();
  }
  async function refreshPage(){
    if(pending || !navigator.onLine || !C.db()) return;
    pending=true;
    try{
      const result=await C.db().auth.getSession();
      signedIn=result.data?.session?.user?.id||null;
      C.write('riwaq-v68-local-profile',signedIn?{id:signedIn}:null);
      await Promise.allSettled([C.refresh(),refreshSnapshot(),(async()=>{
        if(!signedIn || get('notices',null)) return;
        const row=await C.query(C.db().from('riwaq_study_alert_preferences').select('*').eq('user_id',signedIn).maybeSingle());
        if(row) put('notices',{schedule:row.schedule,subjects:row.subjects||[],
          quietStart:row.quiet_start?.slice(0,5)||'',quietEnd:row.quiet_end?.slice(0,5)||''});
      })()]);
      if(!host.querySelector('form:focus-within')) render();
    }catch{}finally{pending=false;}
  }
  if(prefs) by('campus-track').textContent=[prefs.department_name,prefs.stage_name,prefs.group_code&&'المجموعة '+prefs.group_code].filter(Boolean).join(' · ');
  for(const [key,[name,glyph]] of Object.entries(tabs)) nav.append(link(name,'#'+key,glyph,'campus-tab'));
  window.addEventListener('hashchange',()=>{
    if(Object.hasOwn(tabs,location.hash.slice(1))) {tab=location.hash.slice(1);showStatus('');render();}
  });
  window.addEventListener('online',refreshPage);
  window.addEventListener('offline',()=>showStatus('بدون إنترنت · تُعرض البيانات المحفوظة على الجهاز.'));
  if(!navigator.onLine) showStatus('بدون إنترنت · تُعرض البيانات المحفوظة على الجهاز.');
  render();refreshPage();
})();
