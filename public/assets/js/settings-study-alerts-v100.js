(() => {
  'use strict';
  const form = document.getElementById('study-alert-preferences-form');
  if (!form || !window.RiwaqCampus) return;
  const C = window.RiwaqCampus;
  const $ = (id) => document.getElementById(id);
  const key = 'riwaq-campus-personal-v68-notices-' + C.activeProfileKey();
  const fallback = { schedule: true, subjects: [], quietStart: '', quietEnd: '' };
  const status = (text) => { $('study-alert-preferences-status').textContent = text; };
  const read = () => {
    try { return { ...fallback, ...(JSON.parse(localStorage.getItem(key) || '{}')) }; }
    catch { return { ...fallback }; }
  };
  const saved = read();
  $('study-alert-weekly').checked = saved.schedule !== false;
  $('study-alert-quiet-start').value = saved.quietStart || '';
  $('study-alert-quiet-end').value = saved.quietEnd || '';
  const list = $('study-alert-subject-list');
  const subjects = C.snapshot().subjects || [];
  if (!subjects.length) list.innerHTML = '<p>لا توجد مواد محفوظة لمسارك حالياً.</p>';
  else subjects.forEach((subject) => {
    const label = document.createElement('label');
    label.className = 'study-alert-subject-option';
    const input = document.createElement('input');
    input.type = 'checkbox'; input.value = String(subject.id);
    input.checked = (saved.subjects || []).map(String).includes(String(subject.id));
    const text = document.createElement('span'); text.textContent = subject.name || 'مادة دراسية';
    label.append(input, text); list.append(label);
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const start = $('study-alert-quiet-start').value;
    const end = $('study-alert-quiet-end').value;
    if (Boolean(start) !== Boolean(end)) return status('حدد بداية ونهاية وقت الهدوء، أو اتركهما فارغين.');
    const next = {
      schedule: $('study-alert-weekly').checked,
      subjects: [...list.querySelectorAll('input:checked')].map((input) => input.value),
      quietStart: start, quietEnd: end
    };
    try {
      localStorage.setItem(key, JSON.stringify(next));
      const client = C.db();
      if (client && navigator.onLine) {
        const { data: { user } = {} } = await client.auth.getUser();
        if (user) {
          const { error } = await client.from('riwaq_study_alert_preferences').upsert({
            user_id: user.id, schedule: next.schedule, subjects: next.subjects,
            quiet_start: start || null, quiet_end: end || null
          }, { onConflict: 'user_id' });
          if (error) throw error;
          return status('تم حفظ تفضيلات تنبيهات الدراسة على حسابك.');
        }
      }
      status('حُفظت التفضيلات على هذا الجهاز. سجّل الدخول والاتصال بالإنترنت لمزامنتها.');
    } catch (error) {
      console.warn('Study alert preferences save failed', error);
      status('حُفظت التفضيلات محلياً، لكن تعذرت مزامنتها مع الحساب.');
    }
  });
})();
