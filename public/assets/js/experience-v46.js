(() => {
  'use strict';
  const $ = (id) => document.getElementById(id),
    page = location.pathname.split('/').pop() || 'index.html';
  if (page !== 'index.html') return;
  const preview = new URLSearchParams(location.search).get('preview') === '1';
  const db = window.RiwaqDb.get();
  const esc = (v) =>
    String(v || '').replace(
      /[&<>"']/g,
      (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[x],
    );
  const link = (v) => {
    try {
      const x = new URL(v);
      return x.protocol === 'https:' ? x.href : null;
    } catch {
      return null;
    }
  };
  let prefs = {};
  if (preview) prefs = window.RiwaqAcademic?.read() || {};
  try {
    if (!preview) prefs = JSON.parse(localStorage.getItem('riwaq-study-preferences') || '{}');
  } catch {}
  function matched(p) {
    if (p.room_id && preview) return false;
    if (p.university_id && prefs.university_id && p.university_id !== prefs.university_id)
      return false;
    if (p.university_id && !prefs.university_id) return false;
    if (p.department_id && p.department_id !== prefs.department_id) return false;
    if (p.stage_id && p.stage_id !== prefs.stage_id) return false;
    if (p.shift && p.shift !== prefs.shift) return false;
    if (
      p.group_code &&
      p.group_code.toUpperCase() !==
        String(prefs.group_code || prefs.group_name || '').toUpperCase()
    )
      return false;
    return true;
  }
  function card(p) {
    const article = document.createElement('article');
    article.className = 'rv46-event-card';
    if (['event', 'announcement', 'exam_alert'].includes(p.kind))
      window.RiwaqNoticeCenter.mark(article, 'post', p);
    if (p.image_url && link(p.image_url)) {
      const img = document.createElement('img');
      img.loading = 'lazy';
      img.alt = 'صورة ' + p.title;
      img.src = p.image_url;
      article.append(img);
    }
    const main = document.createElement('div');
    main.className = 'rv46-event-body';
    const t = document.createElement('h3');
    t.textContent = (p.pinned ? '✦ ' : '') + p.title;
    const d = document.createElement('p');
    d.textContent = p.body || '';
    main.append(t, d);
    if (p.contributor_title) {
      const contributor = document.createElement('small');
      contributor.textContent = 'بواسطة ' + p.contributor_title;
      main.append(contributor);
    }
    const actions = document.createElement('div');
    actions.className = 'rv46-actions';
    for (const [url, text] of [
      [p.link_url, p.link_label || 'عرض التفاصيل'],
      [p.file_url, 'فتح المرفق'],
    ]) {
      const href = link(url);
      if (!href) continue;
      const a = document.createElement('a');
      a.className =
        'rv46-link ' + (p.button_style || 'primary') + ' ' + (p.button_shape || 'rounded');
      a.href = href;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = (url === p.link_url ? (p.link_icon || '↗') + ' ' : '📎 ') + text;
      actions.append(a);
    }
    main.append(actions);
    if (p.kind === 'event') window.RiwaqPolls.append(main, p, 'event', db, preview);
    article.append(main);
    return article;
  }
  function visibleNow(post) {
    const now = Date.now();
    return (
      (!post.publish_at || Date.parse(post.publish_at) <= now) &&
      (!post.expires_at || Date.parse(post.expires_at) > now)
    );
  }
  const postFields =
    'id,kind,title,body,image_url,file_url,link_url,link_label,link_icon,button_style,button_shape,pinned,university_id,department_id,stage_id,shift,group_code,room_id,publish_at,expires_at,created_at,poll_question,poll_options,contributor_title';
  let generation = 0;
  async function content() {
    if (!db) return;
    const run = ++generation;
    const scopedPreview = window.RiwaqPreviewPublications;
    const result = scopedPreview
      ? await scopedPreview('posts')
      : await db
          .from('riwaq_posts')
          .select(postFields)
          .is('subject_id', null)
          .eq('published', true)
          .order('pinned', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(90);
    if (run !== generation) return;
    const posts = (result.data || []).filter(
      (post) => visibleNow(post) && (scopedPreview || (post.room_id ? !preview : matched(post))),
    );
    for (const kind of ['announcement', 'event', 'old_exam', 'resource', 'exam_alert']) {
      const section = $('rv46-' + kind);
      if (!section) continue;
      const items = posts.filter((post) => post.kind === kind);
      section.hidden = !items.length;
      section.querySelector('.rv46-grid').replaceChildren(...items.slice(0, 12).map(card));
    }
  }
  let selection = 0;
  document.addEventListener('riwaq:subject-open', async (event) => {
    const section = $('subject-resources');
    if (!section || !db) return;
    const run = ++selection;
    section.hidden = true;
    const host = section.querySelector('.rv46-grid');
    host.replaceChildren();
    const result = await db
      .from('riwaq_posts')
      .select(postFields)
      .eq('subject_id', event.detail.id)
      .eq('published', true)
      .in('kind', ['old_exam', 'resource'])
      .order('pinned', { ascending: false })
      .order('created_at', { ascending: false });
    if (run !== selection || result.error) return;
    const items = (result.data || []).filter(visibleNow);
    if (!items.length) return;
    host.replaceChildren(
      ...items.map((post) =>
        card({
          ...post,
          title: (post.kind === 'old_exam' ? 'أسئلة سابقة · ' : 'مصدر · ') + post.title,
        }),
      ),
    );
    section.hidden = false;
  });
  if (db && !preview)
    db.auth.onAuthStateChange((event) => {
      if (['SIGNED_IN', 'SIGNED_OUT'].includes(event)) setTimeout(content, 0);
    });
  window.addEventListener('online', content);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) content();
  });

  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', content, { once: true });
  else content();
})();
