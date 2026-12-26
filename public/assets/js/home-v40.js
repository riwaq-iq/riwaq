(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const preview = new URLSearchParams(location.search).get('preview') === '1';
  let prefs = null;
  try {
    prefs = JSON.parse(
      (preview
        ? sessionStorage.getItem('riwaq-admin-preview')
        : localStorage.getItem('riwaq-study-preferences')) || 'null',
    );
  } catch {}
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone:'Asia/Baghdad',hour:'2-digit',hourCycle:'h23' });
  const longDate = new Intl.DateTimeFormat('ar-IQ',{timeZone:'Asia/Baghdad',weekday:'long',month:'2-digit',day:'2-digit',year:'numeric'});
  function greet() {
    const now = new Date();
    const name = String(prefs?.name || '').trim();
    let title = '';
    try { title = localStorage.getItem('riwaq-greeting-title') || ''; } catch {}
    const greeting = Number(clock.format(now)) < 12 ? 'صباح الخير' : 'مساء الخير';
    $('day-greeting').textContent = greeting + (title ? ' ' + title : '') + (name ? '، ' + name : '');
    $('day-date').textContent = longDate.format(now);
    $('day-date').dateTime = window.RiwaqCampus.baghdad(now).day;
  }
  function showTasks() {
    const panel = $('day-tasks');
    let tasks = [];
    try {
      const saved = JSON.parse(localStorage.getItem(window.RiwaqTaskAccount.key()) || '[]');
      if (!preview && Array.isArray(saved)) tasks = saved.filter(item => item && !item.done && typeof item.text === 'string');
    } catch {}
    tasks.sort((a,b) => (a.due || '9999').localeCompare(b.due || '9999'));
    const list = panel.querySelector('ul');
    list.replaceChildren();
    for (const task of tasks.slice(0,3)) {
      const li = document.createElement('li');
      li.textContent = task.text;
      list.append(li);
    }
    panel.hidden = !tasks.length;
  }
  greet();
  setInterval(() => { if (!document.hidden) greet(); }, 60000);
  window.RiwaqTaskAccount.ready.then(showTasks);
  document.addEventListener('riwaq:task-account',showTasks);
  window.addEventListener('pageshow', () => { greet(); showTasks(); });
  window.addEventListener('storage',showTasks);
  const offline = $('v40-connection-bar');
  const networkStatus = () => {
    if (!offline) return;
    offline.hidden = navigator.onLine !== false;
    if (!offline.hidden)
      offline.textContent =
        'يبدو أنك غير متصل بالإنترنت. قد تكون البيانات المعروضة محفوظة من زيارة سابقة.';
  };
  window.addEventListener('online', networkStatus);
  window.addEventListener('offline', networkStatus);
  networkStatus();
  const serviceWorker = navigator.serviceWorker;
  if (preview || !serviceWorker) return;
  let controller = serviceWorker.controller;
  let previousWorkerWaiting = false;
  let refreshed = false;
  serviceWorker.addEventListener('controllerchange', () => {
    const next = serviceWorker.controller;
    if (!next || next === controller) return;
    const update = controller || previousWorkerWaiting;
    controller = next;
    if (update && !refreshed) {
      refreshed = true;
      location.reload();
    }
  });
  serviceWorker.ready
    .then((registration) => {
      // v57 activates itself. Also allow a waiting v56 worker to finish automatically.
      const activateWaiting = () => {
        if (!registration.waiting) return;
        previousWorkerWaiting = true;
        registration.waiting.postMessage({ type: 'RIWAQ_SKIP_WAITING' });
      };
      activateWaiting();
      registration.addEventListener('updatefound', () => {
        const installing = registration.installing;
        installing?.addEventListener('statechange', activateWaiting);
      });
    })
    .catch(() => {});
})();
