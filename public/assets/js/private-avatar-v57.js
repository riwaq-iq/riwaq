(() => {
  'use strict';
  const cfg = window.PORTAL_CONFIG || {};

  function pathFor(stored, account) {
    if (!stored || !account) return '';
    let path = stored;
    if (/^https?:/i.test(stored)) {
      try {
        const url = new URL(stored);
        const prefix = '/storage/v1/object/public/riwaq-avatars/';
        if (url.origin !== new URL(cfg.SUPABASE_URL).origin || !url.pathname.startsWith(prefix))
          return '';
        path = decodeURIComponent(url.pathname.slice(prefix.length));
      } catch {
        return '';
      }
    }
    const [folder, file, ...rest] = path.split('/');
    return !rest.length &&
      folder === account &&
      /^[a-z0-9_.-]+$/i.test(file || '') &&
      !['.', '..'].includes(file)
      ? path
      : '';
  }

  function safeSignedUrl(value) {
    try {
      const url = new URL(value);
      return url.origin === new URL(cfg.SUPABASE_URL).origin ? url.href : '';
    } catch {
      return '';
    }
  }

  window.RiwaqAvatar = {
    async url(db, stored, account) {
      const path = pathFor(stored, account);
      if (!path) return '';
      try {
        const result = await db.storage.from('riwaq-avatars').createSignedUrl(path, 300);
        return result.error ? '' : safeSignedUrl(result.data?.signedUrl);
      } catch {
        return '';
      }
    },
    async urls(db, accounts) {
      const accountsByPath = new Map();
      for (const account of accounts) {
        const path = pathFor(account.avatar_url, account.id);
        if (path) accountsByPath.set(path, account.id);
      }
      if (!accountsByPath.size) return new Map();
      try {
        const { data, error } = await db.storage
          .from('riwaq-avatars')
          .createSignedUrls([...accountsByPath.keys()], 300);
        if (error) return new Map();
        return new Map(
          (data || []).flatMap((row) => {
            const account = accountsByPath.get(row.path);
            const url = row.error ? '' : safeSignedUrl(row.signedUrl);
            return account && url ? [[account, url]] : [];
          }),
        );
      } catch {
        return new Map();
      }
    },
  };
})();
