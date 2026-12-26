(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const db = window.RiwaqDb?.get();
  const params = new URLSearchParams(location.search);
  const token = params.get('session'), teacher = params.get('view') === 'teacher';
  const tz = 'Asia/Baghdad';
  const localDate = new Intl.DateTimeFormat('ar-IQ',{timeZone:tz,day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});
  const localTime = new Intl.DateTimeFormat('ar-IQ',{timeZone:tz,hour:'numeric',minute:'2-digit'});
  const nums = new Intl.NumberFormat('ar-IQ');
  let assignments = [], sessions = [], roll = [], selected = null, lecture = null;
  let assignmentVersion = 0, rollVersion = 0, busy = false, enrolled = null, authed = false;
  function msg(text = '', error = false) {
    $('status').textContent = text;
    $('status').toggleAttribute('data-error', error);
  }
  function failure(error) {
    const reason = String(error?.message || '');
    if (/network|failed to fetch|load failed|timeout/i.test(reason) || !navigator.onLine) return 'انقطع الاتصال. تحقّق منه ثم أعد المحاولة.';
    if (error?.code === '42501' || /unauthor|forbidden|permission/i.test(reason)) return 'لا تتوفر صلاحية لهذه العملية في حسابك.';
    if (/roster|أضف قائمة|الكشف|كشف/i.test(reason)) return 'تأكّد من استيراد قائمة طلاب الفصل والمجموعة قبل بدء المحاضرة.';
    if (/closed|online|مغلق|مغلقة/i.test(reason)) return 'أغلق التدريسي تسجيل الحضور لهذه المحاضرة.';
    if (/student|code|الكود|الرمز|رقم الطالب|رقم غير صالح/i.test(reason)) return 'تحقّق من كود الطالب ومن المجموعة المختارة.';
    if (error?.code === 'PGRST202') return 'خدمة الحضور لم تُجهَّز بعد. تواصل مع مسؤول رواق.';
    return 'تعذّر إكمال العملية. أعد المحاولة أو تواصل مع مسؤول رواق.';
  }
  async function rpc(fn, args = {}) {
    const {data,error} = await db.rpc(fn,args);
    if (error) throw error;
    return data;
  }
  async function rpcList(fn, args = {}) {
    const rows = [], size = 250;
    for (let start = 0; ; start += size) {
      const {data,error} = await db.rpc(fn,args).range(start,start + size - 1);
      if (error) throw error;
      rows.push(...(data || []));
      if (!data || data.length < size) return rows;
    }
  }
  function opt(value,label) { return new Option(label,value); }
  function scope(a) {
    return [a.subject_name,a.department,a.stage,a.shift === 'morning' ? 'صباحي' : a.shift === 'evening' ? 'مسائي' : a.shift,
      'المجموعة ' + a.group_code,a.term].filter(Boolean).join(' · ');
  }
  function method(value) {
    return value === 'manual' ? 'يدوي' : value === 'correction' ? 'تصحيح غياب' : value ? 'أونلاين' : '—';
  }
  function currentRows() {
    const filter = $('roll-filter').value;
    return roll.filter(r => filter === 'all' || (filter === 'present') === r.present);
  }
  function rowFields(r) {
    return [r.code,r.name,r.present ? 'حاضر' : (lecture?.closed_at ? 'غائب' : 'لم يسجّل بعد'),
      method(r.method), r.marked_at ? localTime.format(new Date(r.marked_at)) : '—'];
  }
  function paintRoll() {
    const rows = currentRows(), children = document.createDocumentFragment();
    for (const r of rows) {
      const tr = document.createElement('tr');
      for (const value of rowFields(r)) {
        const td = document.createElement('td'); td.textContent = value; tr.append(td);
      }
      children.append(tr);
    }
    $('roll').replaceChildren(children);
    $('empty-roll').hidden = rows.length > 0;
    const count = roll.reduce((n,r) => n + Number(r.present), 0);
    $('total').textContent = nums.format(roll.length);
    const changed=$('present').textContent!==nums.format(count);
    $('present').textContent = nums.format(count);
    if(changed && !matchMedia('(prefers-reduced-motion: reduce)').matches)
      $('present').animate([{transform:'scale(1.09)'},{transform:'scale(1)'}],{duration:200});
    $('missing').textContent = nums.format(roll.length-count);
    $('print-filter').textContent = $('roll-filter').selectedOptions[0].textContent;
  }
  function lockControls() {
    for (const id of ['open-session','toggle-online','show-qr','close-session','assignment','history','by-account']) $(id).disabled = busy;
    for (const form of [$('checkin-form'),$('manual-form')]) for (const control of form.elements) control.disabled = busy;
    $('toggle-online').disabled ||= !selected?.active;
    $('open-session').disabled ||= !selected?.active || sessions.some(s => !s.closed_at);
    $('history').disabled ||= !sessions.length;
  }
  async function act(action) {
    if (busy) return;
    busy = true; lockControls();
    try { await action(); }
    catch (e) { msg(failure(e),true); }
    finally { busy = false; lockControls(); }
  }
  async function loadRoll() {
    const session = lecture, version = ++rollVersion;
    if (!session) return;
    const rows = await rpcList('rq85_roll',{p_session:session.id});
    if (version !== rollVersion || lecture?.id !== session.id) return;
    roll = rows || [];
    if(teacher && selected) import('./teacher-cache.mjs').then(m=>m.snapshot(selected,session,rows)).catch(()=>{});
    paintRoll();
  }
  async function displaySession(id) {
    lecture = sessions.find(s => s.id === id) || null;
    $('session').hidden = true;
    roll = [];
    if (!lecture) return;
    const current = lecture;
    await loadRoll();
    if (current !== lecture) return;
    const closed = Boolean(lecture.closed_at);
    $('session-title').textContent = selected.subject_name + ' · المجموعة ' + selected.group_code;
    $('session-caption').textContent = [selected.teacher_name,selected.department,selected.stage,selected.term,
      localDate.format(new Date(lecture.opened_at)), closed ? 'محاضرة معتمدة' : 'محاضرة مفتوحة'].filter(Boolean).join(' · ');
    $('missing-label').textContent = closed ? 'غائبون' : 'لم يسجّلوا بعد';
    $('roll-filter').options[2].textContent = closed ? 'الغائبون فقط' : 'الذين لم يسجّلوا بعد';
    $('session-controls').hidden = closed;
    $('show-qr').hidden = closed || !lecture.online;
    $('toggle-online').textContent = lecture.online ? 'إيقاف الحضور الأونلاين' : 'تشغيل الحضور الأونلاين';
    $('toggle-online').setAttribute('aria-label', lecture.online ? 'إيقاف التسجيل الأونلاين وإبطال رمز QR الحالي' : 'تشغيل التسجيل الأونلاين وإنشاء رمز QR جديد وفريد');
    $('session').hidden = false;
    paintRoll();
  }
  async function loadSessions(preferId) {
    const current = selected, version = ++assignmentVersion;
    lecture = null; rollVersion++; $('session').hidden = true;
    sessions = []; $('history').replaceChildren(); lockControls();
    if (!current) return;
    const list = await rpcList('rq85_sessions',{p_assignment:current.id});
    if (version !== assignmentVersion) return;
    sessions = list || [];
    $('history').replaceChildren(...sessions.map(s => opt(s.id,
      localDate.format(new Date(s.opened_at)) + (s.closed_at ? ' · معتمدة' : ' · مفتوحة'))));
    if (!sessions.length) $('history').replaceChildren(opt('','لا توجد محاضرات مسجلة'));
    if (sessions.some(s => s.id === preferId)) $('history').value = preferId;
    await displaySession($('history').value);
    lockControls();
  }
  function showQR() {
    if (!lecture?.online || lecture.closed_at) return;
    const link = new URL('attendance.html',location.href);
    link.searchParams.set('session',lecture.token);
    window.RiwaqQRShare.open('تسجيل حضور ' + selected.subject_name + ' · المجموعة ' + selected.group_code,link.href);
  }
  async function nextLecture() {
    const now = new Date();
    const clock = new Intl.DateTimeFormat('en-GB',{timeZone:tz,weekday:'short',hourCycle:'h23',hour:'2-digit',minute:'2-digit'}).formatToParts(now);
    const parts = Object.fromEntries(clock.map(p=>[p.type,p.value]));
    const day = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(parts.weekday);
    const time = parts.hour + ':' + parts.minute;
    const owned = assignments.filter(a=>a.active && a.teacher_id === enrolled);
    if (!owned.length) return;
    const response = await db.from('weekly_schedule_slots')
      .select('subject_id,title,start_time,room,location,academic_group_id,group_code,academic_department_id,academic_stage_id,study_shift')
      .eq('day_of_week',day).eq('is_visible',true).eq('slot_type','lecture').gt('start_time',time + ':00')
      .in('subject_id',[...new Set(owned.map(a=>a.subject_id))]).order('start_time');
    if (response.error) return;
    for (const slot of response.data || []) {
      const a = owned.find(a => a.subject_id === slot.subject_id && (slot.academic_group_id ?
        a.group_id === slot.academic_group_id : a.group_code === slot.group_code && a.stage_id === slot.academic_stage_id &&
        a.department_id === slot.academic_department_id && a.shift === slot.study_shift));
      if (!a) continue;
      $('upcoming-detail').textContent = [a.subject_name, 'المجموعة ' + a.group_code,
        slot.start_time.slice(0,5),slot.room || slot.location].filter(Boolean).join(' · ');
      $('upcoming').hidden = false;
      return;
    }
  }
  async function teacherPage() {
    try { if (await rpc('riwaq_is_owner') === true) $('audit-open').hidden = false; } catch {}
    assignments = await rpcList('rq85_assignments') || [];
    if (!assignments.length) { msg('لا توجد مادة أو مجموعة مكلّف بها حسابك لتسجيل الحضور.'); return; }
    $('teacher').hidden = false;
    if(assignments.some(a=>a.active && a.teacher_id===enrolled)){
      $('offline-register').hidden=false;
      await import('./teacher-cache.mjs').then(m=>m.refresh()).catch(()=>{});
    }
    $('assignment').replaceChildren(...assignments.map(a=>opt(a.id,scope(a) + (a.active ? '' : ' · مؤرشف'))));
    selected = assignments.find(a=>a.active) || assignments[0];
    $('assignment').value = selected.id;
    $('instructor').textContent = 'التدريسي · ' + selected.teacher_name;
    await loadSessions();
    msg();
    await nextLecture();
  }
  async function studentPage() {
    const [rows, records] = await Promise.all([rpcList('rq85_my_absences'),rpcList('rq87_my_attendance')]);
    $('student-register').hidden = false;
    const host = $('student-lectures');
    host.replaceChildren();
    for (const record of records) {
      const row = document.createElement('article');
      const name = document.createElement('strong'), state=document.createElement('span');
      name.textContent = record.subject_name;
      state.textContent = localDate.format(new Date(record.opened_at)) + ' · ' + (record.present?'حاضر':'غائب');
      row.append(name,state);host.append(row);
    }
    if (!records.length) host.textContent = 'لا توجد محاضرات مغلقة مرتبطة بحسابك حتى الآن.';

    $('absence').hidden = false;
    const list = $('absence-list'); list.replaceChildren();
    if (!rows.length) list.textContent = 'لا توجد غيابات مسجّلة لحسابك. لتظهر سجلاتك، يجب ربط حسابك بكشف المجموعة عند المسؤول.';
    for (const r of rows) {
      const article = document.createElement('article'), title = document.createElement('strong'), detail = document.createElement('p');
      title.textContent = [r.subject_name,r.term].filter(Boolean).join(' · ');
      const count = Number(r.count);
      const level = count >= 3 ? 'بلغت حد الغياب الثالث. راجع التدريسي بخصوص إجراء القسم.' :
        count === 2 ? 'إنذار نهائي' : count === 1 ? 'تنبيه الغياب الأول' : 'لا توجد غيابات';
      detail.textContent = 'عدد الغيابات ' + nums.format(r.count) + ' · ' + level +
        (r.last_absence ? ' · آخر غياب ' + localDate.format(new Date(r.last_absence)) : '');
      article.append(title,detail); list.append(article);
    }
    msg();
  }
  async function checkinPage() {
    if (!/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(token)) {msg('رابط المحاضرة غير صالح.',true);return;}
    const info = await rpc('rq85_qr',{p_token:token});
    if (!info?.online) { msg('التسجيل الأونلاين مغلق لهذه المحاضرة. راجع التدريسي.'); return; }
    $('checkin-context').textContent = [info.subject_name, 'المجموعة ' + info.group_code, info.teacher_name ? 'التدريسي ' + info.teacher_name : '', info.opened_at ? localDate.format(new Date(info.opened_at)) : ''].filter(Boolean).join(' · ') + ' — ينتهي الرمز فور إنهاء المحاضرة أو إيقاف التسجيل.';
    $('checkin').hidden = false;
    if (info.student_name) { $('by-account').hidden = false; $('by-account').textContent = 'تسجيل الحضور باسم ' + info.student_name; }
    msg();
  }
  async function checkin(code) {
    const accepted = await rpc('rq85_checkin',{p_token:token,p_code:code});
    if (!accepted) {
      msg('تعذّر اعتماد هذا الطلب الآن. تحقّق من ربط الحساب أو استخدم كود الطالب بعد قليل.',true);
      return;
    }
    msg(code ? 'تم استلام طلب تسجيل الحضور. تأكّد من رقمك لدى التدريسي عند الحاجة.' : 'تم تسجيل حضورك لهذه المحاضرة.');
    $('checkin-form').hidden = true; $('by-account').hidden = true;
    $('after-checkin').hidden = authed;
  }
  $('assignment').onchange = () => act(async()=>{
    selected = assignments.find(a=>a.id === $('assignment').value);
    $('instructor').textContent = 'التدريسي · ' + selected.teacher_name;
    await loadSessions();msg();
  });
  $('history').onchange = () => act(()=>displaySession($('history').value));
  $('roll-filter').onchange = paintRoll;
  $('open-session').onclick = () => act(async()=>{
    const id = await rpc('rq85_open',{p_assignment:selected.id});
    await loadSessions(id);msg('المحاضرة مفتوحة للتسجيل اليدوي.');
  });
  $('toggle-online').onclick = () => act(async()=>{
    const id = lecture.id, on = !lecture.online;
    await rpc('rq85_online',{p_session:id,p_on:on}); await loadSessions(id);
    if (on) showQR();
    msg(on ? 'فُتح التسجيل الأونلاين. التسجيل اليدوي متاح أيضاً.' : 'أُغلق رابط التسجيل الأونلاين.');
  });
  $('show-qr').onclick = showQR;
  $('manual-form').onsubmit = e => { e.preventDefault(); act(async()=>{
    const code = $('manual-code').value.trim(); if (!code) return;
    await rpc('rq85_manual',{p_session:lecture.id,p_code:code}); await loadRoll();
    $('manual-code').value = '';msg('سُجّل حضور الطالب.');
    requestAnimationFrame(()=>$('manual-code').focus());
  }); };
  $('close-session').onclick = () => $('close-dialog').showModal();
  $('cancel-close').onclick = () => $('close-dialog').close();
  $('confirm-close').onclick = () => {
    $('close-dialog').close();
    act(async()=>{const id=lecture.id;await rpc('rq85_close',{p_session:id});await loadSessions(id);msg('اعتمد سجل المحاضرة.');});
  };
  $('by-account').onclick = () => act(()=>checkin(null));
  $('checkin-form').onsubmit = e => {e.preventDefault(); const code=$('checkin-code').value.trim(); if(code)act(()=>checkin(code));};
  $('save-sheet').onclick = () => {
    if (!lecture) return;
    const presentCount=roll.filter(r=>r.present).length;
    const rows = [['كشف الحضور والغياب · رواق'],['الجامعة','جامعة الشيخ الطوسي'],['الكلية','الكلية التقنية الهندسية'],['المادة والمجموعة',scope(selected)],['التدريسي',selected.teacher_name],['الفصل',selected.term],['المحاضرة',localDate.format(new Date(lecture.opened_at))],['إجمالي الطلبة',roll.length],['الحاضرون',presentCount],['الغائبون',roll.length-presentCount],['نسبة الحضور',roll.length?Math.round(presentCount*100/roll.length)+'%':'—'],['عرض', $('roll-filter').selectedOptions[0].textContent],['الكود','اسم الطالب','الحالة','التسجيل','الوقت'],
      ...currentRows().map(rowFields)];
    const url=URL.createObjectURL(window.RiwaqAttendanceSheet.build(rows)), a=document.createElement('a');
    a.href=url; a.download='حضور-' + selected.group_code + '-' + lecture.id.slice(0,8) + '.xlsx';
    document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
  };
  $('save-pdf').onclick = () => window.print();
  $('retry').onclick = () => location.reload();
  async function loadAudit() {
    const status = $('audit-status'), body = $('audit-rows');
    body.replaceChildren(); status.textContent = 'جارٍ تحميل سجل التعديلات…';
    try {
      const rows = await rpc('rq89_attendance_audit', {p_limit:200});
      for (const item of rows || []) {
        const tr = document.createElement('tr');
        const values = [localDate.format(new Date(item.occurred_at)), item.actor || 'عملية عامة/غير مرتبطة بحساب',
          item.student_name + ' · ' + item.student_code, item.operation === 'DELETE' ? 'حذف' : 'تعديل',
          item.old_present ? 'حاضر' : 'غائب', item.new_present === null ? '—' : item.new_present ? 'حاضر' : 'غائب',
          (item.old_method || '—') + ' ← ' + (item.new_method || '—')];
        for (const value of values) { const td=document.createElement('td'); td.textContent=value; tr.append(td); }
        body.append(tr);
      }
      status.textContent = rows?.length ? 'السجل خاص بمالك رواق فقط · آخر ' + rows.length + ' عملية.' : 'لا توجد تعديلات مسجلة.';
    } catch (error) { status.textContent = failure(error); }
  }
  $('audit-close').onclick = () => $('audit-dialog').close();
  $('audit-refresh').onclick = loadAudit;
  $('audit-open').onclick = async () => { $('audit-dialog').showModal(); await loadAudit(); };

  async function init() {
    $('page-title').textContent = token !== null ? 'تسجيل حضور المحاضرة' : teacher ? 'حضور محاضراتي' : 'سجل حضوري';
    if (!db) {msg('الاتصال بخدمة رواق غير مهيّأ على هذا الموقع.',true); return;}
    const signIn = new URL('study-setup.html',location.href);
    signIn.searchParams.set('signin','1');
    signIn.searchParams.set('return',location.href);
    $('signin').href = $('after-checkin').href = signIn.href;
    const {data,error} = await db.auth.getSession(); if(error) throw error;
    enrolled = data?.session?.user?.id; authed = Boolean(enrolled);
    if (token !== null) return checkinPage();
    if (!authed) {msg('سجّل الدخول لعرض السجل المرتبط بحسابك.');$('signin').hidden=false;return;}
    if (teacher) return teacherPage();
    return studentPage();
  }
  db?.auth.onAuthStateChange((event,session)=>{
    if (event === 'SIGNED_OUT' || (event === 'SIGNED_IN' && enrolled && session?.user?.id !== enrolled)) location.reload();
  });
  // Online and manual marks share a roster. Fetch only while the instructor is viewing it.
  let polling = false, syncFailure = false;
  async function refreshVisible() {
    if (polling || busy || document.hidden || !lecture || lecture.closed_at) return;
    polling = true;
    const active = lecture, currentAssignment = selected;
    try {
      const {data:fresh,error} = await db.rpc('rq85_sessions',{p_assignment:currentAssignment.id})
        .eq('id',active.id).maybeSingle();
      if (error) throw error;
      if (busy || lecture !== active || selected !== currentAssignment) return;
      if (!fresh || fresh.closed_at !== active.closed_at || fresh.online !== active.online) {
        await loadSessions(active.id);
      } else {
        await loadRoll();
      }
      if (syncFailure) { msg(); syncFailure = false; }
    } catch(e) {
      syncFailure = true;
      msg(failure(e),true);
    } finally {polling=false;}
  }
  document.addEventListener('visibilitychange',refreshVisible);
  if (teacher) setInterval(refreshVisible,10000);
  init().then(()=>document.dispatchEvent(new CustomEvent('riwaq:attendance-ready',{detail:{teacher,checkin:token!==null,authed:Boolean(enrolled)}}))).catch(e=>{msg(failure(e),true);$('retry').hidden=false;});
})();
