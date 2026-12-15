(() => {
  'use strict';
  const button = document.getElementById('download-roster-template');
  if (!button || !window.RiwaqAttendanceSheet) return;
  button.addEventListener('click', () => {
    const rows = [
      ['كود الطالب', 'اسم الطالب']
    ];
    const blob = window.RiwaqAttendanceSheet.build(rows);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'قالب-رواق-الرسمي-لقائمة-الطلبة.xlsx';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 15000);
  });
})();
