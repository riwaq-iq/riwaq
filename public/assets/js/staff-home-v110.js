(() => {
  'use strict';
  const admin = document.getElementById('staff-home-admin');
  const teacher = document.getElementById('staff-home-teacher');
  if (!admin && !teacher) return;
  const render = () => {
    const role = document.documentElement.dataset.rqRole || 'guest';
    if (admin) admin.hidden = !['admin', 'owner'].includes(role);
    if (teacher) teacher.hidden = !['teacher', 'owner'].includes(role);
  };
  render();
  window.addEventListener('riwaq:role', render);
  window.addEventListener('storage', render);
  window.addEventListener('riwaq:profile-ready', render);
})();
