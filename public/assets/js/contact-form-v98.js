(() => {
  const form = document.getElementById('riwaq-contact-form');
  if (!form) return;
  const status = document.getElementById('riwaq-contact-status');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    const values = Object.fromEntries(new FormData(form).entries());
    button.disabled = true; button.textContent = 'جارٍ الإرسال…'; status.textContent = '';
    try {
      const db = window.RiwaqDb?.get?.();
      if (!db) throw new Error('الاتصال بالخدمة غير متاح حالياً.');
      const { error } = await db.functions.invoke('riwaq-contact', { body: values });
      if (error) throw error;
      form.reset(); status.textContent = 'تم استلام رسالتك بنجاح. شكراً لتواصلك مع رِواق.';
    } catch (error) {
      status.textContent = 'تعذر إرسال الرسالة الآن. حاول لاحقاً أو استخدم وسيلة التواصل البديلة.';
      window.RiwaqDebug?.warn('Contact form failed', error);
    } finally { button.disabled = false; button.textContent = 'إرسال الرسالة'; }
  });
})();
