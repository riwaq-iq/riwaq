(() => {
  'use strict';
  document.getElementById('reader-share')?.addEventListener('click', async () => {
    const data = {
      title: document.getElementById('reader-title')?.textContent || 'ملزمة في رِواق',
      url: location.href,
    };
    try {
      if (navigator.share) await navigator.share(data);
      else if (navigator.clipboard) {
        await navigator.clipboard.writeText(location.href);
        alert('تم نسخ رابط الملزمة.');
      } else prompt('انسخ رابط الملزمة:', location.href);
    } catch (e) {
      if (e.name !== 'AbortError') alert('تعذر مشاركة الرابط؛ يمكنك نسخه من شريط العنوان.');
    }
  });
})();
