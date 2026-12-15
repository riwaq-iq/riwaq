(() => {
  'use strict';
  const host = document.getElementById('notes-list');
  if (!host) return;
  const db = window.RiwaqDb.get();
  if (!db) return;
  function enhance() {
    for (const row of host.querySelectorAll('.note-row:not([data-rv46-checked])')) {
      row.dataset.rv46Checked = '1';
      const id = row.querySelector('[data-open]')?.dataset.open;
      if (!id) continue;
      const buttons = row.querySelector('.note-actions');
      if (!buttons) continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'note-action';
      btn.textContent = '☆ تقييم';
      btn.onclick = async () => {
        const auth = await db.auth.getUser();
        if (!auth.data?.user) {
          alert('التقييم يتطلب تسجيل الدخول.');
          return;
        }
        const rating = prompt('قيّم الملزمة من 1 إلى 5 نجوم:', '5');
        if (rating === null) return;
        const stars = Number(rating);
        if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
          alert('اختر رقمًا من 1 إلى 5.');
          return;
        }
        const comment = prompt('ملاحظة اختيارية على الملزمة:', '');
        if (comment === null) return;
        const r = await db
          .from('riwaq_note_feedback')
          .upsert(
            {
              note_id: id,
              user_id: auth.data.user.id,
              stars,
              message: comment.slice(0, 1000),
              kind: 'rating',
            },
            { onConflict: 'note_id,user_id,kind' },
          );
        alert(r.error ? 'تعذر حفظ التقييم: ' + r.error.message : 'تم حفظ تقييمك. شكرًا لك.');
      };
      buttons.append(btn);
    }
  }
  new MutationObserver(enhance).observe(host, { childList: true });
  enhance();
})();
