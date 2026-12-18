/* رِواق — مقياس قوة كلمة المرور (للحقول الجديدة فقط: autocomplete="new-password"). بدون مكتبات. */
(() => {
  const LEVELS = ['ضعيفة جداً', 'ضعيفة', 'مقبولة', 'جيدة', 'قوية'];
  const COMMON = /^(12345678|123456789|1234567890|password|qwerty|iloveyou|11111111|00000000|riwaq|رواق)/i;
  function score(v) {
    if (!v) return -1;
    let s = 0;
    if (v.length >= 8) s++;
    if (v.length >= 12) s++;
    if (/[a-z\u0621-\u064A]/i.test(v) && /\d/.test(v)) s++;
    if (/[A-Z]/.test(v) && /[a-z]/.test(v) || /[^\w\s\u0621-\u064A]/.test(v)) s++;
    if (COMMON.test(v) || /^(.)\1+$/.test(v)) s = Math.min(s, 1);
    if (v.length < 8) s = Math.min(s, 0);
    return Math.max(0, Math.min(4, s));
  }
  function attach(input) {
    if (input.dataset.meter) return;
    input.dataset.meter = '1';
    const box = document.createElement('div');
    box.className = 'rq-meter'; box.setAttribute('aria-live', 'polite');
    box.innerHTML = '<span class="rq-meter-bars" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span class="rq-meter-text"></span>';
    (input.closest('label') || input).after(box);
    const bars = [...box.querySelectorAll('i')], text = box.querySelector('.rq-meter-text');
    const update = () => {
      const s = score(input.value);
      box.dataset.level = String(s);
      bars.forEach((b, i) => b.classList.toggle('on', s >= 0 && i < (s === 0 ? 1 : s)));
      text.textContent = s < 0 ? '٨ أحرف على الأقل' : 'قوة كلمة المرور: ' + LEVELS[s];
      box.hidden = false;
    };
    input.addEventListener('input', update); update();
  }
  const isCreatePassword = (input) => {
    if (input.autocomplete !== 'new-password') return false;
    const form = input.closest('form');
    const context = [form?.id, form?.getAttribute('data-mode'), form?.getAttribute('data-access-design'),
      input.id, input.name, input.closest('[data-auth-mode]')?.getAttribute('data-auth-mode')]
      .filter(Boolean).join(' ').toLowerCase();
    // Explicitly exclude login contexts even if a stale autocomplete attribute remains.
    if (/login|sign.?in|تسجيل.?الدخول/.test(context)) return false;
    return true;
  };
  const scan = () => document.querySelectorAll('input[type="password"]').forEach((i) => {
    if (isCreatePassword(i)) attach(i);
    else { const meter = i.parentElement?.querySelector(':scope + .rq-meter'); if (meter) meter.remove(); }
  });
  scan();
  // الحقول التي يبدّل autocomplete فيها حسب الوضع (تسجيل/دخول)
  new MutationObserver(scan).observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['autocomplete'] });
  document.addEventListener('DOMContentLoaded', scan);
})();
