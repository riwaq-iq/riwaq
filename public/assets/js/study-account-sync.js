(() => {
  'use strict';
  if (new URLSearchParams(location.search).get('preview') === '1') return;
  const db = window.RiwaqDb.get();
  if (!db) return;
  async function sync() {
    try {
      let u = await db.auth.getUser();
      if (!u.data?.user) return;
      const user = u.data.user;
      const r = await db
        .from('profiles')
        .select(
          'display_name,university_id,academic_department_id,academic_stage_id,academic_group_id,study_shift',
        )
        .eq('id', user.id)
        .maybeSingle();
      if (r.error || !r.data?.academic_group_id) return;
      const p = r.data;
      const x = await Promise.all([
        db
          .from('academic_departments')
          .select('id,name,university_id')
          .eq('id', p.academic_department_id)
          .maybeSingle(),
        db
          .from('academic_stages')
          .select('id,name,department_id')
          .eq('id', p.academic_stage_id)
          .maybeSingle(),
        db
          .from('academic_groups')
          .select('id,code,stage_id,shift')
          .eq('id', p.academic_group_id)
          .maybeSingle(),
      ]);
      if (x.some((y) => y.error || !y.data)) return;
      const [d, s, g] = x.map((z) => z.data);
      if (s.department_id !== d.id || g.stage_id !== s.id || g.shift !== p.study_shift) return;
      const saved = {
        university_id: p.university_id || d.university_id || null,
        university_name: 'جامعة الشيخ الطوسي',
        name: p.display_name || 'طالب رِواق',
        department_id: d.id,
        department_name: d.name,
        stage_id: s.id,
        stage_name: s.name,
        shift: g.shift,
        group_id: g.id,
        group_code: g.code,
        saved_at: new Date().toISOString(),
      };
      const old = localStorage.getItem('riwaq-study-preferences');
      const previous = old ? JSON.parse(old) : null;
      if (['courses-section', 'student-schedule-section'].includes(previous?.landing))
        saved.landing = previous.landing;
      localStorage.setItem('riwaq-study-preferences', JSON.stringify(saved));
      localStorage.setItem('riwaq-student-group', g.code);
      if (
        !previous ||
        previous.group_id !== saved.group_id ||
        previous.university_id !== saved.university_id
      )
        location.reload();
    } catch (e) {
      window.RiwaqDebug?.warn('Study account sync skipped', e);
    }
  }
  sync();
  db.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_IN') setTimeout(sync, 0);
  });
})();
