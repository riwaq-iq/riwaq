(() => {
  'use strict';
  const section = document.getElementById('absence-notices');
  const db = window.RiwaqDb.get();
  if (!db || !section || window.RiwaqCampus.preview) return;
  let user, generation = 0;
  async function refresh() {
    if (!user || !navigator.onLine) return;
    const current = ++generation;
    const {data,error} = await db.rpc('rq85_my_absences');
    if (current !== generation || error) return;
    section.replaceChildren();
    for (const row of data || []) {
      const count = Number(row.count);
      if (!(count > 0)) continue;
      const item = document.createElement('article');
      item.className = 'report-notice-card';
      window.RiwaqNoticeCenter.mark(item,'absence',{id:[row.subject_id,row.term,row.last_absence,count].join(':')});
      const title = count === 1 ? 'تنبيه الغياب الأول' : count === 2 ? 'إنذار الغياب النهائي' : 'راجع التدريسي بخصوص الغياب';
      item.append(window.RiwaqCampus.element('strong',title+' · '+row.subject_name),
        window.RiwaqCampus.element('p',row.term+' · عدد الغيابات '+count),
        window.RiwaqCampus.anchor('عرض سجلّي','attendance.html','calendar'));
      section.append(item);
    }
    section.hidden = !section.childElementCount;
  }
  db.auth.onAuthStateChange((event,session) => {
    const next = session?.user?.id || null;
    if (next === user) return;
    user = next;
    generation++;
    section.hidden = true;
    section.replaceChildren();
    if (user) setTimeout(refresh,0);
  });
  document.getElementById('rv60-bell').addEventListener('click',refresh);
  window.addEventListener('online',refresh);
  document.addEventListener('visibilitychange',() => { if (!document.hidden) refresh(); });
})();
