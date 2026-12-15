(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const root = document.documentElement;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const motionFrames = new WeakMap();

  function animate(element, effect) {
    if (!element || reduce.matches) return;
    cancelAnimationFrame(motionFrames.get(element));
    delete element.dataset.riwaqMotion;
    const frame = requestAnimationFrame(() => {
      motionFrames.set(element, requestAnimationFrame(() => {
        motionFrames.delete(element);
        if (element.isConnected && !reduce.matches) element.dataset.riwaqMotion = effect;
      }));
    });
    motionFrames.set(element, frame);
  }

  function success(status) {
    if (!status) return;
    status.classList.remove('riwaq-motion-success');
    if (reduce.matches) status.classList.add('riwaq-motion-success');
    else requestAnimationFrame(() => status.classList.add('riwaq-motion-success'));
  }

  function observeStatus(id, successful) {
    const status = $(id);
    if (!status) return;
    const observer = new MutationObserver(() => {
      const message = status.textContent.trim().normalize('NFD').replace(/\p{M}/gu, '');
      if (successful.test(message)) success(status);
      else status.classList.remove('riwaq-motion-success');
    });
    observer.observe(status, { childList: true, subtree: true, characterData: true });
  }

  // المظهر والجرس وحالة المجموعة والبحث
  let previousTheme = root.dataset.theme;
  let themeTimer;
  document.addEventListener('riwaq:theme', () => {
    if (root.dataset.theme === previousTheme) return;
    previousTheme = root.dataset.theme;
    if (reduce.matches) return;
    root.dataset.riwaqThemeMotion = '';
    clearTimeout(themeTimer);
    themeTimer = setTimeout(() => delete root.dataset.riwaqThemeMotion, 330);
    for (const toggle of document.querySelectorAll('[data-theme-choice],[data-rv52-theme]'))
      animate(toggle, 'theme');
  });

  const bell = $('rv60-bell');
  if (bell) {
    const unread = () => Number(bell.getAttribute('aria-label')?.match(/\d+/)?.[0] || 0);
    let count = unread();
    new MutationObserver(() => {
      const nextCount = unread();
      if (nextCount > count) animate(bell, 'notice');
      count = nextCount;
    }).observe(bell, { attributeFilter: ['aria-label'] });
  }

  const groupChoices = $('student-group-choices');
  const groupSelect = $('student-group-select');
  groupChoices?.addEventListener('click', (event) => {
    const choice = event.target.closest('[data-student-group][aria-pressed="true"]');
    if (choice) animate(choice, 'group');
  });
  groupSelect?.addEventListener('change', () => {
    animate(groupChoices?.querySelector('[aria-pressed="true"]'), 'group');
    animate(groupSelect, 'group');
  });

  const search = $('global-search');
  const subjectResults = $('subjects');
  let searchTimer;
  if (search && subjectResults) {
    function animateSearch() {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => animate(subjectResults, 'results'), 90);
    }
    search.addEventListener('input', animateSearch);
    $('search-all-courses')?.addEventListener('change', animateSearch);
    $('clear-search')?.addEventListener('click', animateSearch);
    $('reset-search')?.addEventListener('click', animateSearch);
  }

  // انتهاء التحويل والحفظ والتفويض
  const pdfDialog = $('image-pdf-dialog');
  if (pdfDialog) {
    document.addEventListener('riwaq:pdf-ready', () => {
      const download = $('image-pdf-download');
      const status = $('image-pdf-message');
      if (!download || !status) return;
      pdfDialog.querySelector('.riwaq-pdf-finish')?.remove();
      const mark = document.createElement('span');
      mark.className = 'riwaq-pdf-finish';
      mark.setAttribute('aria-hidden', 'true');
      for (const variant of ['first', 'second', 'file']) {
        const paper = document.createElement('span');
        paper.className = 'riwaq-pdf-paper';
        if (variant === 'file') paper.textContent = 'PDF';
        else paper.dataset.pdfSheet = variant;
        mark.append(paper);
      }
      status.prepend(mark);
    }, true);
    pdfDialog.addEventListener('change', () => pdfDialog.querySelector('.riwaq-pdf-finish')?.remove());
    pdfDialog.addEventListener('close', () => pdfDialog.querySelector('.riwaq-pdf-finish')?.remove());
  }

  observeStatus('rv56-grant-status', /^(حفظت الصلاحيات|حفظ التغيير)/);
  observeStatus('weekly-save-message', /^(تم حفظ جدول المجموعة|الجدول محفوظ بالفعل)/);
  observeStatus('exam-plan-message', /^(تم نشر|تم حفظ)/);
  observeStatus('campus-status', /^(رواق جاهز|انحفظت الملزمة|الحزمة جاهزة)/);

  // تبدأ حركة الكتاب داخل مجال العرض، وتُعاد عند العودة إليه.
  const book = document.querySelector('.book-motion[data-book-animation="float"]');
  if (!book) return;
  let inView = false;

  function updateBook() {
    const visible = inView && !document.hidden && !$('riwaq-entry-scene')?.open;
    book.classList.toggle('is-book-visible', visible);
  }

  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting && entry.intersectionRatio >= .25;
      updateBook();
    }, { threshold: .25 }).observe(book);
  } else {
    inView = true;
    updateBook();
  }

  document.addEventListener('visibilitychange', updateBook);
  document.addEventListener('riwaq:entry-finished', updateBook);
})();
