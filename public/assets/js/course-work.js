(() => {
  'use strict';

  const by = (id) => document.getElementById(id);
  const status = by('course-status');
  const subjectSelect = by('course-subject');
  const workList = by('course-work-list');
  const softwareSection = by('course-software');
  const softwareList = by('course-software-list');
  const filters = [...document.querySelectorAll('[data-course-filter]')];
  const kinds = { assignment: 'واجب', report: 'تقرير', research: 'بحث', software: 'برنامج المادة' };
  const icons = { assignment: 'list', report: 'file-text', research: 'book-open', software: 'download' };
  const date = new Intl.DateTimeFormat('ar-IQ', {
    timeZone: 'Asia/Baghdad', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
  const params = new URLSearchParams(location.search);
  let client;
  let account;
  let entries = [];
  let subjects = [];
  let activeFilter = 'all';
  let revision = 0;

  function text(tag, value, className) {
    const element = document.createElement(tag);
    element.textContent = value;
    if (className) element.className = className;
    return element;
  }

  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const use = document.createElementNS(svg.namespaceURI, 'use');
    svg.setAttribute('class', 'course-icon');
    svg.setAttribute('aria-hidden', 'true');
    use.setAttribute('href', 'icons/lucide.svg#' + name);
    svg.append(use);
    return svg;
  }

  function safeUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
    } catch {
      return null;
    }
  }

  function markKey(id) {
    return 'riwaq-course-done-v85:' + account.id + ':' + id;
  }

  function renderCard(item) {
    const card = document.createElement('article');
    card.className = 'course-card';
    card.id = 'course-entry-' + item.id;
    const kind = text('span', '', 'course-kind');
    kind.append(icon(icons[item.kind]), kinds[item.kind]);
    card.append(kind, text('h2', item.title));
    const meta = text('div', '', 'course-meta');
    meta.append(text('span', item.group_code ? 'المجموعة ' + item.group_code : 'كل مجموعات المادة'));
    if (item.due_at) {
      const due = new Date(item.due_at);
      const stamp = text('time', 'موعد التسليم ' + date.format(due),
        'course-due' + (due.getTime() < Date.now() ? ' overdue' : ''));
      stamp.dateTime = item.due_at;
      meta.append(stamp);
    }
    card.append(meta);
    if (item.requirements) card.append(text('p', item.requirements));
    if (item.install_notes) {
      const details = document.createElement('details');
      details.append(text('summary','تفاصيل التثبيت والاستخدام'),text('p',item.install_notes));
      card.append(details);
    }
    const url = safeUrl(item.official_url);
    if (url) {
      const link = text('a', item.kind === 'software' ? 'الموقع الرسمي للبرنامج' : 'رابط التعليمات أو التسليم',
        'course-button');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      card.append(link);
    }
    if (item.kind !== 'software') {
      const label = text('label', '', 'course-mark');
      const check = document.createElement('input');
      check.type = 'checkbox';
      try { check.checked = localStorage.getItem(markKey(item.id)) === '1'; } catch {}
      label.append(check, 'سلّمته — متابعة شخصية');
      check.addEventListener('change', () => {
        try {
          localStorage.setItem(markKey(item.id), check.checked ? '1' : '0');
        } catch {
          check.checked = !check.checked;
          status.textContent = 'تعذّر حفظ علامة التسليم على هذا الجهاز.';
        }
      });
      card.append(label);
    }
    return card;
  }

  function render() {
    workList.replaceChildren();
    softwareList.replaceChildren();
    const work = entries.filter((item) => item.kind !== 'software'
      && (activeFilter === 'all' || item.kind === activeFilter));
    if (!work.length) workList.append(text('p', 'ماكو متطلبات منشورة ضمن هذا العرض.', 'course-empty'));
    for (const item of work) workList.append(renderCard(item));
    const software = entries.filter((item) => item.kind === 'software');
    softwareSection.hidden = software.length === 0;
    for (const item of software) softwareList.append(renderCard(item));
    const targetId = params.get('entry');
    if (targetId) {
      const target = document.getElementById('course-entry-' + targetId);
      if (target) {
        target.classList.add('course-highlight');
        target.scrollIntoView({ block: 'center', behavior: 'instant' });
      }
    }
  }

  async function loadSubject() {
    const request = ++revision;
    const subject = subjects.find((item) => item.id === subjectSelect.value);
    if (!subject) return;
    status.textContent = 'جارٍ تحميل متطلبات المادة…';
    status.classList.remove('error');
    const prefs = window.RiwaqAcademic?.read();
    const group = subject.groups.find((item) => item.id === prefs?.group_id)?.id || null;
    const response = await client.rpc('rq85_course_list', {
      p_subject: subject.id, p_group: group, p_manage: false,
    });
    if (request !== revision) return;
    if (response.error) {
      status.textContent = 'تعذّر تحميل متطلبات المادة. حاول مرة أخرى.';
      status.classList.add('error');
      entries = [];
      render();
      return;
    }
    entries = response.data || [];
    by('course-title').textContent = subject.name;
    status.textContent = '';
    render();
  }

  async function boot() {
    client = window.RiwaqDb?.get();
    if (!client) {
      status.textContent = 'اتصال رِواق غير مهيأ.';
      return;
    }
    const identity = await client.auth.getUser();
    account = identity.data?.user;
      const initialId = account?.id || null;
      client.auth.onAuthStateChange((event,session) => {
        if ((session?.user?.id || null) !== initialId) location.reload();
      });
    if (!account) {
      const link = new URL('study-setup.html', location.href);
      link.searchParams.set('signin','1');
      link.searchParams.set('return',location.href);
      by('course-signin').href = link.href;
      by('course-login').hidden = false;
      return;
    }
    status.textContent = 'جارٍ تحميل المواد…';
    const catalog = await client.rpc('rq85_course_catalog', { p_manage: false });
    if (catalog.error) throw catalog.error;
    subjects = catalog.data || [];
    let requestedSubject = params.get('subject');
    if (!requestedSubject && params.get('entry')) {
      const item = await client.rpc('rq85_course_entry', { p_entry: params.get('entry') });
      if (!item.error) requestedSubject = item.data?.subject_id;
    }
    subjectSelect.replaceChildren(...subjects.map((subject) => new Option(subject.name, subject.id)));
    if (subjects.some((item) => item.id === requestedSubject)) subjectSelect.value = requestedSubject;
    by('course-selectors').hidden = subjects.length === 0;
    if (!subjects.length) {
      status.textContent = 'ماكو مواد منشورة لمسار حسابك حاليًا. راجع المسار الدراسي في الإعدادات.';
      return;
    }
    await loadSubject();
  }

  for (const button of filters) button.addEventListener('click', () => {
    activeFilter = button.dataset.courseFilter;
    filters.forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
    render();
  });
  subjectSelect.addEventListener('change', loadSubject);
  boot().catch(() => {
    status.textContent = 'تعذّر تحميل متطلبات المادة. تحقّق من الاتصال وتحديث قاعدة البيانات.';
    status.classList.add('error');
  });
})();
