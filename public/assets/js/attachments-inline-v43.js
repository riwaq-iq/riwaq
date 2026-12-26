(() => {
  'use strict';
  const dialog = document.getElementById('riwaq-attachments-dialog');
  if (!dialog) return;
  document.querySelectorAll('.riwaq-attachments-open').forEach((btn) =>
    btn.addEventListener('click', () => {
      if (!dialog.open) dialog.showModal();
      document.dispatchEvent(new Event('riwaq:attachments-open'));
    }),
  );
  document
    .getElementById('close-attachments-dialog')
    ?.addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });
})();
