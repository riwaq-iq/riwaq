(() => {
  'use strict';
  const db = window.RiwaqDb?.get?.();
  if (!db) return;
  const dateKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baghdad', year: 'numeric', month: '2-digit', day: '2-digit' });
  const today = dateKey.format(new Date());
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const validUrl = (value) => { try { const url = new URL(value); return url.protocol === 'https:' ? url.href : null; } catch { return null; } };
  const safeCustomHtml = (source) => {
    const cleaned = String(source || '')
      .replace(/<\s*(script|iframe|object|embed|form|link|meta|base)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
      .replace(/<\s*(script|iframe|object|embed|form|link|meta|base)\b[^>]*\/?\s*>/gi, '')
      .replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
      .replace(/(href|src)\s*=\s*(['"])\s*javascript:[\s\S]*?\2/gi, '$1="#"');
    return `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: data:; media-src https:; style-src 'unsafe-inline'; font-src https:"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;min-height:100%;overflow:hidden;background:transparent}body{display:grid;place-items:center}</style></head><body>${cleaned}</body></html>`;
  };

  let checking = false;
  let checkedUserId = null;

  function buildDialog(name, item, next, isBirthday = false) {
    const dialog = document.createElement('dialog');
    dialog.id = 'riwaq-birthday-dialog';
    dialog.className = 'riwaq-birthday-dialog';
    dialog.setAttribute('aria-labelledby', 'riwaq-birthday-title');
    const card = document.createElement('section');
    card.className = 'riwaq-birthday-card';
    const isNewYear = item.effect === 'new-year-fireworks';
    if (isNewYear) card.classList.add('riwaq-new-year-card');
    card.dataset.effect = reduced ? 'none' : (item.effect || 'confetti');
    let stopScene = null;
    const title = document.createElement('h2');
    title.id = 'riwaq-birthday-title';
    const rawTitle = item.title || (isBirthday ? 'عيد ميلاد سعيد!' : 'تهانينا!');
    title.textContent = rawTitle.replaceAll('{name}', name || 'صديق رِواق');
    const message = document.createElement('p');
    message.textContent = (item.body || (isBirthday ? 'نتمنى لك عاماً مليئاً بالنجاح والفرح والإنجازات.' : 'أطيب التهاني من أسرة رِواق.')).replaceAll('{name}', name || 'صديق رِواق');
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'button-2';
    close.textContent = 'متابعة الدراسة';
    const finish = () => {
      if (dialog.open) dialog.close();
      stopScene?.();
      dialog.remove();
      document.body.classList.remove('riwaq-celebration-open');
      next?.();
    };
    close.addEventListener('click', finish);

    if (isNewYear) {
      const canvas = document.createElement('canvas');
      canvas.className = 'riwaq-new-year-scene';
      canvas.setAttribute('aria-hidden', 'true');
      card.append(canvas);
      title.classList.add('riwaq-celebration-sr-only');
      card.append(title);
      const caption = document.createElement('p');
      caption.className = 'riwaq-new-year-caption';
      caption.textContent = message.textContent || `كل عام وأنت بخير يا ${name}`;
      card.append(caption);
      if (!reduced && window.RiwaqNewYearScene?.mount)
        stopScene = window.RiwaqNewYearScene.mount(canvas, name);
    } else {
      const mark = document.createElement('div');
      mark.className = 'riwaq-birthday-mark';
      mark.textContent = '🎂';
      mark.setAttribute('aria-hidden', 'true');
      const effects = document.createElement('div');
      effects.className = 'riwaq-birthday-effects';
      effects.setAttribute('aria-hidden', 'true');
      if (!reduced && card.dataset.effect !== 'none') {
        const glyph = card.dataset.effect === 'balloons' ? ['🎈','🎈','🎈','🎈','🎈','🎈'] : card.dataset.effect === 'stars' ? ['✨','🎂','✨','🎈','✨','🎂'] : card.dataset.effect === 'fireworks' ? ['🎉','🎊','🎂','🎉','🎊','🎂'] : ['🎂','🎈','🎉','🎂','🎈','🎉','🎂','🎈'];
        glyph.forEach((symbol, index) => {
          const bit = document.createElement('i');
          bit.textContent = symbol;
          bit.style.setProperty('--i', String(index));
          effects.append(bit);
        });
      }
      card.append(effects, mark, title, message);
    }
    if (item.media_url && validUrl(item.media_url)) {
      const image = document.createElement('img');
      image.src = validUrl(item.media_url); image.alt = 'صورة المناسبة'; image.loading = 'lazy'; image.className = 'riwaq-celebration-image';
      card.append(image);
    }
    if (item.video_url && validUrl(item.video_url)) {
      const video = document.createElement('video');
      video.src = validUrl(item.video_url); video.controls = true; video.playsInline = true; video.preload = 'metadata'; video.className = 'riwaq-celebration-video';
      card.append(video);
    }
    if (item.custom_html) {
      const frame = document.createElement('iframe');
      frame.className = 'riwaq-celebration-custom'; frame.title = 'حركة احتفالية'; frame.setAttribute('sandbox', ''); frame.srcdoc = safeCustomHtml(item.custom_html);
      card.append(frame);
    }
    if (item.link_url && validUrl(item.link_url)) {
      const link = document.createElement('a');
      link.href = validUrl(item.link_url); link.target = '_blank'; link.rel = 'noopener noreferrer'; link.className = 'button'; link.textContent = item.link_label || 'عرض التفاصيل';
      card.append(link);
    }
    card.append(close);
    dialog.append(card);
    document.body.append(dialog);
    dialog.addEventListener('click', (event) => { if (event.target === dialog) finish(); });
    dialog.addEventListener('cancel', (event) => { event.preventDefault(); finish(); });
    document.body.classList.add('riwaq-celebration-open');
    dialog.showModal();
  }

  function inAudience(row, profile) {
    return (!row.university_id || row.university_id === profile.university_id) &&
      (!row.department_id || row.department_id === profile.academic_department_id) &&
      (!row.stage_id || row.stage_id === profile.academic_stage_id) &&
      (!row.shift || row.shift === profile.study_shift) &&
      (!row.group_code || row.group_code === profile.group_code);
  }

  function addAllDayReminder(name, item, isBirthday) {
    if (document.getElementById(`riwaq-all-day-${item.id}`)) return;
    const button = document.createElement('button'); button.type = 'button'; button.id = `riwaq-all-day-${item.id}`; button.className = 'riwaq-all-day-reminder';
    button.textContent = isBirthday ? `🎂 تهنئة عيد ميلاد ${name}` : `🎉 ${String(item.title || 'تهنئة اليوم').replaceAll('{name}', name)}`;
    button.addEventListener('click', () => { button.remove(); buildDialog(name, item, () => addAllDayReminder(name, item, isBirthday), isBirthday); });
    document.body.append(button);
  }

  async function claimTotalView(item, userId) {
    const limit = item._frequency === 'twice_total' ? 2 : 1;
    try {
      const result = await db.rpc('riwaq_claim_celebration_view_v133', {
        p_celebration_id: item.id,
        p_max_views: limit,
        p_period_key: item._birthday ? today.slice(0, 4) : 'global',
      });
      if (!result.error) return result.data === true;
      window.RiwaqDebug?.warn('Celebration view counter unavailable; using this device only.', result.error);
    } catch (error) {
      window.RiwaqDebug?.warn('Celebration view counter unavailable; using this device only.', error);
    }
    const period = item._birthday ? today.slice(0, 4) : 'global';
    const key = `riwaq-celebration-total:${userId}:${item.id}:${period}`;
    let count = 0;
    try { count = Number(localStorage.getItem(key) || 0) || 0; } catch {}
    if (count >= limit) return false;
    try { localStorage.setItem(key, String(count + 1)); } catch {}
    return true;
  }

  async function check() {
    if (checking) return;
    checking = true;
    try {
      const { data: auth } = await db.auth.getUser();
      const user = auth?.user;
      if (!user || user.is_anonymous || checkedUserId === user.id) return;
      const { data: profile, error } = await db.from('profiles')
        .select('display_name,username,birth_date,role,university_id,academic_department_id,academic_stage_id,study_shift,group_code')
        .eq('id', user.id).maybeSingle();
      if (error || !profile) return;
      const { data: celebrations, error: celebrationsError } = await db.from('riwaq_celebrations')
        .select('id,trigger_type,title,body,effect,custom_html,media_url,video_url,link_url,link_label,starts_at,ends_at,audience,target_user_id,display_frequency,created_at,updated_at')
        .eq('active', true);
      if (celebrationsError) return;
      checkedUserId = user.id;
      const rows = celebrations || [];
      const visibleToProfile = (row) => (!row.target_user_id || row.target_user_id === user.id) && (!row.audience || row.audience === 'all' || (row.audience === 'students' && profile.role === 'student'));
      const queue = [];
      const birthday = String(profile.birth_date || '').slice(5, 10);
      if (birthday && birthday === today.slice(5, 10)) {
        const birthdayTemplates = rows.filter((row) => row.trigger_type === 'birthday' && visibleToProfile(row)).sort((a,b) => Date.parse(b.updated_at || b.created_at || 0) - Date.parse(a.updated_at || a.created_at || 0));
        const birthdayTemplate = birthdayTemplates.find(row => row.target_user_id === user.id) || birthdayTemplates.find(row => !row.target_user_id);
        const frequency = birthdayTemplate?.display_frequency || 'once_daily';
        const key = `riwaq-birthday-shown:${user.id}:${birthdayTemplate?.id || 'default'}:${today}`;
        if (birthdayTemplate && (frequency === 'every_visit' || frequency === 'once_total' || frequency === 'twice_total' || !localStorage.getItem(key))) {
          queue.push({ ...birthdayTemplate, title: birthdayTemplate.title || 'عيد ميلاد سعيد يا {name}!', body: birthdayTemplate.body || 'نتمنى لك عاماً مليئاً بالنجاح والفرح والإنجازات.', _key: key, _frequency: frequency, _birthday: true });
        }
        if (birthdayTemplate && frequency === 'all_day' && localStorage.getItem(key)) addAllDayReminder(profile.display_name || profile.username || 'تهنئة اليوم', birthdayTemplate, true);
      }
      const now = Date.now();
      for (const row of rows.filter((item) => item.trigger_type === 'seasonal' && visibleToProfile(item))) {
        if (row.starts_at && Date.parse(row.starts_at) > now) continue;
        if (row.ends_at && Date.parse(row.ends_at) <= now) continue;
        const frequency = row.display_frequency || 'once_daily';
        const key = `riwaq-celebration-shown:${user.id}:${row.id}:${today}`;
        if (!['every_visit', 'once_total', 'twice_total'].includes(frequency) && localStorage.getItem(key)) { if (frequency === 'all_day') addAllDayReminder(profile.display_name || profile.username || 'تهنئة اليوم', row, false); continue; }
        queue.push({ ...row, _key: key, _frequency: frequency });
      }
      const displayName = profile.display_name || profile.full_name || profile.username || user.user_metadata?.display_name || user.user_metadata?.full_name || user.email?.split('@')[0] || 'صديق رِواق';
      const showNext = async (index) => {
        if (index >= queue.length) return;
        const item = queue[index];
        if (['once_total', 'twice_total'].includes(item._frequency)) {
          const allowed = await claimTotalView(item, user.id);
          if (!allowed) return showNext(index + 1);
        } else if (item._frequency !== 'every_visit') {
          localStorage.setItem(item._key, '1');
        }
        const greetingName = item.effect === 'new-year-fireworks' && profile.username
          ? '@' + profile.username
          : displayName;
        buildDialog(greetingName, item, () => {
          if (item._frequency === 'all_day') addAllDayReminder(displayName, item, item._birthday === true);
          void showNext(index + 1);
        }, item._birthday === true);
      };
      void showNext(0);
    } catch (error) { window.RiwaqDebug?.warn('Birthday / seasonal celebration unavailable', error); }
    finally { checking = false; }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', check, { once: true });
  else check();
  window.addEventListener('riwaq:profile-ready', check);
})();
