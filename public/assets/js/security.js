/* أخطاء التطوير لا تُطبع إلا في معاينة محلية يفعّلها المطوّر صراحة. */
(() => {
  'use strict';
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  if (local && window.PORTAL_CONFIG?.DEBUG === true) window.RiwaqDebug = console;
})();
