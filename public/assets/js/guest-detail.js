(() => {
  'use strict';
  const by = (id) => document.getElementById(id);
  const status = by('detail-status');
  const element = (tag, text) => { const n = document.createElement(tag); n.textContent = text; return n; };
  const date = (v) => v ? new Date(v).toLocaleString('ar-IQ', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Baghdad',
  }) : 'غير متوفر';
  const SHIFT = { morning: 'صباحي', evening: 'مسائي' };

  async function main() {
    const db = window.RiwaqDb?.get?.();
    if (!db) { status.textContent = 'تعذّر الاتصال بقاعدة البيانات.'; return; }
    const user = (await db.auth.getUser()).data?.user;
    if (!user) { status.textContent = 'سجّل الدخول بحساب الإدارة أولًا.'; return; }
    const owner = await db.rpc('riwaq_is_owner');
    if (owner.error || owner.data !== true) { status.textContent = 'عرض ملف الزائر متاح للمالك فقط.'; return; }
    const id = new URLSearchParams(location.search).get('id');
    if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id || '')) {
      status.textContent = 'رابط ملف الزائر غير صالح.'; return;
    }
    const result = await db.rpc('riwaq_owner_get_guest_v124', { p_id: id });
    if (result.error || !result.data) {
      status.textContent = 'تعذّر العثور على الزائر. تأكد من تشغيل ملف SQL الخاص بـ v124.'; return;
    }
    const g = result.data;
    const name = String(g.display_name || '').trim() || 'زائر رِواق';
    by('detail-name').textContent = name;
    by('detail-avatar-fallback').textContent = name.slice(0, 1);
    const items = [
      ['الاسم', g.display_name || 'لم يكتب اسمه بعد'],
      ['الجامعة', g.university_id ? 'جامعة الشيخ الطوسي' : ''],
      ['القسم', g.department_name],
      ['المرحلة', g.stage_name],
      ['الدوام', SHIFT[g.study_shift] || g.study_shift],
      ['المجموعة', g.group_code && 'المجموعة ' + g.group_code],
      ['تاريخ أول ظهور', date(g.created_at)],
      ['آخر ظهور', date(g.last_seen_at)],
      ['عدد الزيارات', String(g.visit_count || 1)],
      ['أول صفحة فتحها', g.first_page],
      ['آخر صفحة فتحها', g.last_page],
      ['معرّف حساب الزائر', g.guest_id],
    ];
    const fields = by('detail-fields');
    for (const [label, value] of items) {
      const card = element('article', '');
      card.append(element('small', label), element('strong', value || 'غير محدد'));
      fields.append(card);
    }
    let activityOffset = 0;
    const activityLimit = 50;
    const loadMore = by('guest-load-activity');
    async function loadGuestActivity() {
      loadMore.disabled = true;
      const activityStatus = by('guest-activity-status');
      try {
        const history = await db.rpc('riwaq_owner_list_guest_activity_v129', { p_id: id, p_limit: activityLimit, p_offset: activityOffset });
        if (history.error) throw history.error;
        for (const entry of history.data || []) {
          const row = element('div', ''); row.className = 'activity-record';
          const label = { visit: 'زيارة جديدة', page_view: 'فتح صفحة', legacy_summary: 'ملخص السجل السابق' }[entry.event_type] || 'نشاط';
          row.append(element('strong', label), element('small', [date(entry.created_at), entry.details].filter(Boolean).join(' · ')));
          by('guest-activity').append(row);
        }
        activityOffset += (history.data || []).length;
        loadMore.hidden = (history.data || []).length < activityLimit;
        activityStatus.textContent = activityOffset ? `النشاط المعروض: ${activityOffset}` : 'لا يوجد سجل نشاط محفوظ لهذا الزائر.';
      } catch { activityStatus.textContent = 'تعذّر تحميل سجل النشاط. تأكد من تشغيل ترحيل v129.'; }
      finally { loadMore.disabled = false; }
    }
    loadMore.addEventListener('click', loadGuestActivity);
    loadGuestActivity();

    by('guest-delete').addEventListener('click', async () => {
      if (prompt('هذا حذف نهائي لحساب الزائر وبياناته وسجل نشاطه. اكتب DELETE للتأكيد:') !== 'DELETE') return;
      const done = await db.rpc('riwaq_owner_delete_guest_v129', { p_id: id });
      const out = by('guest-action-status');
      if (done.error) { out.textContent = 'تعذّر حذف حساب الزائر. تأكد من تشغيل ترحيل v129.'; return; }
      out.textContent = 'تم حذف حساب الزائر نهائياً من جدول الحسابات، وأُبطلت هويته القديمة حتى لا يُعاد إنشاؤها تلقائياً. جارٍ الرجوع للقائمة…';
      setTimeout(() => { location.href = 'riwaq-control-8f2c.html#users'; }, 900);
    });
    by('detail-panel').hidden = false;
    status.hidden = true;
  }
  main().catch(() => { status.textContent = 'تعذّر تحميل ملف الزائر.'; });
})();
