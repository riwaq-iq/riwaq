(() => {
  'use strict';
  const db = window.RiwaqDb.get();
  async function init() {
    const panel = document.getElementById('panel-overview');
    if (!panel || !db) return;
    const me = (await db.auth.getUser()).data?.user;
    if (!me) return;
    const p = await db.rpc('riwaq_is_owner');
    if (p.error || p.data !== true) return;
    const [sr, nr] = await Promise.all([
      db
        .from('subjects')
        .select('id,name,academic_department_id,academic_stage_id,study_shift')
        .limit(2000),
      db.from('notes').select('id,subject_id,drive_url').limit(5000),
    ]);
    const card = document.createElement('section');
    card.className = 'v36-hub-card';
    card.style.marginTop = '20px';
    card.innerHTML = '<h2>جودة المحتوى الدراسي</h2>';
    if (sr.error || nr.error) {
      const msg = document.createElement('p');
      msg.textContent = 'تعذر حساب جودة المحتوى الآن؛ تحقق من الاتصال والصلاحيات.';
      card.append(msg);
    } else {
      const count = new Map();
      for (const n of nr.data || []) count.set(n.subject_id, (count.get(n.subject_id) || 0) + 1);
      const missing = (sr.data || []).filter((s) => !count.get(s.id));
      const details = document.createElement('details');
      const title = document.createElement('summary');
      title.textContent = 'مواد بلا ملازم: ' + missing.length + ' من ' + (sr.data || []).length;
      details.append(title);
      const list = document.createElement('ul');
      for (const s of missing.slice(0, 40)) {
        const li = document.createElement('li');
        li.textContent = s.name || 'مادة غير مسماة';
        list.append(li);
      }
      details.append(list);
      card.append(details);
      const broken = (nr.data || []).filter(
        (n) => !n.drive_url || !/^https:\/\//.test(n.drive_url),
      );
      const p = document.createElement('p');
      p.textContent =
        'روابط ناقصة أو غير HTTPS: ' +
        broken.length +
        ' — هذا فحص للصيغة فقط، وليس فحصًا لتوفر ملفات Drive.';
      card.append(p);
    }
    panel.append(card);
  }
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
