(() => {
  'use strict';

  const campus = window.RiwaqCampus;
  const section = document.getElementById('student-report-notices');
  const center = window.RiwaqNoticeCenter;
  if (!section || !center || !campus || campus.preview) return;

  const db = campus.db();
  if (!db) return;
  const list = section.querySelector('[data-report-notice-list]');
  let userId;
  let generation = 0;

  function clear() {
    section.hidden = true;
    list.replaceChildren();
  }

  function card(row) {
    const notice = campus.element('article', null, 'report-notice-card');
    center.mark(notice, 'note-report', { id: row.id + ':' + row.resolved_at });
    notice.append(
      campus.element('strong', 'تم حل بلاغك: ' + row.title),
      campus.element('small', campus.dateText(row.resolved_at)),
    );
    if (row.reply) notice.append(campus.element('p', row.reply));
    const target = campus.requestLink(row);
    if (target) notice.append(campus.anchor(target.label, target.href, 'book-open'));
    return notice;
  }

  async function refresh() {
    const current = userId;
    if (!current || !navigator.onLine) return;
    const request = ++generation;
    try {
      const rows = await campus.query(db.from('riwaq_study_requests')
        .select('id,title,reply,resolved_at,note_id,subject_id,page_number')
        .eq('author_id', current).eq('kind', 'missing').eq('status', 'closed')
        .not('resolved_at', 'is', null).order('resolved_at', { ascending: false }).limit(20));
      if (request !== generation || current !== userId) return;
      list.replaceChildren(...rows.map(card));
      section.hidden = rows.length === 0;
    } catch {
      // A temporary connection failure leaves this account's current list available.
    }
  }

  db.auth.onAuthStateChange((event, session) => {
    const next = session?.user?.id || null;
    if (next === userId) return;
    userId = next;
    generation++;
    clear();
    // Auth callbacks must release the session lock before issuing requests.
    if (next) setTimeout(refresh, 0);
  });
  window.addEventListener('online', refresh);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refresh();
  });
  document.getElementById('rv60-bell')?.addEventListener('click', refresh);
})();
