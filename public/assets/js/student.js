/* Riwaq v130: restored compact v25 mobile weekly timetable. */
(() => {
  'use strict';
  const $ = (s) => document.querySelector(s),
    esc = (v) =>
      String(v ?? '').replace(
        /[&<>"']/g,
        (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
      );
  const db = window.RiwaqDb.get();
  const days = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'],
    CACHE = 'riwaq-public-data-v56-' + (window.RiwaqAcademic?.cacheKey() || 'unconfigured');
  const preview = new URLSearchParams(location.search).get('preview') === '1';
  const preference = window.RiwaqAcademic?.read();
  const savedGroup = preview ? null : localStorage.getItem(CACHE + '-view-group');
  const linkedSchedule = /^#schedule-slot-/.test(location.hash);
  let slots = [],
    events = [],
    attachmentsMap = {},
    // المسار الأكاديمي هو المرجع الأول؛ لا نسمح لمجموعة قديمة محفوظة محلياً أن تتغلب عليه.
    group = String(preference?.group_code || (linkedSchedule ? '' : savedGroup) || '').toUpperCase(),
    view = 'focused',
    examView = 'focused',
    loading = null,
    loaded = false,
    loadError = '',
    cachedAt = '',
    hideWeeklyScheduleHome = false;
  const t = (x) => (x ? String(x).slice(0, 5) : ''),
    clean = (x) =>
      String(x || '')
        .replace(/^(?:الدكتور|د\.|قاعة)\s*/u, '')
        .trim();
  function cacheRead() {
    if (new URLSearchParams(location.search).get('preview') === '1') return false;
    try {
      const v = JSON.parse(localStorage.getItem(CACHE) || 'null');
      if (v && Array.isArray(v.slots) && Array.isArray(v.events)) {
        slots = v.slots;
        events = v.events;
        attachmentsMap = v.attachmentsMap || {};
        cachedAt = v.savedAt || '';
        hideWeeklyScheduleHome = v.hideWeeklyScheduleHome === true;
        return true;
      }
    } catch (e) {
      window.RiwaqDebug?.warn('Cache unreadable', e);
    }
    return false;
  }
  function cacheWrite() {
    if (new URLSearchParams(location.search).get('preview') === '1') return;
    try {
      cachedAt = new Date().toISOString();
      localStorage.setItem(
        CACHE,
        JSON.stringify({ slots, events, attachmentsMap, savedAt: cachedAt, hideWeeklyScheduleHome }),
      );
    } catch (e) {
      window.RiwaqDebug?.warn('Local cache full/unavailable', e);
    }
  }
  function weekCell(x) {
    if (!x) return '<td class="matrix-empty">—</td>';
    if (x.slot_type === 'off') return '<td class="matrix-off"><strong>OFF</strong></td>';
    if (x.slot_type === 'break') return '<td class="matrix-break">استراحة</td>';
    const subject = x.subjects?.name || x.title || 'محاضرة';
    const color = /^#[0-9a-f]{6}$/i.test(x.card_color || '') ? x.card_color : '';
    return `<td class="matrix-lecture" id="schedule-slot-${esc(x.id)}" ${color ? `style="--lecture-color:${color};background:color-mix(in srgb,${color} 15%,var(--surface))!important;border-inline-start:4px solid ${color}"` : ''}><div class="v18-lecture-card v26-cell"><strong>${esc(subject)}</strong>${x.title && x.title !== subject && x.title !== 'محاضرة' ? `<small>${esc(x.title)}</small>` : ''}${x.doctor_name ? `<small>${esc(clean(x.doctor_name))}</small>` : ''}${x.room || x.location ? `<small class="v26-room">${esc(clean(x.room || x.location))}</small>` : ''}</div></td>`;
  }
  function viewButtons() {
    return `<div class="v18-view-switch v26-view-switch"><button type="button" data-v26-view="focused" class="${view === 'focused' ? 'active' : ''}">جدولي</button><button type="button" data-v26-view="all" class="${view === 'all' ? 'active' : ''}">عرض كل المجموعات</button></div>`;
  }

  // عرض الجدول الأسبوعي
  function renderWeekly() {
    const host = $('#student-weekly-table');
    if (!host) return;
    if (!group && view === 'focused') {
      host.innerHTML = viewButtons() + '<p class="schedule-empty">اختر مجموعة لعرض جدولها.</p>';
      return;
    }
    const gs =
        view === 'all'
          ? [...new Set(slots.map((x) => x.group_code).filter(Boolean))].sort()
          : [group],
      present = slots.filter((x) => gs.includes(x.group_code));
    let html = viewButtons();
    if (!present.length) {
      host.innerHTML =
        html +
        (loadError
          ? `<p class="schedule-empty">${esc(loadError)} <button type="button" data-v26-retry>إعادة المحاولة</button></p>`
          : `<p class="schedule-empty">لم يُنشر جدول للمجموعة ${esc(group)} بعد.</p>`);
      return;
    }
    html += `<div class="riwaq-matrix-wrap v26-week-wrap"><table class="riwaq-week-matrix ${view === 'focused' ? 'v26-focused' : 'v26-all'}"><colgroup><col class="col-day"><col class="col-period">${gs.map(() => '<col class="col-group">').join('')}</colgroup><thead><tr><th>اليوم</th><th>الوقت</th>${gs.map((g) => `<th>${esc(g)}</th>`).join('')}</tr></thead><tbody>`;
    for (let d = 0; d < 7; d++) {
      const daySlots = slots.filter(
        (slot) => gs.includes(slot.group_code) && +slot.day_of_week === d,
      );
      const orders = [...new Set(daySlots.map((slot) => +slot.slot_order))].sort((a, b) => a - b);
      orders.forEach((order, i) => {
        const cells = gs.map((code) =>
          daySlots.find((slot) => slot.group_code === code && +slot.slot_order === order),
        );
        const times = cells.filter((slot) => slot?.slot_type === 'lecture' && slot.start_time);
        html += '<tr>';
        if (i === 0) html += `<th class="matrix-day" rowspan="${orders.length}">${days[d]}</th>`;
        const starts = new Set(times.map((slot) => t(slot.start_time)));
        const time =
          starts.size > 1
            ? times
                .map(
                  (slot) =>
                    `<span class="rv57-group-start"><bdi>${esc(slot.group_code)}</bdi> <time>${esc(t(slot.start_time))}</time></span>`,
                )
                .join('')
            : esc(starts.values().next().value || '—');
        html += `<td class="matrix-time" dir="ltr">${time}</td>`;
        html += cells.map(weekCell).join('') + '</tr>';
      });
    }
    host.innerHTML =
      html +
      '</tbody></table></div>' +
      (loadError ? `<p class="v26-cache-notice">${esc(loadError)}</p>` : '');
  }
  function attachmentLinks(id) {
    const a = attachmentsMap[id] || [];
    return a
      .filter((x) => {
        try {
          return new URL(x.url).protocol === 'https:';
        } catch {
          return false;
        }
      })
      .map(
        (x) =>
          `<a class="riwaq-event-attachment" target="_blank" rel="noopener noreferrer" href="${esc(x.url)}">📎 ${esc(x.label || 'مرفق')}</a>`,
      )
      .join('');
  }
  function isExamBreak(row) {
    return (
      ['exam', 'other'].includes(row.event_type) &&
      !row.subject_id &&
      String(row.title || '')
        .trim()
        .toUpperCase() === 'OFF'
    );
  }
  function examViewButtons() {
    return `<div class="v18-view-switch v26-view-switch exam-view-switch"><button type="button" data-exam-view="focused" class="${examView === 'focused' ? 'active' : ''}">امتحانات مجموعتي</button><button type="button" data-exam-view="all" class="${examView === 'all' ? 'active' : ''}">كل المجموعات</button></div>`;
  }
  function examTable(rows) {
    if (!rows.length) return '<p class="schedule-empty">لا توجد امتحانات منشورة لهذا الاختيار.</p>';
    const ordered = [...rows].sort((a,b) => new Date(a.event_at)-new Date(b.event_at));
    const plans = new Map();
    for (const row of ordered) {
      const name = isExamBreak(row) ? 'مواعيد أخرى' : (String(row.title || '').trim() || 'جدول الامتحانات');
      if (!plans.has(name)) plans.set(name, []);
      plans.get(name).push(row);
    }
    let html = '';
    for (const [planName, planRows] of plans) {
      html += `<section class="exam-plan-public"><h3 class="exam-plan-public-title">${esc(planName)}</h3><div class="exam-desktop-table"><div class="riwaq-matrix-wrap v26-week-wrap exam-matrix-wrap"><table class="riwaq-week-matrix v26-exam-matrix"><thead><tr><th>التاريخ</th><th>الوقت</th><th>المادة</th><th>المجموعة</th><th>المكان / الملاحظة</th></tr></thead><tbody>`;
      for (const x of planRows) {
        const dt = new Date(x.event_at);
        const date = dt.toLocaleDateString('ar-IQ',{weekday:'long',day:'2-digit',month:'2-digit',year:'numeric',timeZone:'Asia/Baghdad'});
        const time = isExamBreak(x) ? '—' : dt.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Baghdad'});
        const subject = isExamBreak(x) ? 'OFF' : x.subjects?.name || 'امتحان';
        html += `<tr><th class="matrix-day exam-date-cell">${esc(date)}</th><td class="matrix-time" dir="ltr">${esc(time)}</td><td class="v26-event-subject"><strong>${esc(subject)}</strong>${x.description ? `<small>${esc(x.description)}</small>` : ''}${attachmentLinks(x.id)}</td><td class="v26-event-group">${esc(x.group_code || 'كل المجموعات')}</td><td>${esc(x.location || '—')}</td></tr>`;
      }
      html += '</tbody></table></div></div><div class="exam-mobile-cards">';
      for (const x of planRows) {
        const dt = new Date(x.event_at);
        const date = dt.toLocaleDateString('ar-IQ',{weekday:'long',day:'2-digit',month:'2-digit',year:'numeric',timeZone:'Asia/Baghdad'});
        const time = isExamBreak(x) ? '—' : dt.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Baghdad'});
        const subject = isExamBreak(x) ? 'OFF' : x.subjects?.name || 'امتحان';
        html += `<article class="exam-mobile-card"><div class="exam-mobile-card-head"><strong>${esc(subject)}</strong><time dir="ltr">${esc(time)}</time></div><p class="exam-mobile-date">${esc(date)}</p><div class="exam-mobile-meta"><span>المجموعة: ${esc(x.group_code || 'كل المجموعات')}</span><span>المكان: ${esc(x.location || '—')}</span></div>${x.description ? `<p class="exam-mobile-note">${esc(x.description)}</p>` : ''}<div class="exam-mobile-attachments">${attachmentLinks(x.id)}</div></article>`;
      }
      html += '</div></section>';
    }
    return html;
  }

  function eventTable(rows, calendar = false) {
    if (!rows.length) return '';
    const ordered = [...rows].sort((a, b) => new Date(a.event_at) - new Date(b.event_at)),
      grouped = new Map();
    for (const x of ordered) {
      const k = new Date(x.event_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Baghdad' });
      if (!grouped.has(k)) grouped.set(k, []);
      grouped.get(k).push(x);
    }
    let html =
      '<div class="v21-event-wrap v26-exam-wrap"><table class="riwaq-week-matrix v26-event-matrix"><thead><tr><th>اليوم والتاريخ</th><th>اسم المادة</th><th>المجموعة</th><th>الوقت</th></tr></thead><tbody>';
    for (const items of grouped.values()) {
      const dt = new Date(items[0].event_at);
      items.forEach((x, i) => {
        html += '<tr>';
        if (!i)
          html += `<th class="v26-event-date" rowspan="${items.length}">${esc(dt.toLocaleDateString('ar-IQ', { weekday: 'long', year: 'numeric', month: 'numeric', day: 'numeric', timeZone: 'Asia/Baghdad' }))}</th>`;
        const off = isExamBreak(x);
        const subject = off ? 'OFF' : x.subjects?.name || x.title || 'موعد دراسي';
        const kind =
          calendar && !off
            ? { exam: 'امتحان', assignment: 'واجب', lecture: 'محاضرة' }[x.event_type]
            : '';
        const title = kind ? `${kind} · ${subject}` : subject;
        html += `<td class="v26-event-subject"><strong>${esc(title)}</strong>${x.description ? `<small>${esc(x.description)}</small>` : ''}${attachmentLinks(x.id)}</td><td class="v26-event-group">${esc(x.group_code || 'الكل')}</td><td class="v26-event-time" dir="ltr">${off ? '—' : esc(dt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Baghdad' }))}</td></tr>`;
      });
    }
    return html + '</tbody></table></div>';
  }
  function formatDate(x) {
    return new Date(x).toLocaleDateString('ar-IQ', {
      day: 'numeric',
      month: '2-digit',
      year: 'numeric',
    });
  }
  // التقويم الدراسي
  function renderCalendar(rows) {
    const calendar = $('#student-calendar');
    const host = $('#student-calendar-rows');
    const readiness = $('#student-exam-readiness');
    if (!calendar || !host || !readiness) return;
    const upcoming = rows.filter(
      (row) =>
        !isExamBreak(row) &&
        ['exam', 'lecture', 'assignment'].includes(row.event_type) &&
        Date.parse(row.event_at) >= Date.now(),
    );
    calendar.hidden = !upcoming.length;
    host.innerHTML = eventTable(upcoming, true);
    const exams = upcoming.filter((row) => row.event_type === 'exam');
    readiness.hidden = preview || !exams.length;
    if (readiness.hidden) return;
    const checks = $('#student-exam-checks');
    const progress = $('#student-exam-progress');
    const key = CACHE + '-reviewed-exams-' + group;
    let ready;
    try {
      ready = new Set(JSON.parse(localStorage.getItem(key) || '[]'));
    } catch {
      ready = new Set();
    }
    const update = () => {
      const count = exams.filter((exam) => ready.has(exam.id)).length;
      progress.textContent = `راجعت ${count} من ${exams.length} امتحانات قادمة (${Math.round((count * 100) / exams.length)}٪).`;
    };
    checks.replaceChildren();
    for (const exam of exams) {
      const label = document.createElement('label');
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = ready.has(exam.id);
      checkbox.addEventListener('change', () => {
        if (checkbox.checked) ready.add(exam.id);
        else ready.delete(exam.id);
        try {
          localStorage.setItem(key, JSON.stringify([...ready]));
        } catch {}
        update();
      });
      label.append(checkbox, document.createTextNode(' ' + (exam.subjects?.name || exam.title)));
      checks.append(label);
    }
    update();
  }
  // الإشعارات القديمة تظهر أيضًا في مركز الإشعارات.
  function noticeAttributes(row) {
    return `data-notice-key="schedule:${esc(row.id)}" data-notice-title="${esc(row.title)}" data-notice-date="${esc(row.event_at)}"`;
  }

  function renderEvents() {
    const allRelevant = events.filter((x) => !x.group_code || x.group_code === group),
      rows = allRelevant,
      examRows = events.filter((x) =>
        (x.event_type === 'exam' || isExamBreak(x)) &&
        new Date(x.event_at).getTime() >= Date.now() - 86400000 &&
        (examView === 'all' || !x.group_code || x.group_code === group)
      ),
      examCard = $('#student-exams-card'),
      examHost = $('#student-exam-events');
    if (examCard) examCard.hidden = !examRows.length;
    if (examHost) examHost.innerHTML = examViewButtons() + examTable(examRows);
    const map = [
      ['lecture', '#student-lectures-card', '#student-lecture-events'],
      ['assignment', '#student-assignments-card', '#student-weekly-events'],
    ];
    for (const [type, card, host] of map) {
      const data = rows.filter((x) => x.event_type === type && new Date(x.event_at).getTime() >= Date.now() - 86400000),
        c = $(card), h = $(host);
      if (c) c.hidden = !data.length;
      if (h) h.innerHTML = eventTable(data);
    }
    renderCalendar(rows);
    const allOther = rows
      .filter(
        (x) =>
          x.event_type === 'other' &&
          !isExamBreak(x) &&
          !['نشر جدول الامتحانات', 'تحديث واجب', 'واجب جديد'].includes(x.title),
      )
      .sort((a, b) => new Date(b.event_at) - new Date(a.event_at))
      .slice(0, 60);
    const announcements = allOther.filter((x) =>
      String(x.location || '').startsWith('announcement:'),
    );
    const notices = allOther.filter((x) => !String(x.location || '').startsWith('announcement:'));
    const center = $('#student-notification-center'),
      n = $('#student-notifications'),
      counter = $('#student-notification-count');
    if (center) center.hidden = !notices.length;
    if (counter) counter.textContent = String(notices.length);
    if (n)
      n.innerHTML = notices
        .map(
          (x) =>
            /* HTML */ `<article class="v21-notice v27-notice-layout" ${noticeAttributes(x)}>
              <span class="notice-kind">${esc(x.title)}</span>
              <div class="v27-notice-copy">
                <strong>${esc(x.description || 'إشعار من الإدارة')}</strong
                ><small
                  >${esc(formatDate(x.event_at))} · ${esc(x.group_code || 'كل المجموعات')}</small
                >${attachmentLinks(x.id)}
              </div>
            </article>`,
        )
        .join('');
    const a = $('#v27-announcements'),
      ac = $('#v27-announcements-section');
    if (ac) ac.hidden = !announcements.length;
    if (a)
      a.innerHTML = announcements
        .map((x) => {
          const url = String(x.location || '').slice('announcement:'.length);
          const image = /^https:\/\/[^\s]+$/i.test(url)
            ? `<img src="${esc(url)}" alt="صورة الإعلان" loading="lazy" referrerpolicy="no-referrer">`
            : '';
          return `<article class="v27-announcement" ${noticeAttributes(x)}><h4>${esc(x.title)}</h4><p>${esc(x.description || '')}</p>${image}${attachmentLinks(x.id)}<small>${esc(formatDate(x.event_at))} · ${esc(x.group_code || 'كل المجموعات')}</small></article>`;
        })
        .join('');
    const latest = $('#v26-updates'),
      updates = $('#v26-updates-section');
    if (latest && updates) {
      const seen = new Set();
      const items = [...allOther]
        .sort((a, b) => new Date(b.event_at) - new Date(a.event_at))
        .filter((item) => {
          const signature = JSON.stringify([
            item.title?.trim(), item.description?.trim(), formatDate(item.event_at),
            item.group_code, item.location, item.id && attachmentLinks(item.id),
          ]);
          if (seen.has(signature)) return false;
          seen.add(signature);
          return true;
        })
        .slice(0, 5);
      updates.hidden = !items.length;
      latest.innerHTML = items
        .map((item) => `
          <li class="home-update">
            <div>
              <strong>${esc(item.title)}</strong>
              <p>${esc(item.description || 'تحديث إداري')}</p>
            </div>
            <time datetime="${esc(item.event_at)}">${esc(formatDate(item.event_at))}</time>
          </li>`)
        .join('');
    }
  }
  function renderNext() {
    const card = $('#v26-next-lecture'), content = $('#v26-next-content');
    const campus = window.RiwaqCampus;
    if (!card || !content || !campus) return;
    const now = campus.hours(undefined, preference?.group_code);
    const target = preference?.group_code;
    const wish = $('#day-wish');
    if (wish) wish.hidden = !(now.active && target && slots.some(slot => slot.group_code === target &&
      +slot.day_of_week === now.weekday && slot.slot_type === 'lecture'));
    const show = target && now.open && slots
      .filter((slot) => slot.group_code === target && +slot.day_of_week === now.weekday &&
        slot.slot_type === 'lecture' && t(slot.start_time) > now.time)
      .sort((a, b) => t(a.start_time).localeCompare(t(b.start_time)))[0];
    card.hidden = !show;
    if (!show) return;
    $('#v26-next-title').textContent = 'المحاضرة الجاية';
    $('#v26-next-hours').textContent = now.start+' – '+now.end+' · المجموعة '+target;
    content.replaceChildren();
    content.append(campus.element('strong',show.subjects?.name||show.title||'محاضرة'),
      campus.element('span',[t(show.start_time),t(show.end_time)].filter(Boolean).join(' – ')));
    if (show.room || show.location) content.append(campus.element('small','القاعة '+clean(show.room||show.location)));
    if (show.doctor_name) content.append(campus.element('small',clean(show.doctor_name)));
    const controls=campus.element('div',null,'campus-actions');
    const detail=campus.contents().find((x)=>x.kind==='lecture'&&x.slot_id===show.id);
    if (detail?.note_id) controls.append(campus.anchor('ملزمة المحاضرة','reader.html?note='+encodeURIComponent(detail.note_id),'book-open'));
    if (show.room_id) controls.append(campus.anchor('أين قاعتي؟','study-campus.html?room='+encodeURIComponent(show.room_id)+'#services','door'));
    controls.append(campus.anchor('تفاصيل المحاضرة','study-campus.html?slot='+encodeURIComponent(show.id)+'#schedule','calendar'));
    content.append(controls);
  }
  let focusedHash = '';
  function focusSlot() {
    const hash = location.hash;
    if (!/^#schedule-slot-[A-Za-z0-9_-]+$/.test(hash)) return;
    const cell = document.getElementById(hash.slice(1));
    if (!cell) return;
    cell.classList.add('riwaq-slot-focus');
    if (hash===focusedHash) return;
    focusedHash=hash;
    requestAnimationFrame(()=>cell.scrollIntoView({block:'center',inline:'nearest'}));
  }
  function render() {
    if (location.hash !== focusedHash) {
      const requested = /^#schedule-slot-([A-Za-z0-9_-]+)$/.exec(location.hash);
      const slot = requested && slots.find((row) => String(row.id) === requested[1]);
      if (slot && slot.group_code !== group) {
        group = slot.group_code;
        view = 'focused';
      }
    }
    const weeklyCard = document.querySelector('.schedule-week-card');
    if (weeklyCard) weeklyCard.hidden = hideWeeklyScheduleHome;
    renderWeekly();
    focusSlot();
    renderEvents();
    renderNext();
    document.querySelectorAll('[data-student-group]').forEach((b) => {
      const active = b.dataset.studentGroup === group;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
    });
    const select = $('#student-group-select');
    if (select) select.value = group;
    const section = $('#student-schedule-section');
    if (section) section.hidden = !((slots.length && !hideWeeklyScheduleHome) || events.length || loadError || loading);
    const scheduleLink = $('#footer-schedule-link');
    if (scheduleLink && section) scheduleLink.hidden = section.hidden;
    const homeScheduleLink = $('#home-schedule-link');
    if (homeScheduleLink && section) {
      homeScheduleLink.href = section.hidden ? 'study-campus.html#schedule' : '#student-schedule-section';
    }
    const info = $('#v26-sync-status');
    if (info)
      info.textContent = loadError
        ? cachedAt
          ? 'بيانات محفوظة بتاريخ ' + formatDate(cachedAt) + ' — ' + loadError
          : loadError
        : cachedAt
          ? 'آخر تحديث: ' + new Date(cachedAt).toLocaleString('ar-IQ',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Baghdad'})
          : 'جارٍ التحميل';
  }
  async function load() {
    if (loading) return loading;
    if (!db) {
      loadError = cachedAt ? 'تتعرض آخر نسخة محفوظة على هذا الجهاز.' : 'إعدادات الاتصال غير مكتملة';
      render();
      return;
    }
    loading = (async () => {
      try {
        let [w, e, settings] = await Promise.all([
          db
            .from('weekly_schedule_slots')
            .select(
              'id,group_code,university_id,academic_department_id,academic_stage_id,study_shift,academic_group_id,day_of_week,slot_order,slot_type,title,start_time,end_time,location,room,room_id,doctor_name,card_color,subjects(name)',
            )
            .eq('is_visible', true)
            .order('day_of_week')
            .order('slot_order'),
          db
            .from('schedule_events')
            .select(
              'id,title,event_type,event_at,location,description,subject_id,group_code,university_id,academic_department_id,academic_stage_id,study_shift,academic_group_id,subjects(name)',
            )
            .eq('is_visible', true)
            .order('event_at', { ascending: false })
            .limit(300),
          db.from('site_settings').select('settings').eq('id', 1).maybeSingle(),
        ]); // An older database may not yet have v31/v33 academic columns. Query only the
        // legacy columns in that case, but scope.js limits these rows to the historical track.
        const missingColumn = (r) =>
          r?.error &&
          /42703|PGRST204|column .* does not exist|could not find the .*column|schema cache/i.test(
            String(r.error.code || '') + ' ' + String(r.error.message || ''),
          );
        if (missingColumn(w))
          w = await db
            .from('weekly_schedule_slots')
            .select(
              'id,group_code,university_id,academic_department_id,academic_stage_id,study_shift,academic_group_id,day_of_week,slot_order,slot_type,title,start_time,end_time,location,room,doctor_name,subjects(name)',
            )
            .eq('is_visible', true)
            .order('day_of_week')
            .order('slot_order');
        if (missingColumn(w))
          w = await db
            .from('weekly_schedule_slots')
            .select(
              'id,group_code,day_of_week,slot_order,slot_type,title,start_time,end_time,location,room,doctor_name,subjects(name)',
            )
            .eq('is_visible', true)
            .order('day_of_week')
            .order('slot_order');
        if (missingColumn(e))
          e = await db
            .from('schedule_events')
            .select(
              'id,title,event_type,event_at,location,description,subject_id,group_code,subjects(name)',
            )
            .eq('is_visible', true)
            .order('event_at', { ascending: false })
            .limit(300);
        if (w.error) throw w.error;
        if (e.error) throw e.error; // Optional v41 attachments; legacy site stays functional without it.
        if (!settings?.error) hideWeeklyScheduleHome = settings?.data?.settings?.hide_weekly_schedule_home === true;
        attachmentsMap = {};
        const evIds = (e.data || []).map((x) => x.id).filter(Boolean);
        if (evIds.length) {
          try {
            const att = await db
              .from('event_attachments')
              .select('event_id,label,url,file_type')
              .in('event_id', evIds.slice(0, 300));
            if (!att.error) {
              for (const x of att.data || []) (attachmentsMap[x.event_id] ??= []).push(x);
            }
          } catch (err) {
            window.RiwaqDebug?.warn('Optional attachment loading unavailable', err);
          }
        }
        slots = (w.data || [])
          .filter((x) => window.RiwaqAcademic?.matchSchedule(x))
          .map((x) => ({ ...x, group_code: String(x.group_code || '').toUpperCase() }));
        events = (e.data || [])
          .filter((x) => window.RiwaqAcademic?.matchSchedule(x))
          .map((x) => ({
            ...x,
            group_code: x.group_code ? String(x.group_code).toUpperCase() : null,
          }));
        loaded = true;
        loadError = '';
        cacheWrite();
      } catch (err) {
        loadError = /42703|PGRST|column|schema|relationship/i.test(
          String(err?.code || '') + ' ' + String(err?.message || ''),
        )
          ? 'تعذر قراءة الجدول بسبب اختلاف إعدادات قاعدة البيانات. يُرجى إبلاغ المسؤول.'
          : 'تعذر تحميل الجدول. تحقق من الاتصال أو أبلغ المسؤول.';
        window.RiwaqDebug?.warn('Schedule fetch failed', err);
      } finally {
        loading = null;
        render();
      }
    })();
    return loading;
  }
  async function syncGroupSelector() {
    const pref = window.RiwaqAcademic?.read();
    const box = document.getElementById('student-group-choices');
    const select = document.getElementById('student-group-select');
    if (!pref || !box || !select || !db) return;
    const r = await db
      .from('academic_groups')
      .select('id,code,stage_id,shift,active')
      .eq('stage_id', pref.stage_id)
      .eq('shift', pref.shift)
      .eq('active', true)
      .order('sort_order');
    if (r.error) {
      window.RiwaqDebug?.warn('Academic group list failed', r.error);
      return;
    }
    const groups = r.data || [];
    box.replaceChildren();
    select.replaceChildren();
    if (!groups.length) {
      const p = document.createElement('span');
      p.className = 'muted';
      p.textContent = 'لا توجد مجموعات منشورة لهذه المرحلة والدوام. أبلغ إدارة القسم.';
      box.appendChild(p);
      return;
    }
    for (const x of groups) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'group-choice';
      b.dataset.studentGroup = x.code;
      const st = document.createElement('strong');
      st.textContent = x.code;
      const lab = document.createElement('span');
      lab.textContent = 'المجموعة ' + x.code;
      b.append(st, lab);
      b.addEventListener('click', () => setGroup(x.code));
      box.appendChild(b);
      select.add(new Option('المجموعة ' + x.code, x.code));
    }
    const chosen =
      groups.find((g) => g.id === pref.group_id) ||
      groups.find((g) => g.code === String(pref.group_code || '').toUpperCase()) ||
      groups.find((g) => g.code === group);
    group = chosen?.code || (preview ? '' : groups[0].code);
    render();
  }
  function setGroup(x) {
    const nextGroup = String(x || '').toUpperCase();
    if (!/^[A-Z0-9_-]{1,15}$/.test(nextGroup)) return;
    group = nextGroup;
    if (!preview) localStorage.setItem(CACHE + '-view-group', group);
    const table=document.getElementById('student-schedule-section');
    if(table && !matchMedia('(prefers-reduced-motion: reduce)').matches)
      table.animate([{opacity:.72},{opacity:1}],{duration:240});
    view = 'focused';
    render();
  }
  document.addEventListener('click', (e) => {
    const examButton = e.target.closest('[data-exam-view]');
    if (examButton) { examView = examButton.dataset.examView === 'all' ? 'all' : 'focused'; renderEvents(); return; }
    const g = e.target.closest('[data-v26-view]');
    if (g) {
      view = g.dataset.v26View;
      renderWeekly();
      focusSlot();
    }
    if (e.target.closest('[data-v26-retry]')) load();
  });
  document
    .querySelectorAll('[data-student-group]')
    .forEach((button) =>
      button.addEventListener('click', () => setGroup(button.dataset.studentGroup)),
    );
  $('#student-group-select')?.addEventListener('change', (event) => setGroup(event.target.value));
  window.renderRiwaqStudentGroup = () =>
    setGroup(localStorage.getItem('riwaq-student-group') || preference?.group_code);
  window.RIWAQ_BUILD = 'v70';
  function start() {
    cacheRead();
    render();
    syncGroupSelector();
    load();
    document.addEventListener('riwaq:campus-content',renderNext);
    window.addEventListener('hashchange',()=>{focusedHash='';render();});
    window.addEventListener('online', load);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        renderNext();
        if (navigator.onLine) load();
      }
    });
    setInterval(renderNext, 60000);
    setInterval(() => {
      if (!document.hidden && navigator.onLine && !loading) load();
    }, 120000);
  }
  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
