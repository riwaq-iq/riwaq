/* يفتح من الرئيسية ما طلبه رابط الهيدر الموحّد في الصفحات الأخرى: #login و#notifications و#notes */
(() => {
  const act = () => {
    const h = location.hash;
    const click = (id) => { const e = document.getElementById(id); if (e && !e.disabled) e.click(); };
    if (h === '#login') click('account-open');
    else if (h === '#notifications') click('rv60-bell');
    else if (h === '#notes') click('nav-notes');
  };
  window.addEventListener('load', () => setTimeout(act, 700));
  window.addEventListener('hashchange', act);
})();
