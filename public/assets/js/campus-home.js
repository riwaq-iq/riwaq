(() => {
  'use strict';
  const C=window.RiwaqCampus;
  if(!C) return;
  function footer() {
    document.querySelectorAll('[data-campus-footer-link]').forEach((item)=>item.remove());
    const seen=new Set();
    for(const item of C.contents().filter((r)=>r.kind==='footer')) {
      const section=item.data?.section==='study'?'study':'help';
      const host=document.getElementById('campus-footer-'+section);
      const url=C.https(item.url);
      if(!host||!url||seen.has(url)) continue;
      seen.add(url);
      const anchor=C.anchor(item.title,url,null,'');
      anchor.dataset.campusFooterLink='true';host.append(anchor);
    }
    const more=document.getElementById('campus-footer-more');
    if (more) more.hidden=!seen.size;
  }
  const refresh=()=>C.refresh().catch(()=>{});
  document.addEventListener('riwaq:campus-content',footer);
  window.addEventListener('online',refresh);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden) refresh();});
  footer();refresh();
})();
