(async () => {
  'use strict';
  await window.RiwaqTaskAccount.ready;
  const $ = (id) => document.getElementById(id),
    p = window.RiwaqAcademic?.read();
  if (!p) {
    $('hub-scope').textContent = 'حدد معلومات دراستك أولًا.';
    $('hub-next').textContent = $('hub-exam').textContent = 'لا يوجد مسار دراسي مختار.';
    $('hub-attendance-summary').textContent = 'حدد مسارك الدراسي لعرض التحليلات.';
    return;
  }
  const text = (x) => String(x || '').slice(0, 280);
  $('hub-scope').textContent = [
    p.department_name,
    p.stage_name,
    p.shift === 'morning' ? 'صباحي' : 'مسائي',
    'المجموعة ' + p.group_code,
  ]
    .filter(Boolean)
    .join(' · ');
  let tasks = [];
  try {
    tasks = JSON.parse(localStorage.getItem(window.RiwaqTaskAccount.key()) || '[]');
  } catch {}
  $('hub-tasks').textContent =
    tasks
      .filter((t) => !t.done)
      .slice(0, 4)
      .map((t) => '• ' + text(t.text))
      .join('\n') || 'لا توجد مهام مفتوحة.';
  $('hub-tasks').style.whiteSpace = 'pre-line';
  const key = 'riwaq-private-notes-' + (p.department_id || '') + '-' + (p.stage_id || '');
  $('hub-notes').value = localStorage.getItem(key) || '';
  $('hub-notes').addEventListener('input', () => {
    try {
      localStorage.setItem(key, $('hub-notes').value);
      $('hub-save').textContent = 'تم الحفظ على هذا الجهاز.';
    } catch {
      $('hub-save').textContent = 'تعذر الحفظ: مساحة المتصفح ممتلئة.';
    }
  });
  const db = window.RiwaqDb.get();
  if (!db) {
    $('hub-next').textContent = $('hub-exam').textContent = 'لا يتوفر اتصال بالبيانات المباشرة.';
    $('hub-attendance-summary').textContent = 'يتطلب عرض التحليلات اتصالاً بقاعدة البيانات.';
    return;
  }
  async function init() {
    const [w, e, attendance] = await Promise.all([
      db
        .from('weekly_schedule_slots')
        .select(
          'group_code,day_of_week,slot_type,title,start_time,end_time,academic_department_id,academic_stage_id,study_shift',
        )
        .eq('is_visible', true),
      db
        .from('schedule_events')
        .select(
          'group_code,title,event_type,event_at,academic_department_id,academic_stage_id,study_shift',
        )
        .eq('is_visible', true)
        .eq('event_type', 'exam')
        .gte('event_at', new Date().toISOString())
        .order('event_at')
        .limit(100),
      db.rpc('rq87_my_attendance'),
    ]);
    if (w.error) {
      $('hub-next').textContent = 'تعذر تحميل المحاضرات.';
    } else {
      const now = new Date();
      let items = [];
      for (const x of w.data || []) {
        if (
          !window.RiwaqAcademic.sameScope(x) ||
          x.group_code !== p.group_code ||
          x.slot_type !== 'lecture' ||
          !x.start_time
        )
          continue;
        let delta = (Number(x.day_of_week) - now.getDay() + 7) % 7;
        const start = x.start_time.slice(0, 5);
        let when = new Date(
          now.getFullYear(),
          now.getMonth(),
          now.getDate() + delta,
          Number(start.slice(0, 2)),
          Number(start.slice(3, 5)),
        );
        if (when <= now) when.setDate(when.getDate() + 7);
        items.push({ when, what: x });
      }
      items.sort((a, b) => a.when - b.when);
      const next = items[0];
      if (next) {
        const when = next.when;
        const date = when.toLocaleDateString('ar-IQ', {
          weekday: 'long',
          year: 'numeric',
          month: '2-digit',
          day: 'numeric',
        });
        const hh = when.toLocaleTimeString('ar-IQ', { hour: 'numeric', minute: '2-digit' });
        $('hub-next').textContent = `${text(next.what.title) || 'محاضرة'} — ${date}، الساعة ${hh}`;
      } else $('hub-next').textContent = 'لا توجد محاضرات قادمة منشورة في الجدول.';
    }
    if (e.error) {
      $('hub-exam').textContent = 'تعذر تحميل الامتحانات.';
    } else {
      const a = (e.data || []).find(
        (x) =>
          window.RiwaqAcademic.sameScope(x) && (!x.group_code || x.group_code === p.group_code),
      );
      $('hub-exam').textContent = a
        ? text(a.title) + ' · ' + new Date(a.event_at).toLocaleString('ar-IQ', { day:'2-digit', month:'2-digit', year:'numeric', hour:'2-digit', minute:'2-digit', timeZone:'Asia/Baghdad' })
        : 'لا يوجد امتحان قادم منشور.';
      const countdown = $('hub-exam-countdown'), plan = $('hub-exam-plan');
      plan.replaceChildren();
      if (a) {
        const remaining = new Date(a.event_at).getTime() - Date.now();
        const daysLeft = Math.max(0, Math.ceil(remaining / 86400000));
        countdown.textContent = remaining <= 0 ? 'موعد الامتحان الآن أو بدأ.' : 'متبقي ' + daysLeft + ' يوم على الامتحان.';
        const planKey = 'riwaq-exam-plan-' + a.title + '-' + a.event_at;
        let checked = [];
        try { checked = JSON.parse(localStorage.getItem(planKey) || '[]'); } catch {}
        for (const [i,label] of ['مراجعة المحاضرات المطلوبة','حل الأسئلة والتمارين','تجهيز المستلزمات قبل الامتحان'].entries()) {
          const wrapper=document.createElement('label'), input=document.createElement('input'), span=document.createElement('span');
          input.type='checkbox'; input.checked=checked.includes(i); span.textContent=label;
          input.addEventListener('change',()=>{
            checked=input.checked?[...new Set([...checked,i])]:checked.filter(x=>x!==i);
            try { localStorage.setItem(planKey,JSON.stringify(checked)); } catch {}
          });
          wrapper.append(input,span); plan.append(wrapper);
        }
      } else countdown.textContent = '';
    }
    const summary = $('hub-attendance-summary'), subjectHost=$('hub-attendance-subjects');
    subjectHost.replaceChildren();
    if (attendance.error) {
      summary.textContent = 'تعذر تحميل تحليلات الحضور. تحقق من إعداد سجل الطالب.';
    } else {
      const rows=(attendance.data||[]), present=rows.filter(x=>x.present).length, absent=rows.length-present;
      const percent=rows.length?Math.round(present*100/rows.length):0;
      summary.replaceChildren();
      for(const [value,label] of [[rows.length,'المحاضرات'],[present,'حضور'],[absent,'غياب'],[percent+'٪','نسبة الحضور']]){
        const box=document.createElement('div'),strong=document.createElement('strong'),small=document.createElement('small');
        box.className='hub-stat';strong.textContent=String(value);small.textContent=label;box.append(strong,small);summary.append(box);
      }
      const bySubject=new Map();
      for(const row of rows){const key=row.subject_name||'مادة';const item=bySubject.get(key)||{present:0,total:0};item.total++;item.present+=Number(row.present);bySubject.set(key,item);}
      for(const [name,item] of bySubject){
        const line=document.createElement('div'),title=document.createElement('strong'),track=document.createElement('div'),fill=document.createElement('span'),rate=document.createElement('small');
        const ratio=Math.round(item.present*100/item.total);line.className='hub-attendance-subject';title.textContent=name;track.className='hub-attendance-track';fill.style.width=ratio+'%';track.append(fill);rate.textContent=ratio+'٪';line.append(title,track,rate);subjectHost.append(line);
      }
      if(!rows.length){const note=document.createElement('p');note.textContent='لا توجد محاضرات معتمدة مرتبطة بحسابك حتى الآن.';subjectHost.append(note);}
      summary.setAttribute('aria-label','إجمالي المحاضرات '+rows.length+'، الحضور '+present+'، الغياب '+absent+'، نسبة الحضور '+percent+' بالمئة');
    }
  }
  init().catch(() => {
    $('hub-next').textContent = $('hub-exam').textContent = 'تعذر الاتصال بالبيانات الحالية.';
  });
})();
