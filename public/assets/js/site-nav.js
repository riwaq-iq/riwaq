(() => {
  const $ = id => document.getElementById(id);
  const applyGuestNavigation = async () => {
    const db = window.RiwaqDb?.get?.();
    if (!db) return;
    const { data } = await db.auth.getSession();
    const guest = !data?.session?.user;
    const privatePaths = new Set([
      'study-campus.html','my-study.html','student-tools.html','attendance.html',
      'course-work.html','account.html','settings.html'
    ]);
    document.querySelectorAll('#site-menu a, #tools-drawer a, .site-header a, .topbar a').forEach((link) => {
      const path = new URL(link.href, location.href).pathname.split('/').pop();
      if (!privatePaths.has(path)) return;
      link.hidden = guest;
    });
    ['nav-notes','day-nav-schedule','drawer-tasks-link','day-teacher-entry'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.hidden = guest;
    });
    document.querySelectorAll('#tools-drawer .student-menu-group').forEach((group) => {
      const links = [...group.querySelectorAll('a,button')].filter((item) => !item.hidden);
      if (group.querySelector('a[href="study-campus.html"],a[href="student-tools.html"],a[href="attendance.html"],a[href="course-work.html"]')) {
        group.hidden = guest && links.length === 0;
      }
    });
  };
  document.addEventListener('DOMContentLoaded', () => applyGuestNavigation().catch(() => {}), { once: true });
  if ($('tools-drawer')) {
    // تبقى الملاحة الرئيسية في شريط الصفحة الرئيسية، ولا نكررها داخل القائمة الجانبية.
    $('menu-notes')?.remove();
    $('menu-lectures')?.remove();
    $('tools-drawer').querySelector('a[href="#home-hero"]')?.remove();
  } else if (!window.RQ_CHROME) {
    const menu = document.createElement('dialog');
    menu.id = 'site-menu';
    menu.setAttribute('aria-labelledby','site-menu-title');
    menu.innerHTML = '<header><h2 id="site-menu-title">قائمة رواق</h2><button type="button" aria-label="إغلاق القائمة">×</button></header><nav aria-label="التنقل في رواق"></nav>';
    const nav = menu.querySelector('nav');
    const items = [
      ['مركز الدراسة','study-campus.html'],['ملفي الأكاديمي','my-study.html'],
      ['مهامي الشخصية','student-tools.html'],['حضوري وغيابي','attendance.html'],
      ['واجباتي وبرامج المواد','course-work.html'],['الحساب والإعدادات','settings.html'],['مركز المساعدة','help.html']
    ];
    for (const [label,url] of items) {
      const a=document.createElement('a');a.href=url;a.textContent=label;
      if (!url.includes('#') && a.pathname===location.pathname) a.setAttribute('aria-current','page');
      nav.append(a);
    }
    const button=document.createElement('button');
    button.type='button';button.className='site-menu-open';
    button.setAttribute('aria-label','فتح قائمة رواق');button.setAttribute('aria-haspopup','dialog');button.setAttribute('aria-controls','site-menu');
    button.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>';
    let host=document.querySelector('.reader-header,.topbar .top-actions');
    if (!host) {
      host=document.createElement('header');
      host.className='topbar rq-site-bar';
      host.setAttribute('role','banner');
      const brand=document.createElement('a');
      brand.className='brand';brand.href='index.html';brand.setAttribute('aria-label','رواق - الرئيسية');
      brand.innerHTML='<span class="brand-mark"><svg viewBox="0 0 24 24" aria-hidden="true"><use href="icons/lucide.svg#book-open"></use></svg></span><span><strong>رواق</strong><small>بوابتك الجامعية</small></span>';
      const actions=document.createElement('div');actions.className='top-actions';
      host.append(brand,actions);actions.append(button);document.body.prepend(host);
    } else {
      host.append(button);
    }
    const scrollHeader=host.matches('.reader-header,.topbar')?host:host.closest('.topbar');
    scrollHeader?.classList.add('rq-scroll-header');
    document.body.append(menu);
    applyGuestNavigation().catch(() => {});
    button.onclick=()=>menu.showModal();
    menu.querySelector('button').onclick=()=>menu.close();
    menu.addEventListener('click',e=>{
      if(e.target!==menu)return;
      const r=menu.getBoundingClientRect();
      if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)menu.close();
    });
  }

  // إخفاء/إظهار الهيدر عند التمرير صار في site-chrome.js (يعمل على كل الأجهزة).

  const field=$('owner-assignment');
  if (!field) return;
  const session=$('owner-session'),list=$('owner-roll'),notice=$('owner-roll-status');
  let revision=0, db;
  async function fetchRows(fn,args,ticket) {
    const rows=[];
    for(let start=0;ticket===revision;start+=250){
      const {data,error}=await db.rpc(fn,args).range(start,start+249);
      if(error)throw error;
      rows.push(...data);
      if(data.length<250)break;
    }
    return rows;
  }
  async function load(level) {
    const ticket=++revision;
    list.replaceChildren();
    if(level<=1)session.replaceChildren();
    if(level===0)field.replaceChildren();
    notice.textContent='جارٍ تحميل السجل…';
    try {
      if(level===0){
        const rows=await fetchRows('rq85_assignments',{},ticket);
        if(ticket!==revision)return;
        rows.forEach(r=>field.add(new Option([r.subject_name,r.teacher_name,r.group_code,r.term].join(' · '),r.id)));
      }
      if(!field.value){notice.textContent='أضف تكليفاً لتدريسي لتظهر محاضراته هنا.';return;}
      if(level<=1){
        const rows=await fetchRows('rq85_sessions',{p_assignment:field.value},ticket);
        if(ticket!==revision)return;
        const fmt=new Intl.DateTimeFormat('ar-IQ',{timeZone:'Asia/Baghdad',dateStyle:'short',timeStyle:'short'});
        rows.forEach(r=>session.add(new Option(fmt.format(new Date(r.opened_at))+(r.closed_at?' · مغلقة':' · مفتوحة'),r.id)));
      }
      if(!session.value){notice.textContent='لا توجد محاضرات لهذا التكليف.';return;}
      const rows=await fetchRows('rq85_roll',{p_session:session.value},ticket);
      if(ticket!==revision)return;
      const closed=session.selectedOptions[0].text.endsWith('مغلقة');
      for(const row of rows){
        const li=document.createElement('li');li.textContent=[row.code,row.name,row.present?'حاضر':closed?'غائب':'لم يسجّل بعد'].join(' · ');list.append(li);
      }
      notice.textContent='عدد الطلاب '+rows.length+' · الحاضرون '+rows.filter(r=>r.present).length;
    } catch {if(ticket===revision)notice.textContent='تعذّر تحميل السجل. أعد فتح القسم للمحاولة.';}
  }
  field.onchange=()=>load(1);session.onchange=()=>load(2);
  document.addEventListener('riwaq:admin-ready',({detail})=>{
    revision++;db=detail.owner?detail.db:null;
    field.replaceChildren();session.replaceChildren();list.replaceChildren();notice.textContent='';

  });
  document.addEventListener('riwaq:admin-panel',({detail})=>{if(detail.owner && detail.panel==='attendance-management' && db)load(0);});
})();

if (!new URLSearchParams(location.search).has('preview')) {
  const wireTeacher=async()=>{
    const cache=await import('./teacher-cache.mjs');
    const showLink=async()=>{
      if(!cache.identity())return;
      const state=await cache.account();
      if(!state.groups.length)return;
      for(const nav of document.querySelectorAll('#site-menu nav,#tools-drawer nav,#tools-drawer .drawer-links')){
        if(nav.querySelector('[data-register]'))continue;
        const link=document.createElement('a');link.href='teacher-register.html';
        link.dataset.register='';link.textContent='دفتر التدريسي دون إنترنت';nav.append(link);
      }
      const link=document.getElementById('offline-register');
      if(link)link.hidden=false;
    };
    const run=()=>cache.refresh().then(showLink).catch(()=>{});
    await showLink().catch(()=>{});
    const db=window.RiwaqDb?.get();
    if(db)db.auth.onAuthStateChange((event,session)=>{
      if(session && ['INITIAL_SESSION','SIGNED_IN'].includes(event))setTimeout(run,0);
      if(event==='SIGNED_OUT')document.querySelectorAll('[data-register],#offline-register').forEach(x=>x.hidden=true);
    });
    window.addEventListener('online',run);
  };
  window.addEventListener('load',()=>wireTeacher().catch(()=>{}),{once:true});
}

const adminSections=document.getElementById('admin-section-toggle');
if(adminSections){
  const active=()=>document.querySelector('.admin-sidebar [aria-current="page"]')?.textContent.trim();
  const setOpen=open=>{
    adminSections.setAttribute('aria-expanded',String(open));
    adminSections.textContent=open?'إغلاق قائمة الأقسام':'أقسام الإدارة'+(active()?' · '+active():'');
  };
  adminSections.onclick=()=>setOpen(adminSections.getAttribute('aria-expanded')!=='true');
  document.addEventListener('riwaq:admin-panel',()=>setOpen(false));
}
