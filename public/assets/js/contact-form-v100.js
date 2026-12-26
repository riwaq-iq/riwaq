/* رِواق v103 — نموذج تواصل متوافق مع GitHub Pages وخيار بريد مجاني. */
(() => {
  const form = document.getElementById('riwaq-contact-form');
  if (!form) return;
  const status = document.getElementById('riwaq-contact-status');
  let busy = false;
  const setStatus = (message, error = false) => {
    status.textContent = message;
    status.dataset.state = error ? 'error' : 'ok';
  };
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (busy) return;
    const button = form.querySelector('button[type="submit"]');
    const values = Object.fromEntries(new FormData(form).entries());
    if (String(values.website || '').trim()) {
      form.reset(); setStatus('تم استلام رسالتك.'); return;
    }
    const name = String(values.name || '').trim();
    const email = String(values.email || '').trim();
    const phone = String(values.phone || '').trim();
    const message = String(values.message || '').trim();
    if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setStatus('تحقق من الاسم والبريد الإلكتروني.', true); return;
    }
    if (!/^\+?[0-9][0-9\s().-]{7,19}$/.test(phone)) {
      setStatus('أدخل رقم هاتف صحيحاً مع رمز الدولة إن أمكن.', true); return;
    }
    if (message.length < 10) { setStatus('اكتب رسالة لا تقل عن 10 أحرف.', true); return; }
    busy = true; button.disabled = true; button.textContent = 'جارٍ إرسال الرسالة…'; setStatus('');
    let emailSent = false, inboxSaved = false;
    try {
      const accessKey = String(window.PORTAL_CONFIG?.WEB3FORMS_ACCESS_KEY || '').trim();
      if (accessKey) {
        const mail = new FormData();
        mail.append('access_key', accessKey);
        mail.append('name', name);
        mail.append('email', email);
        mail.append('phone', phone);
        // Web3Forms uses the submitted email field as Reply-To by default.
        mail.append('subject', `[رواق / ${String(values.category || 'استفسار')}] ${String(values.subject || 'رسالة تواصل')}`);
        mail.append('message', `الاسم: ${name}\nالبريد: ${email}\nالهاتف: ${phone}\nالنوع: ${String(values.category || 'استفسار')}\n\n${message}`);
        mail.append('botcheck', '');
        const response = await fetch('https://api.web3forms.com/submit', { method: 'POST', body: mail });
        const result = await response.json().catch(() => ({}));
        emailSent = response.ok && result.success === true;
        if (!emailSent) window.RiwaqDebug?.warn('Web3Forms notification failed', result);
      }
      try {
        const db = window.RiwaqDb?.get?.();
        if (db) {
          const { data, error } = await db.functions.invoke('riwaq-contact', { body: values });
          inboxSaved = !error && data?.ok === true && data?.saved === true;
          emailSent = emailSent || Boolean(data?.email_notified);
          if (error) window.RiwaqDebug?.warn('Riwaq contact inbox unavailable', error);
        }
      } catch (saveError) { window.RiwaqDebug?.warn('Riwaq inbox save failed', saveError); }
      if (emailSent || inboxSaved) {
        form.reset();
        if (emailSent && inboxSaved) setStatus('وصلت رسالتك إلى بريد رِواق وحُفظت أيضاً في مركز المساعدة. شكراً لتواصلك.');
        else if (emailSent) setStatus('تم إرسال رسالتك إلى بريد رِواق.');
        else setStatus('تم حفظ رسالتك في صندوق رسائل رِواق. لإرسال نسخة إلى البريد، أضف مفتاح Web3Forms المجاني إلى config.js.');
      } else {
        setStatus(accessKey ? 'تعذّر إرسال الرسالة. تحقق من مفتاح Web3Forms وحاول مجدداً.' : 'تعذّر إرسال الرسالة أو حفظها. أضف مفتاح Web3Forms المجاني أو تحقق من خدمة Supabase.', true);
      }
    } catch (error) {
      window.RiwaqDebug?.warn('Contact form failed', error);
      setStatus('تعذّر إرسال الرسالة حالياً. تحقق من الاتصال ومفتاح Web3Forms وحاول مجدداً.', true);
    } finally {
      busy = false; button.disabled = false; button.textContent = 'إرسال الرسالة';
    }
  });
})();
