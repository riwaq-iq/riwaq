(() => {
  'use strict';

  const days = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const types = {
    hours: ['ساعات الدوام', 'campus_hours', 'calendar'],
    lecture: ['ملزمة المحاضرة', 'campus_lecture', 'book-open'],
    makeup: ['المحاضرات التعويضية', 'campus_makeup', 'calendar'],
    lab: ['تجهيز المختبر', 'campus_lab', 'activity'],
    room: ['دليل القاعات', 'campus_room', 'door'],
    exam: ['المطلوب بالامتحان', 'campus_exam', 'graduation-cap'],
    assignment: ['الواجبات والتسليم', 'campus_assignment', 'list'],
    file: ['حفظ الملزمة ونسختها الخفيفة', 'campus_file', 'download'],
    paper: ['أسئلة السنوات', 'campus_paper', 'files'],
    quiz: ['الاختبارات القصيرة', 'campus_quiz', 'check'],
    term: ['قاموس المادة', 'campus_term', 'book-open'],
    summary: ['ملخصات الطلاب', 'campus_summary', 'file-text'],
    session: ['جلسات المذاكرة', 'campus_session', 'users'],
    service: ['دليل المعاملات', 'campus_service', 'circle-help'],
    deadline: ['المواعيد الإدارية', 'campus_deadline', 'calendar'],
    footer: ['روابط التذييل', 'campus_footer', 'panel-top'],
  };
  const requests = {
    missing: ['طلب ملزمة ناقصة', 'file-text'],
    summary: ['مشاركة ملخص', 'files'],
    session: ['اقتراح جلسة مذاكرة', 'users'],
    term: ['اقتراح مصطلح', 'book-open'],
  };
  const requestPermissions = {
    missing: 'campus_missing',
    summary: 'campus_summary',
    session: 'campus_session',
    term: 'campus_term_request',
  };
  const permissions = Object.fromEntries([
    ...Object.entries(types).filter(([kind]) => kind !== 'footer').map(([, [label, key]]) => [key, label]),
    ['campus_course_work','واجبات المواد والتقارير والبحوث'],
    ['campus_course_software','البرامج المقترحة للمواد'],
    ['study_moderation','إدارة المجتمع الأكاديمي'],
    [requestPermissions.missing, 'طلبات الملازم الناقصة'],
    [requestPermissions.term, 'اقتراحات قاموس المادة'],
  ]);
  const retiredPermissions = ['campus_qa', 'campus_quality', 'campus_chapter', 'campus_resource', 'campus_archive'];
  const currentGrant = (grant) => !retiredPermissions.includes(grant.permission);
  const areas = {
    'campus-hours': { label:'أوقات الدوام', tools:['hours'] },
    'campus-lecture-details': { label:'بيانات المحاضرات والمختبرات', tools:['lecture', 'makeup', 'lab'] },
    'campus-library': { label:'المراجعة والحفظ دون إنترنت', tools:['file', 'paper', 'quiz', 'term'] },
    'campus-assessments': { label:'دعم الامتحانات والواجبات', tools:['exam', 'assignment'] },
    'campus-participation': { label:'مشاركات الطلاب', tools:['summary', 'session', 'request-missing', 'request-term'] },
    'campus-services': { label:'أدلة الجامعة والروابط', tools:['room', 'service', 'deadline', 'footer'] },
  };
  function permissionForTool(tool) {
    return tool.startsWith('request-') ? requestPermissions[tool.slice(8)] : types[tool]?.[1];
  }
  const preview = new URLSearchParams(location.search).get('preview') === '1';
  const track = () => window.RiwaqAcademic?.read();
  const trackKey = () => window.RiwaqAcademic?.cacheKey() || 'unconfigured';
  const read = (key, fallback = null) => {
    try { return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback; }
    catch { return fallback; }
  };
  const write = (key, value) => {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch { return false; }
  };
  const key = (name) => 'riwaq-campus-v68-' + name + '-' + trackKey();
  let contentPromise, memory;
  const db = () => window.RiwaqDb?.get() || null;

  function element(tag, text, className) {
    const el = document.createElement(tag);
    if (text != null) el.textContent = text;
    if (className) el.className = className;
    return el;
  }
  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
    const use = document.createElementNS(svg.namespaceURI, 'use');
    svg.setAttribute('class','campus-icon');
    svg.setAttribute('aria-hidden','true');
    use.setAttribute('href','icons/lucide.svg#' + name);
    svg.append(use);
    return svg;
  }
  function addIcon(control, glyph) {
    if (!glyph) return;
    const original = icon(glyph);
    control.append(original);
    if (glyph !== 'download') return;
    control.classList.add('riwaq-download');
    original.classList.add('riwaq-original-icon');
    const polished = icon('uiverse-download');
    polished.classList.add('riwaq-polished-icon');
    polished.style.display = 'none';
    control.append(polished);
  }
  function control(label, handler, glyph, className = 'campus-button') {
    const button = element('button', null, className);
    button.type = 'button';
    addIcon(button,glyph);
    button.append(label);
    button.onclick = handler;
    return button;
  }
  function anchor(label, href, glyph, className = 'campus-button') {
    const a = element('a', null, className);
    a.href = href;
    addIcon(a,glyph);
    a.append(label);
    if (/^https?:\/\//.test(href)) {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    }
    return a;
  }
  function https(value) {
    try { const url = new URL(value); return url.protocol === 'https:' ? url.href : ''; }
    catch { return ''; }
  }
  function baghdad(date = new Date()) {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone:'Asia/Baghdad', year:'numeric',month:'2-digit',day:'2-digit',
      hour:'2-digit',minute:'2-digit',hourCycle:'h23',
    }).formatToParts(date);
    const p = Object.fromEntries(parts.map(({type,value}) => [type,value]));
    const day = p.year + '-' + p.month + '-' + p.day;
    return { day, weekday: new Date(day + 'T12:00:00Z').getUTCDay(), time: p.hour + ':' + p.minute };
  }
  function dateText(date, withTime = true) {
    const d = new Date(date);
    return Number.isNaN(+d) ? '' : new Intl.DateTimeFormat('ar-IQ', {
      timeZone:'Asia/Baghdad', day:'2-digit', month:'2-digit', year:'numeric', ...(withTime ? {hour:'2-digit',minute:'2-digit'} : {}),
    }).format(d);
  }
  function matches(row, p = track()) {
    if (!p) return !row.department_id && !row.stage_id && !row.shift && !row.group_code;
    return (!row.university_id || row.university_id === p.university_id) &&
      (!row.department_id || row.department_id === p.department_id) &&
      (!row.stage_id || row.stage_id === p.stage_id) &&
      (!row.shift || row.shift === p.shift) &&
      (!row.group_code || row.group_code === p.group_code);
  }
  function contents() {
    const items = memory?.key === trackKey() ? memory.items : preview ? [] : read(key('content'), []);
    return Array.isArray(items) ? items.filter((row) => matches(row)) : [];
  }
  async function query(request) {
    const response = await request;
    if (response.error) throw response.error;
    return response.data;
  }
  async function pages(make) {
    const rows = [];
    for (let offset = 0; ; offset += 250) {
      const more = await query(make().range(offset, offset + 249));
      rows.push(...(more || []));
      if (!more || more.length < 250) return rows;
    }
  }
  async function refresh() {
    const p = track(), scope = trackKey();
    if (!db() || !navigator.onLine) return contents();
    if (contentPromise?.scope === scope) return contentPromise.promise;
    const load = (dept) => pages(() => {
      const q = db().from('riwaq_study_content').select('*').eq('status','published').order('id');
      return dept ? q.eq('department_id',dept) : q.is('department_id',null);
    });
    const promise = Promise.all([load(null), p?.department_id ? load(p.department_id) : []])
      .then(([global, scoped]) => {
        const items = [...global,...scoped].filter((row) => matches(row,p));
        if (trackKey() !== scope) return contents();
        memory = { key:scope,items };
        if (!preview) write(key('content'), items);
        document.dispatchEvent(new Event('riwaq:campus-content'));
        return items;
      })
      .finally(() => { if (contentPromise?.promise === promise) contentPromise = null; });
    contentPromise = { scope,promise };
    return promise;
  }
  function snapshot() {
    const scope = trackKey();
    const schedule = read('riwaq-public-data-v56-' + scope, {});
    const library = read('riwaq-courses-notes-cache-v33-' + scope, {});
    return {
      slots: schedule.slots || [], events: schedule.events || [],
      savedAt: schedule.savedAt || '', subjects: library.subjects || [],
      materialsAt: library.savedAt || '', attachments: schedule.attachmentsMap || {},
    };
  }

  function hours(at = new Date(), groupCode = track()?.group_code) {
    const current = baghdad(at);
    const rows = contents().filter((row) => row.kind === 'hours' && Number(row.data?.day) === current.weekday &&
      (!row.group_code || row.group_code === groupCode));
    const rank = (row) => [row.university_id,row.department_id,row.stage_id,row.shift,row.group_code].filter(Boolean).length;
    rows.sort((a,b) => rank(b)-rank(a) || String(b.updated_at).localeCompare(String(a.updated_at)));
    const setting = rows[0]?.data || { active:current.weekday < 5, start:'08:30', end:'14:30' };
    return { ...current, ...setting, open: setting.active && current.time >= setting.start && current.time < setting.end };
  }
  async function noteURL(note) {
    if (!note?.riwaq_upload_path) return https(note?.drive_url);
    if (!db()) throw Error('اتصل بالإنترنت لفتح هذه الملزمة.');
    const response=await db().storage.from('riwaq-study-pdf').createSignedUrl(note.riwaq_upload_path,900);
    if(response.error) throw response.error;
    return https(response.data?.signedUrl);
  }
  function activeProfileKey() {
    const account = read('riwaq-v68-local-profile');
    return (account?.id || 'device') + '-' + trackKey();
  }

  const isNoteReport = (kind) => kind === 'missing';

  function requestStatus(row) {
    const labels = { new: 'تم الاستلام', review: 'قيد المراجعة', closed: 'أُغلق', approved: 'اعتُمد' };
    return isNoteReport(row.kind) && row.status === 'closed' ? 'تم الحل' : labels[row.status];
  }

  function requestLink(row) {
    if (row.note_id) {
      const params = new URLSearchParams({ note: row.note_id });
      if (row.page_number) params.set('page', String(row.page_number));
      return { href: 'reader.html?' + params, label: row.page_number ? 'فتح صفحة الملزمة' : 'فتح الملزمة' };
    }
    if (row.subject_id) {
      const params = new URLSearchParams({ subject: row.subject_id });
      return { href: 'index.html?' + params, label: 'فتح المادة' };
    }
    return null;
  }

  window.RiwaqCampus = {
    types,requests,requestPermissions,permissions,areas,permissionForTool,retiredPermissions,currentGrant,
    days,preview,track,trackKey,db,read,write,key,element,icon,control,anchor,https,
    baghdad,dateText,matches,contents,refresh,query,pages,snapshot,hours,activeProfileKey,noteURL,isNoteReport,requestStatus,requestLink,
  };
})();
