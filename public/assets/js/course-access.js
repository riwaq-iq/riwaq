(() => {
  const link = document.getElementById('manage-course-work');
  const db = window.RiwaqDb?.get();
  if (!link || !db) return;
  let version = 0;
  db.auth.onAuthStateChange((event,session) => {
    const current = ++version;
    link.hidden = true;
    if (!session?.user) return;
    setTimeout(async () => {
      const {data,error} = await db.rpc('rq85_course_catalog',{p_manage:true});
      if (current === version && !error && data?.length) link.hidden = false;
    },0);
  });
})();
