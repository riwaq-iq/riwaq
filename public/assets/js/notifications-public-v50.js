(() => {
  'use strict';
  const db = window.RiwaqDb.get();
  if (!db) return;
  const preview = new URLSearchParams(location.search).get('preview') === '1';
  const section = document.getElementById('rv50-notifications-section');
  if (!section) return;
  const host = section.querySelector('#rv50-public-list');
  const str = (v) => String(v || '');
  function fits(n, p) {
    if (!n.university_id && !n.department_id && !n.stage_id && !n.shift && !n.group_code)
      return true;
    if (!p) return false;
    return (
      (!n.university_id || n.university_id === p.university_id) &&
      (!n.department_id || n.department_id === p.department_id) &&
      (!n.stage_id || n.stage_id === p.stage_id) &&
      (!n.shift || n.shift === p.shift) &&
      (!n.group_code || n.group_code === p.group_code)
    );
  }
  function relativeAge(value) {
    const stamp = Date.parse(value || '');
    if (!Number.isFinite(stamp)) return '';
    const elapsed = Math.max(0, Date.now() - stamp);
    const hours = Math.floor(elapsed / 3600000);
    const days = Math.floor(elapsed / 86400000);
    if (days >= 3) return new Date(stamp).toLocaleDateString('ar-IQ', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Baghdad' });
    if (days === 2) return 'قبل يومين';
    if (days === 1) return 'قبل يوم';
    if (hours >= 1) return `قبل ${hours} ${hours === 1 ? 'ساعة' : hours === 2 ? 'ساعتين' : hours <= 10 ? 'ساعات' : 'ساعة'}`;
    const minutes = Math.floor(elapsed / 60000);
    return minutes < 1 ? 'الآن' : `قبل ${minutes} دقيقة`;
  }
  function safeLink(s) {
    try {
      const u = new URL(s);
      return u.protocol === 'https:' ? u.href : null;
    } catch {
      return null;
    }
  }
  function text(tag, value) {
    const el = document.createElement(tag);
    el.textContent = str(value);
    return el;
  }
  function scheduleBody(value) {
    const paragraph = text('p');
    const body = str(value);
    const time = '[0-9٠-٩۰-۹]{1,2}:[0-9٠-٩۰-۹]{2}';
    const times = new RegExp(`(من\\s+)(${time})(\\s+إلى\\s+)(${time})`, 'g');
    let end = 0;
    for (const match of body.matchAll(times)) {
      const oldTime = text('span', match[2]);
      const newTime = text('span', match[4]);
      oldTime.dataset.scheduleTime = 'previous';
      newTime.dataset.scheduleTime = 'current';
      paragraph.append(body.slice(end, match.index), match[1], oldTime, match[3], newTime);
      end = match.index + match[0].length;
    }
    paragraph.append(body.slice(end));
    return paragraph;
  }
  let request = 0;
  async function run() {
    const id = ++request;
    const scopedPreview = window.RiwaqPreviewPublications;
    const r = scopedPreview
      ? await scopedPreview('notifications')
      : await db
          .from('riwaq_notifications')
          .select(
            'id,kind,kind_label,title,body,image_url,file_url,link_url,link_label,university_id,department_id,stage_id,shift,group_code,room_id,publish_at,expires_at,created_at,poll_question,poll_options,schedule_slot_id,schedule_change,schedule_event_id,schedule_event_type,course_entry_id,study_subject_id,study_note_id,study_content_id,source_post_id,subject_notice_id,contributor_title',
          )
          .eq('published', true)
          .order('created_at', { ascending: false })
          .limit(100);
    if (id !== request) return;
    host.replaceChildren();
    section.hidden = true;
    if (r.error) {
      window.RiwaqDebug?.warn('riwaq_notifications:', r.error.message);
      return;
    }
    let prefs = null;
    try {
      prefs =
        window.RiwaqAcademic?.read?.() ||
        JSON.parse(localStorage.getItem('riwaq-study-preferences') || 'null');
    } catch {}
    const now = Date.now();
    const C=window.RiwaqCampus;
    const choices=!preview && C?.read('riwaq-campus-personal-v68-notices-'+C.activeProfileKey());
    const clock=C?.baghdad().time;
    const quiet=Boolean(choices?.quietStart && choices?.quietEnd && choices.quietStart!==choices.quietEnd &&
      (choices.quietStart<choices.quietEnd ? clock>=choices.quietStart&&clock<choices.quietEnd
        : clock>=choices.quietStart||clock<choices.quietEnd));
    const isScheduleChange = (x) => Boolean(x.schedule_change && (x.schedule_slot_id || x.schedule_event_id));
    const shown = (r.data || [])
      .filter(
        (x) =>
          (!isScheduleChange(x) || choices?.schedule!==false && !quiet) &&
          (!(x.study_note_id || x.study_content_id || x.source_post_id || x.subject_notice_id) || !quiet && (!choices || !x.study_subject_id || choices.subjects?.includes(x.study_subject_id))) &&
          (!x.publish_at || Date.parse(x.publish_at) <= now) &&
          (!x.expires_at || Date.parse(x.expires_at) > now) &&
          (scopedPreview || (x.room_id ? !preview : fits(x, prefs))),
      )
      .slice(0, 12);
    host.replaceChildren();
    section.hidden = !shown.length;
    for (const n of shown) {
      const a = text('article');
      a.className = 'rv50-notice';
      window.RiwaqNoticeCenter.mark(a, 'notification', n);
      const label =
        n.kind_label ||
        {
          notice: 'إشعار',
          announcement: 'إعلان',
          exam_alert: 'امتحان',
          assignment: 'واجب',
          event: 'حدث',
          old_exam: 'أسئلة سابقة',
          resource: 'مصدر دراسي',
        }[n.kind] ||
        'إشعار';
      const badge = text('small', label);
      badge.className = 'notice-kind-label';
      const scheduleNotice = isScheduleChange(n);
      const age = text('small', relativeAge(n.created_at));
      age.className = 'rv50-notice-age';
      a.append(badge, age, text('h3', n.title), scheduleNotice ? scheduleBody(n.body) : text('p', n.body));
      if (n.contributor_title) a.append(text('small', 'بواسطة ' + n.contributor_title));
      if (n.image_url && safeLink(n.image_url)) {
        const img = document.createElement('img');
        img.src = safeLink(n.image_url);
        img.loading = 'lazy';
        img.alt = 'صورة إرفاقية للإشعار';
        a.append(img);
      }
      const links = text('div');
      links.className = 'rv50-links';
      if (n.course_entry_id) {
        const link = text('a','فتح تفاصيل المادة');
        link.href = 'course-work.html?entry='+encodeURIComponent(n.course_entry_id);
        links.append(link);
      }
      for (const [url, label] of [
        [n.link_url, n.link_label || 'فتح الرابط'],
        [n.file_url, 'عرض الملف'],
      ]) {
        const good = safeLink(url);
        if (!good) continue;
        const b = text('a', label);
        b.href = good;
        b.target = '_blank';
        b.rel = 'noopener noreferrer';
        links.append(b);
      }
      if(scheduleNotice) {
        const jump=text('a', n.schedule_event_type === 'exam' ? 'عرض الامتحانات'
          : n.schedule_event_type === 'assignment' ? 'عرض الواجبات' : 'عرض الجدول');
        jump.href = n.schedule_event_type === 'exam' ? '#student-exams-card'
          : n.schedule_event_type === 'assignment' ? '#student-assignments-card'
          : n.schedule_slot_id && /^[a-z0-9_-]+$/i.test(n.schedule_slot_id)
            ? '#schedule-slot-'+n.schedule_slot_id : '#student-schedule-section';
        jump.onclick = () => document.getElementById('riwaq-notifications')?.close();
        links.append(jump);
        a.classList.add('riwaq-schedule-notice');
      }
      if(n.study_note_id && /^[a-z0-9_-]+$/i.test(n.study_note_id)) {
        const jump=text('a','فتح الملزمة');
        jump.href='reader.html?note='+encodeURIComponent(n.study_note_id);
        links.append(jump);
      }
      a.append(links);
      window.RiwaqPolls.append(a, n, 'notification', db, preview);
      host.append(a);
    }
  }
  const refresh = () => run().catch((error) => window.RiwaqDebug?.warn('notifications', error));
  refresh();
  let account;
  db.auth.onAuthStateChange((event, session) => {
    const next = session?.user?.id || null;
    if (next === account) return;
    account = next;
    request++;
    section.hidden = true;
    host.replaceChildren();
    setTimeout(refresh, 0);
  });
  window.addEventListener('online', refresh);
  window.addEventListener('storage',(event)=>{if(event.key?.startsWith('riwaq-campus-personal-v68-notices')) refresh();});
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refresh();
  });
})();
