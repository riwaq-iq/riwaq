/* طبقات الخلفية والتمرير وحركة ظهور الأقسام. */
(() => {
  'use strict';

  const script = new URL(document.currentScript?.src || 'assets/js/riwaq-bg.js', location.href);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const assets = new Map();
  let lenis = null;
  let scrollFrame = 0;
  let progressFrame = 0;
  let revealObserver = null;
  let contentObserver = null;
  let scanTimer = 0;
  const seen = new WeakSet();

  function asset(path) {
    const url = new URL('../' + path, script);
    url.search = script.search;
    return url.href;
  }

  function load(path) {
    if (!assets.has(path)) {
      assets.set(path, new Promise((resolve) => {
        const element = document.createElement('script');
        element.src = asset(path);
        element.onload = () => resolve(true);
        element.onerror = () => {
          assets.delete(path);
          element.remove();
          resolve(false);
        };
        document.body.append(element);
      }));
    }
    return assets.get(path);
  }

  function stylesheet(path) {
    const href = asset(path);
    if (document.querySelector('link[href="' + href + '"]')) return;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    document.head.append(link);
  }

  function layer(id, html = '') {
    const element = document.createElement('div');
    element.id = id;
    element.setAttribute('aria-hidden', 'true');
    element.innerHTML = html;
    return element;
  }

  document.body.prepend(
    layer('rq-aurora', '<i></i><i></i><i></i>'),
    layer('rq-aurora-gl'),
    layer('rq-veil'),
  );
  const bar = layer('rq-progress');
  document.body.append(bar);
  load('js/rq-bg-switcher.js');

  function updateProgress() {
    progressFrame = 0;
    const range = document.documentElement.scrollHeight - innerHeight;
    const amount = range > 0 ? Math.min(1, Math.max(0, scrollY / range)) : 0;
    bar.style.transform = 'scaleX(' + amount + ')';
  }
  function queueProgress() {
    if (!progressFrame) progressFrame = requestAnimationFrame(updateProgress);
  }
  addEventListener('scroll', queueProgress, { passive: true });
  addEventListener('resize', queueProgress, { passive: true });
  if ('ResizeObserver' in window) new ResizeObserver(queueProgress).observe(document.body);
  updateProgress();

  function scrollTick(time) {
    scrollFrame = 0;
    if (!lenis || document.hidden || reduced.matches) return;
    lenis.raf(time);
    scrollFrame = requestAnimationFrame(scrollTick);
  }

  function resumeScroll() {
    cancelAnimationFrame(scrollFrame);
    scrollFrame = 0;
    if (lenis && !document.hidden && !reduced.matches) {
      scrollFrame = requestAnimationFrame(scrollTick);
    }
  }

  function stopReveals() {
    clearTimeout(scanTimer);
    revealObserver?.disconnect();
    contentObserver?.disconnect();
    revealObserver = contentObserver = null;
    for (const element of document.querySelectorAll('.rq-pre,.rq-in')) {
      element.classList.remove('rq-pre', 'rq-in');
    }
  }

  function startReveals() {
    if (revealObserver || !('IntersectionObserver' in window)) return;
    const selector = '.home-section:not(.hero),.schedule-public-card,.event-matrix-card,.v26-home-card,.rv46-grid>*,.group-choice,.section-heading';
    revealObserver = new IntersectionObserver((entries) => {
      let order = 0;
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const element = entry.target;
        revealObserver?.unobserve(element);
        setTimeout(() => {
          if (!reduced.matches) element.classList.add('rq-in');
          setTimeout(() => element.classList.remove('rq-pre', 'rq-in'), 900);
        }, order++ * 80);
      }
    }, { rootMargin: '0px 0px -10% 0px' });
    function scan() {
      document.querySelectorAll(selector).forEach((element) => {
        if (seen.has(element) || element.closest('.hero')) return;
        seen.add(element);
        element.classList.add('rq-pre');
        revealObserver.observe(element);
      });
    }
    scan();
    contentObserver = new MutationObserver(() => {
      clearTimeout(scanTimer);
      scanTimer = setTimeout(scan, 160);
    });
    contentObserver.observe(document.querySelector('main') || document.body, {
      childList: true, subtree: true,
    });
  }

  async function syncMotion() {
    if (reduced.matches) {
      lenis?.destroy();
      lenis = null;
      resumeScroll();
      stopReveals();
      return;
    }
    if (/reader/i.test(location.pathname)) return;
    stylesheet('css/riwaq-bits.css');
    load('js/riwaq-bits.js');
    startReveals();
    if (/reader/i.test(location.pathname)) return;
    await load('vendor/lenis/lenis.min.js');
    if (reduced.matches || lenis || !window.Lenis) return;
    lenis = new window.Lenis({
      lerp: 0.09,
      smoothWheel: true,
      prevent: (element) => Boolean(element.closest?.(
        'dialog,[role=dialog],[aria-modal=true],textarea,select,[data-lenis-prevent]',
      )),
    });
    resumeScroll();
  }

  document.addEventListener('visibilitychange', resumeScroll);
  addEventListener('pageshow', resumeScroll);
  reduced.addEventListener('change', syncMotion);
  syncMotion();
})();
