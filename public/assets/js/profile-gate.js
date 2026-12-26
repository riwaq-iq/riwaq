/* v124: يضمن وجود ملف لكل حساب، ويُلزم الطالب بكتابة اسمه واختيار مساره الدراسي.
   لا ينطبق على: المالك، الإداريين، التدريسيين، الحسابات التي أنشأها المالك. */
(() => {
  'use strict';
  const url = new URL(location.href);
  if (url.searchParams.get('preview') === '1') return;
  if ((location.pathname.split('/').pop() || '') === 'study-setup.html') return;
  if (url.searchParams.has('code') || url.searchParams.has('error') ||
      /(?:access_token|refresh_token|type=recovery)=/.test(location.hash)) return;

  const PLACEHOLDER = new Set(['زائر رِواق', 'مستخدم رِواق', 'حساب دون اسم']);
  const validName = (v) => { const s = String(v || '').trim(); return s.length >= 2 && !PLACEHOLDER.has(s); };
  const hint = (k) => { try { return localStorage.getItem(k) === '1'; } catch { return false; } };

  async function run() {
    const db = window.RiwaqDb?.get?.();
    if (!db) return;
    const { data } = await db.auth.getSession();
    const user = data?.session?.user;
    // الزائر (بدون جلسة أو جلسة مجهولة) يتحقق منه study-banner.js عبر مساره المحلي
    if (!user || user.is_anonymous) return;

    const key = 'riwaq-profile-ensured:' + user.id;
    try {
      if (!sessionStorage.getItem(key)) {
        const r = await db.rpc('riwaq_ensure_my_profile_v124');
        if (!r.error) sessionStorage.setItem(key, '1');
      }
    } catch { /* نكمل */ }

    if (Object.prototype.hasOwnProperty.call(user.user_metadata || {}, 'job_title')) return; // أنشأه المالك
    if (hint('riwaq-owner-hint') || hint('riwaq-teacher-hint')) return;

    const r = await db.from('profiles')
      .select('role,job_title,display_name,academic_department_id,academic_stage_id,academic_group_id,study_shift')
      .eq('id', user.id).maybeSingle();
    if (r.error || !r.data) return;
    const p = r.data;
    if ((p.role && p.role !== 'student') || String(p.job_title || '').trim()) return;
    const complete = validName(p.display_name) && p.academic_department_id && p.academic_stage_id &&
      p.academic_group_id && ['morning', 'evening'].includes(p.study_shift);
    if (complete) return;

    try { // قاطع حلقات: ثلاث تحويلات خلال 15 ثانية = نتوقف
      const now = Date.now();
      const log = JSON.parse(sessionStorage.getItem('riwaq-gate-redirects') || '[]').filter((t) => now - t < 15000);
      if (log.length >= 3) return;
      log.push(now);
      sessionStorage.setItem('riwaq-gate-redirects', JSON.stringify(log));
    } catch { /* تجاهل */ }
    const setup = new URL('study-setup.html', location.href);
    setup.searchParams.set('return', location.href);
    location.replace(setup.href);
  }
  window.addEventListener('load', () => { run().catch(() => {}); }, { once: true });
})();
