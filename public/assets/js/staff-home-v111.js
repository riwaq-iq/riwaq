(() => {
  'use strict';
  const admin = document.getElementById('staff-home-admin');
  const teacher = document.getElementById('staff-home-teacher');
  if (!admin && !teacher) return;
  const render = () => {
    const role = document.documentElement.dataset.rqRole || 'guest';
    if (admin) admin.hidden = !['admin', 'owner'].includes(role);
    // التدريسي لا يرى إلا اختصار الحضور؛ صفحة الحضور نفسها تتحقق من إسناد المادة والمجموعة.
    if (teacher) teacher.hidden = !['teacher', 'owner'].includes(role);
  };
  render();
  window.addEventListener('riwaq:role', render);
  window.addEventListener('storage', render);
  window.addEventListener('riwaq:profile-ready', render);
})();
