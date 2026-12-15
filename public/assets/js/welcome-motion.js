/* رِواق — حركة صفحة الترحيب (GSAP). تعمل فقط عند ظهور الترحيب، وتحترم «تقليل الحركة». */
(() => {
  const g = window.gsap, root = document.getElementById('riwaq-welcome');
  if (!g || !root || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const $ = (s) => root.querySelector(s), $$ = (s) => [...root.querySelectorAll(s)];
  let started = false;

  function words(el) {            // تقسيم على مستوى الكلمات فقط (تقسيم الحروف يكسر اتصال الحروف العربية)
    if (!el || el.dataset.split) return [];
    el.dataset.split = '1';
    const out = [];
    [...el.childNodes].forEach((n) => {
      if (n.nodeType === 3) {
        const frag = document.createDocumentFragment();
        n.textContent.split(/(\s+)/).forEach((w) => {
          if (!w.trim()) { frag.append(w); return; }
          const s = document.createElement('span'); s.className = 'wm-word'; s.style.display = 'inline-block'; s.textContent = w; frag.append(s); out.push(s);
        });
        n.replaceWith(frag);
      } else if (n.nodeType === 1) { n.style.display = 'inline-block'; out.push(n); }
    });
    return out;
  }

  function chips(host) {
    const defs = [
      ['calendar', '8%', '18%'], ['book-open', '86%', '10%'], ['file-text', '-2%', '62%'], ['graduation-cap', '92%', '58%'], ['bell', '48%', '-6%']
    ];
    return defs.map(([icon, x, y]) => {
      const c = document.createElement('span');
      c.className = 'welcome-chip'; c.setAttribute('aria-hidden', 'true');
      c.style.insetInlineStart = x; c.style.top = y;
      c.innerHTML = `<svg class="menu-icon"><use href="icons/lucide.svg#${icon}"></use></svg>`;
      host.append(c); return c;
    });
  }

  function start() {
    if (started || root.hidden) return;
    started = true;
    const ill = $('.welcome-illustration'), book = $('.welcome-book');
    const title = words($('#welcome-title')), desc = words($('#welcome-description'));
    const cs = ill ? chips(ill) : [];
    const lines = $$('.welcome-book path[stroke-width="4"]');
    lines.forEach((p) => { const L = p.getTotalLength?.() || 120; p.style.strokeDasharray = L; p.style.strokeDashoffset = L; });

    const tl = g.timeline({ defaults: { ease: 'power3.out' } });
    tl.from(['.welcome-glow-one', '.welcome-glow-two'].map($), { scale: .6, autoAlpha: 0, duration: 1.6, stagger: .2 }, 0)
      .from(book, { y: 40, scale: .86, autoAlpha: 0, rotate: -4, duration: 1.1, ease: 'back.out(1.6)' }, .1)
      .to(lines, { strokeDashoffset: 0, duration: 1.1, stagger: .12, ease: 'power2.inOut' }, .5)
      .from(cs, { scale: 0, autoAlpha: 0, duration: .7, stagger: .1, ease: 'back.out(2)' }, .7)
      .from($('.riwaq-welcome-eyebrow'), { y: 16, autoAlpha: 0, duration: .6 }, .6)
      .from(title, { y: 28, autoAlpha: 0, filter: 'blur(8px)', duration: .8, stagger: .09 }, .75)
      .from(desc, { y: 14, autoAlpha: 0, duration: .5, stagger: .025 }, 1.05)
      .from($('.welcome-primary'), { y: 22, autoAlpha: 0, scale: .94, duration: .7, ease: 'back.out(1.8)' }, 1.4)
      .from($('.welcome-theme-switch'), { y: -14, autoAlpha: 0, duration: .6 }, 1.5);

    // حركة مستمرة هادئة
    g.to(book, { y: -9, duration: 2.6, ease: 'sine.inOut', yoyo: true, repeat: -1, delay: 1.5 });
    g.to('.welcome-ring-one', { rotate: 360, duration: 46, ease: 'none', repeat: -1, transformOrigin: '50% 50%' });
    g.to('.welcome-ring-two', { rotate: -360, duration: 64, ease: 'none', repeat: -1, transformOrigin: '50% 50%' });
    g.to(['.welcome-spark-a', '.welcome-spark-b'].map($), { scale: 1.5, autoAlpha: .35, duration: 1.4, ease: 'sine.inOut', yoyo: true, repeat: -1, stagger: .7 });
    g.to($('.welcome-glow-one'), { x: 50, y: 30, duration: 9, ease: 'sine.inOut', yoyo: true, repeat: -1 });
    g.to($('.welcome-glow-two'), { x: -40, y: -34, duration: 11, ease: 'sine.inOut', yoyo: true, repeat: -1 });
    cs.forEach((c, i) => g.to(c, { y: (i % 2 ? 10 : -10), rotate: (i % 2 ? 5 : -5), duration: 2.2 + i * .35, ease: 'sine.inOut', yoyo: true, repeat: -1, delay: 1.2 + i * .2 }));
    g.to($('.welcome-primary'), { boxShadow: '0 0 0 10px rgba(139,124,199,.18), 0 16px 40px -10px rgba(139,124,199,.55)', duration: 1.5, ease: 'sine.inOut', yoyo: true, repeat: -1, delay: 2.2 });

    // تفاعل خفيف مع حركة المؤشر (للحاسوب فقط)
    if (ill && matchMedia('(pointer:fine)').matches) {
      const qx = g.quickTo(ill, 'x', { duration: .8, ease: 'power3' }), qy = g.quickTo(ill, 'y', { duration: .8, ease: 'power3' });
      root.addEventListener('pointermove', (e) => { qx((e.clientX / innerWidth - .5) * 18); qy((e.clientY / innerHeight - .5) * 12); });
    }
  }
  new MutationObserver(start).observe(root, { attributes: true, attributeFilter: ['hidden'] });
  start();
})();
