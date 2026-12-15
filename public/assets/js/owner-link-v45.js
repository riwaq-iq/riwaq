(() => {
  'use strict';
  const link = document.getElementById('owner-universities-link');
  if (!link) return;
  const db = window.RiwaqDb.get();
  if (!db) return;
  db.auth
    .getUser()
    .then(async ({ data }) => {
      if (!data?.user) return;
      const { data: owner, error } = await db.rpc('riwaq_is_owner');
      if (!error && owner === true) link.hidden = false;
    })
    .catch(() => {});
})();
