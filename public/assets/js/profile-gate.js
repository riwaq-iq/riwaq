/* v124: يضمن وجود ملف لكل حساب، ويُلزم الطالب بكتابة اسمه واختيار مساره الدراسي.
   لا ينطبق على: المالك، الإداريين، التدريسيين، الحسابات التي أنشأها المالك. */
(() => {
  'use strict';
  const url = new URL(location.href);
  try { if (url.searchParams.get('preview') === '1' && window.top !== window && sessionStorage.getItem('riwaq-admin-preview')) return; } catch { /* تجاهل */ }
  if ((location.pathname.split('/').pop() || '') === 'study-setup.html') return;
  if (url.searchParams.has('code') || url.searchParams.has('error') ||
      /(?:access_token|refresh_token|type=recovery)=/.test(location.hash)) return;

  const PLACEHOLDER = new Set(['زائر رِواق', 'مستخدم رِواق', 'حساب دون اسم']);
  const validName = (v) => { const s = String(v || '').trim(); return s.length >= 2 && !PLACEHOLDER.has(s); };
  const hint = (k) => { try { return localStorage.getItem(k) === '1'; } catch { return false; } };

  const reveal = () => { document.documentElement.style.visibility = ''; };
  async function run() {
    const db = window.RiwaqDb?.get?.();
    if (!db) return;
    const { data } = await db.auth.getSession();
    const user = data?.session?.user;
    // الزائر (بدون جلسة أو جلسة مجهولة) يتحقق منه study-banner.js عبر مساره المحلي
    if (!user || user.is_anonymous) { reveal(); return; }

    const key = 'riwaq-profile-ensured:' + user.id;
    try {
      if (!sessionStorage.getItem(key)) {
        const r = await db.rpc('riwaq_ensure_my_profile_v124');
        if (!r.error) sessionStorage.setItem(key, '1');
      }
    } catch { /* نكمل */ }

    // عدّاد دخول الحساب (مرة كل 30 دقيقة كحد أقصى)
    try {
      const last = Number(localStorage.getItem('riwaq-touch-at') || 0);
      if (Date.now() - last > 30 * 60 * 1000) {
        const t = await db.rpc('riwaq_touch_my_profile_v125');
        if (!t.error) localStorage.setItem('riwaq-touch-at', String(Date.now()));
      }
    } catch { /* تجاهل */ }
    const pass = () => { try { sessionStorage.setItem('riwaq-profile-ok', user.id); } catch { /* تجاهل */ } reveal(); };
    if (Object.prototype.hasOwnProperty.call(user.user_metadata || {}, 'job_title')) return pass(); // أنشأه المالك
    if (hint('riwaq-owner-hint') || hint('riwaq-teacher-hint')) return pass();

    const r = await db.from('profiles')
      .select('role,job_title,display_name,academic_department_id,academic_stage_id,academic_group_id,study_shift')
      .eq('id', user.id).maybeSingle();
    if (r.error || !r.data) { reveal(); return; }
    const p = r.data;
    if ((p.role && p.role !== 'student') || String(p.job_title || '').trim()) return pass();
    const complete = validName(p.display_name) && p.academic_department_id && p.academic_stage_id &&
      p.academic_group_id && ['morning', 'evening'].includes(p.study_shift);
    if (complete) return pass();

    try { // قاطع حلقات: ثلاث تحويلات خلال 15 ثانية = نتوقف
      const now = Date.now();
      const log = JSON.parse(sessionStorage.getItem('riwaq-gate-redirects') || '[]').filter((t) => now - t < 15000);
      if (log.length >= 3) { reveal(); return; }
      log.push(now);
      sessionStorage.setItem('riwaq-gate-redirects', JSON.stringify(log));
    } catch { /* تجاهل */ }
    const setup = new URL('study-setup.html', location.href);
    setup.searchParams.set('return', location.href);
    location.replace(setup.href);
  }
  window.addEventListener('load', () => { run().catch(reveal); }, { once: true });
})();
