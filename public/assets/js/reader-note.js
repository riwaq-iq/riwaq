/* بيانات الملزمة وروابط القارئ وصفحة الأدوات. */
(() => {
  'use strict';

  const campus = window.RiwaqCampus;
  const offline = window.RiwaqOffline;
  const params = new URLSearchParams(location.search);
  const id = params.get('note');
  const markKey = () => 'riwaq-reader-v68-' + campus.activeProfileKey() + '-' + id;
  let savedRequest;

  function pageNumber(value) {
    const number = Number(value);
    return Number.isInteger(number) && number > 0 ? Math.min(number, 9999) : 1;
  }

  let pageCount = null;
  let saveTimer = 0;
  const page = () => pageNumber(params.get('page') || campus.read(markKey(), 1));
  const remember = (value) => {
    const safe = pageNumber(value);
    campus.write(markKey(), safe);
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => saveProgress(safe).catch(() => {}), 1800);
  };
  async function saveProgress(value) {
    const db = window.RiwaqDb?.get();
    if (!db || !navigator.onLine || !id) return;
    const { data } = await db.auth.getSession();
    const user = data?.session?.user;
    if (!user) return;
    const result = await db.from('riwaq_reading_progress_v90').upsert({
      user_id: user.id, note_id: id, page_number: pageNumber(value),
      page_count: pageCount, updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id,note_id' });
    if (result.error) throw result.error;
  }
  async function restoreProgress() {
    if (params.has('page')) return page();
    const db = window.RiwaqDb?.get();
    if (!db || !navigator.onLine || !id) return page();
    const { data } = await db.auth.getSession();
    if (!data?.session?.user) return page();
    const result = await db.from('riwaq_reading_progress_v90')
      .select('page_number,page_count').eq('user_id', data.session.user.id)
      .eq('note_id', id).maybeSingle();
    if (result.error || !result.data) return page();
    const restored = pageNumber(result.data.page_number);
    campus.write(markKey(), restored);
    return restored;
  }
  function setPageCount(value) { pageCount = Number.isInteger(value) ? value : null; }
  window.addEventListener('online', () => saveProgress(page()).catch(() => {}));
  window.addEventListener('pagehide', () => saveProgress(page()).catch(() => {}));
  const saved = () => savedRequest ||= (id && offline ? offline.get(id).catch(() => null) : Promise.resolve(null));
  const prefersSaved = () => params.get('saved') === '1' || !navigator.onLine;

  function url(file = 'reader.html', { at = null, pages = false, local = false } = {}) {
    const target = new URL(file, location.href);
    if (id) target.searchParams.set('note', id);
    if (at) target.searchParams.set('page', String(pageNumber(at)));
    if (pages) target.searchParams.set('mode', 'pages');
    if (local) target.searchParams.set('saved', '1');
    return target.href;
  }

  function allowedFile(value) {
    try {
      const target = new URL(value);
      return target.protocol === 'https:' && (
        ['drive.google.com', 'docs.google.com'].includes(target.hostname) ||
        target.pathname.toLowerCase().endsWith('.pdf')
      ) ? target.href : null;
    } catch {
      return null;
    }
  }

  async function load() {
    if (!id) return null;
    const scope = window.RiwaqAcademic?.read();
    const db = window.RiwaqDb.get();
    if (db && scope && navigator.onLine) {
      try {
        const result = await db.from('notes')
          .select(
            'id,title,drive_url,riwaq_upload_path,contributor_title,group_code,academic_department_id,academic_stage_id,study_shift,' +
            'subjects!inner(university_id,academic_department_id,academic_stage_id,study_shift,group_code)',
          )
          .eq('id', id)
          .eq('is_visible', true)
          .maybeSingle();
        const note = result.data;
        if (!result.error) {
          if (!note || !window.RiwaqAcademic.noteMatches(note,note.subjects,scope)) return null;
          if (note.riwaq_upload_path) {
            try { note.drive_url = await campus.noteURL(note); }
            catch { note.drive_url = null; }
          }
          return note;
        }
      } catch {
        // The last note from this track can still be opened when the connection fails.
      }
    }

    try {
      const last = JSON.parse(sessionStorage.getItem('riwaq-reader-note') || 'null');
      return String(last?.id) === id && last.scopeKey === window.RiwaqAcademic?.cacheKey() ? last : null;
    } catch {
      return null;
    }
  }

  window.RiwaqReaderNote = {
    id, params, page, pageNumber, remember, saved, prefersSaved, url, allowedFile, load, restoreProgress, setPageCount,
  };
})();
