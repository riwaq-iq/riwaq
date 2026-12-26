(() => {
  const form = document.getElementById('riwaq-contact-form');
  if (!form) return;
  const status = document.getElementById('riwaq-contact-status');
  const widget = document.getElementById('riwaq-turnstile');
  const siteKey = String(window.PORTAL_CONFIG?.TURNSTILE_SITE_KEY || '').trim();
  let token = '';
  let widgetId = null;
  let loading = false;
  function setStatus(message, error = false) {
    status.textContent = message;
    status.dataset.state = error ? 'error' : 'ok';
  }
  function loadTurnstile() {
    if (!siteKey) {
      setStatus('لم يتم إعداد التحقق الأمني للنموذج بعد. يرجى المحاولة لاحقاً.', true);
      return;
    }
    if (window.turnstile) { render(); return; }
    if (loading) return;
    loading = true;
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.onload = render;
    script.onerror = () => setStatus('تعذّر تحميل التحقق الأمني. تحقق من الاتصال ثم أعد المحاولة.', true);
    document.head.append(script);
  }
  function render() {
    if (!window.turnstile || widgetId !== null) return;
    widgetId = window.turnstile.render(widget, {
      sitekey: siteKey,
      theme: document.documentElement.dataset.theme === 'light' ? 'light' : 'dark',
      callback: value => { token = value; setStatus('اكتمل التحقق الأمني. يمكنك إرسال رسالتك.'); },
      'expired-callback': () => { token = ''; setStatus('انتهت صلاحية التحقق. أعد التحقق قبل الإرسال.', true); },
      'error-callback': () => { token = ''; setStatus('تعذّر إكمال التحقق الأمني. حاول مجدداً.', true); }
    });
  }
  loadTurnstile();
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    const values = Object.fromEntries(new FormData(form).entries());
    if (String(values.website || '').trim()) return;
    if (!token) { setStatus('أكمل خطوة التحقق الأمني أولاً.', true); return; }
    values.turnstileToken = token;
    button.disabled = true;
    button.textContent = 'جارٍ الإرسال…';
    setStatus('');
    try {
      const db = window.RiwaqDb?.get?.();
      if (!db) throw new Error('الاتصال بالخدمة غير متاح حالياً.');
      const { error } = await db.functions.invoke('riwaq-contact', { body: values });
      if (error) throw error;
      form.reset();
      token = '';
      if (window.turnstile && widgetId !== null) window.turnstile.reset(widgetId);
      setStatus('تم استلام رسالتك بنجاح. شكراً لتواصلك مع رِواق.');
    } catch (error) {
      token = '';
      if (window.turnstile && widgetId !== null) window.turnstile.reset(widgetId);
      setStatus('تعذر إرسال الرسالة الآن. تحقق من الإعدادات أو حاول لاحقاً.', true);
      window.RiwaqDebug?.warn('Contact form failed', error);
    } finally { button.disabled = false; button.textContent = 'إرسال الرسالة'; }
  });
})();
