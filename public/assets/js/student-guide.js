(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const key = 'riwaq-guide-route-v67';
  const menu = $('tools-drawer');
  const tasksPage = Boolean($('guide-tasks-slot'));
  const preview = new URLSearchParams(location.search).has('preview');
  const template = $('student-guide-template');
  const steps = [
    ['مكتبة المواد', 'اختر الفصل الدراسي، ثم افتح المادة حتى تشوف ملازمها.'],
    ['جدول الامتحانات', 'هنا تشوف مواعيد الامتحانات المنشورة لمجموعتك.'],
    ['مهامي الشخصية', 'اضغط «مهامي الشخصية» من القائمة حتى نروح لصفحة المهام.'],
    ['أدوات رِواق', 'تلقى أدواتك بالقائمة، ومنها تحويل الصور إلى PDF.'],
    ['جهّز رِواق للدوام', 'احفظ الجدول والملفات التي تحتاجها قبل ما يضعف اتصالك بالإنترنت.'],
    ['ثبّت رِواق كتطبيق', 'اضغط «تثبيت رِواق كتطبيق» واتبع الخطوات اللي يعرضها جهازك.'],
  ];

  function queue(route) {
    try {
      sessionStorage.setItem(key, JSON.stringify({ route, until:Date.now()+10*60*1000 }));
    } catch {}
  }

  function take() {
    try {
      const item = JSON.parse(sessionStorage.getItem(key) || 'null');
      sessionStorage.removeItem(key);
      return item?.until > Date.now() ? item.route : null;
    } catch { return null; }
  }

  window.RiwaqGuide = { queue };
  if (!template || preview) {
    if (preview && $('drawer-guide-open')) $('drawer-guide-open').hidden = true;
    return;
  }

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const exams = $('student-exams-card');
  const schedule = $('student-schedule-section');
  const taskLink = menu?.querySelector('a[href="student-tools.html"]');
  const newTask = document.querySelector('[data-task-new]');
  let guide = null;
  let step = 0;
  let target = null;
  let examsObserver;
  let emptyExams;
  let scrollFrame = 0;

  function scrollToTarget(element) {
    cancelAnimationFrame(scrollFrame);
    const drawer = element.closest('#tools-drawer');
    const scroller = drawer || document.scrollingElement;
    const viewport = drawer ? drawer.getBoundingClientRect() : { top: 0, height: innerHeight };
    const rect = element.getBoundingClientRect();
    const start = scroller.scrollTop;
    const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    const end = Math.max(0, Math.min(max, start + rect.top - viewport.top -
      Math.max(24, (viewport.height - rect.height) * 0.32)));
    if (reduced.matches || Math.abs(end - start) < 2) {
      scroller.scrollTo({ top: end, behavior: 'instant' });
      return;
    }
    const duration = Math.min(1050, 640 + Math.abs(end - start) / 2);
    const started = performance.now();
    function frame(now) {
      const p = Math.min((now - started) / duration, 1);
      scroller.scrollTo({ top: start + (end - start) * (p * p * (3 - 2 * p)), behavior: 'instant' });
      if (p < 1) scrollFrame = requestAnimationFrame(frame);
    }
    scrollFrame = requestAnimationFrame(frame);
  }

  function highlight(element, scroll = true) {
    if (!element) return;
    target?.classList.remove('guide-highlight');
    target = element;
    element.classList.add('guide-highlight');
    if (scroll) scrollToTarget(element);
  }

  function focusExams() {
    if (!guide || !schedule || !exams) return;
    const published = !schedule.hidden && !exams.hidden;
    guide.querySelector('[data-guide-description]').textContent = published
      ? steps[1][1] : 'يظهر جدول امتحانات مجموعتك هنا عند نشر المواعيد.';
    if (published) {
      emptyExams?.remove();
      highlight(exams);
      return;
    }
    if (!emptyExams) {
      emptyExams = document.createElement('section');
      emptyExams.className = 'schedule-public-card guide-exams-empty';
      const title = document.createElement('h3');
      title.textContent = 'جدول الامتحانات';
      emptyExams.append(title);
    }
    schedule.before(emptyExams);
    highlight(emptyExams);
  }

  function clearFocus() {
    cancelAnimationFrame(scrollFrame);
    target?.classList.remove('guide-highlight');
    target = null;
    examsObserver?.disconnect();
    emptyExams?.remove();
  }

  function finish() {
    if (!guide) return;
    guide.remove();
    guide = null;
    clearFocus();
    if (menu?.open) menu.close();
  }

  function notificationTip() {
    const tip = document.createElement('dialog');
    tip.className = 'entry-welcome riwaq-guide-notifications';
    tip.setAttribute('aria-labelledby','guide-notifications-title');
    tip.innerHTML = `
      <div class="entry-welcome-mark" aria-hidden="true">
        <svg viewBox="0 0 24 24"><use href="icons/lucide.svg#bell"></use></svg>
      </div>
      <p>خطوة 7 من 7</p>
      <h2 id="guide-notifications-title">خلي تنبيهات رِواق توصلك</h2>
      <p>فعّل إشعارات الهاتف من الإعدادات، واضغط «سماح» إذا طلب المتصفح إذنك. تقدر تختار هذا لاحقًا.</p>
      <div class="student-guide-actions">
        <a class="button button-primary" href="settings.html#notifications">إعدادات الإشعارات</a>
        <form method="dialog"><button class="button button-secondary" autofocus>لاحقًا</button></form>
      </div>`;
    document.body.append(tip);
    tip.addEventListener('close',() => tip.remove(),{once:true});
    tip.showModal();
  }

  async function paint() {
    clearFocus();
    const [title,description] = steps[step];
    guide.querySelector('[data-guide-step]').textContent = `خطوة ${step+1} من 7`;
    guide.querySelector('[data-guide-title]').textContent = title;
    guide.querySelector('[data-guide-description]').textContent = description;
    const next = guide.querySelector('[data-guide-next]');
    next.textContent = step===2 && !tasksPage ? 'افتح مهامي الشخصية' : 'التالي';

    if (step < 2 || tasksPage) {
      document.body.append(guide);
      if (step===0) highlight($('courses-section'));
      if (step===1) {
        focusExams();
        if (schedule && exams) {
          examsObserver = new MutationObserver(focusExams);
          for (const card of [schedule,exams])
            examsObserver.observe(card,{attributes:true,attributeFilter:['hidden']});
        }
      }
      if (tasksPage) {
        guide.querySelector('[data-guide-description]').textContent =
          'اضغط «إضافة مهمة»، اكتب عنوانها، وحدّد موعدها إذا تحتاج. بعدها اضغط «حفظ المهمة».';
        highlight(newTask);
      }
    } else if (menu) {
      $('guide-tools-slot').append(guide);
      if (!menu.open) {
        $('tools-menu-open').click();
        const expectedGuide = guide;
        const expectedStep = step;
        const slide = (menu.getAnimations?.() || []).find((animation) => animation.animationName === 'riwaq-drawer-in');
        if (slide && !reduced.matches) {
          next.disabled = true;
          await slide.finished.catch(() => {});
          next.disabled = false;
        }
        if (guide !== expectedGuide || step !== expectedStep || !menu.open) return;
      }
      if (step===2) highlight(taskLink);
      if (step===3) highlight($('image-pdf-open'));
      if (step===4) highlight(menu.querySelector('a[href="study-campus.html#offline"]'));
      if (step===5) {
        const install = $('drawer-install-app');
        if (install?.hidden)
          guide.querySelector('[data-guide-description]').textContent =
            'رِواق مفتوح الآن كتطبيق على جهازك. اضغط «التالي» لإكمال الجولة.';
        else highlight(install);
      }
    }
    next.focus({preventScroll:true});
  }

  let leaving = false;
  async function navigateGuide(route, href) {
    if (leaving) return;
    leaving = true;
    if (!reduced.matches && guide?.animate) {
      const fade = guide.animate([{ opacity: 1 }, { opacity: .12, transform: 'translateY(.4rem)' }],
        { duration: 185, easing: 'ease-in', fill: 'forwards' });
      await fade.finished.catch(() => {});
    }
    finish();
    queue(route);
    location.assign(href);
  }

  function toTasks(event) {
    if (event) event.preventDefault();
    navigateGuide('tasks', taskLink?.href || 'student-tools.html');
  }

  function start(index = 0) {
    if (guide || document.querySelector('.riwaq-maintenance')) return;
    if (menu?.open) menu.close();
    guide = template.content.firstElementChild.cloneNode(true);
    step = index;
    guide.querySelector('[data-guide-next]').addEventListener('click', () => {
      if (step===2 && !tasksPage) return toTasks();
      if (step===2 && tasksPage) {
        navigateGuide('tools', 'index.html');
        return;
      }
      if (step===5) {
        finish();
        notificationTip();
        return;
      }
      step += 1;
      paint();
    });
    guide.querySelector('[data-guide-finish]').addEventListener('click',finish);
    paint();
  }

  if (menu) {
    const toggle = $('drawer-theme-toggle');
    function syncTheme() {
      const light = document.documentElement.dataset.theme==='light';
      toggle.dataset.appearance = light ? 'light' : 'dark';
      const current = light ? 'المظهر النهاري' : 'المظهر الليلي';
      const next = light ? 'المظهر الليلي' : 'المظهر النهاري';
      toggle.setAttribute('aria-label', 'المظهر الحالي: ' + current + '، التبديل إلى ' + next);
      toggle.querySelector('.drawer-theme-label').textContent = current;
    }
    toggle.addEventListener('click', () => {
      const light = document.documentElement.dataset.theme==='light';
      window.RiwaqTheme.set(light ? 'dark' : 'light');
    });
    document.addEventListener('riwaq:theme',syncTheme);
    syncTheme();

    $('drawer-guide-open').addEventListener('click',() => start());
    menu.addEventListener('close',() => { if (guide && step>=2 && !menu.open) finish(); });
    taskLink?.addEventListener('click',(event) => {
      if (guide && step===2) toTasks(event);
    });
  }
  newTask?.addEventListener('click',() => {
    if (!guide || !tasksPage) return;
    const form = $('task-editor');
    if (form?.hidden) highlight(newTask,false);
    else highlight(form,false);
  });

  const route = take();
  if ((tasksPage && route === 'tasks') || (menu && route === 'tools')) {
    document.body.dataset.guideArrival = '';
    start(tasksPage ? 2 : 3);
  }
  if (menu && route === 'intro' && window.RiwaqAcademic?.read()) {
    if ($('riwaq-entry-scene')?.open)
      document.addEventListener('riwaq:welcome-closed', () => start(), { once: true });
    else start();
  }
})();
