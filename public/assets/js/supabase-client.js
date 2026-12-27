/* نقطة اتصال واحدة بكل صفحة، مع جلسة منفصلة لمعاينة الطالب. */
(() => {
  'use strict';

  const preview = new URLSearchParams(location.search).get('preview') === '1';
  let client;
  let ownerClient;

  function isPublicKey(key) {
    if (typeof key !== 'string') return false;
    if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return true;
    const parts = key.split('.');
    if (parts.length !== 3) return false;
    try {
      const payload = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      return JSON.parse(atob(payload)).role === 'anon';
    } catch {
      return false;
    }
  }

  function secureProject(config) {
    if (!isPublicKey(config?.SUPABASE_ANON_KEY)) return null;
    try {
      const url = new URL(config.SUPABASE_URL);
      if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
          url.pathname !== '/') return null;
      return url.origin;
    } catch {
      return null;
    }
  }

  function connect(options) {
    const config = window.PORTAL_CONFIG;
    const local = ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);
    if (location.protocol !== 'https:' && !(local && location.protocol === 'http:')) return null;
    const project = secureProject(config);
    if (!window.supabase?.createClient || !project) return null;
    try {
      return window.supabase.createClient(project, config.SUPABASE_ANON_KEY, options);
    } catch (error) {
      window.RiwaqDebug?.warn('تعذّر إعداد اتصال رِواق.', error.message);
      return null;
    }
  }

  function get() {
    if (client) return client;
    if (preview) {
      client = connect({
        auth: {
          storageKey: 'riwaq-student-preview-auth',
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
      });
    } else {
      client = connect({
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storage: window.localStorage },
      });
    }
    return client;
  }

  function forPreviewOwner() {
    if (!preview || window.parent === window) return null;
    try {
      const parentClient = window.parent.RiwaqDb?.get();
      if (parentClient) return parentClient;
    } catch {
      return null;
    }
    // A same-origin legacy preview may be open from a page with an older bundle.
    ownerClient ||= connect();
    return ownerClient;
  }

  window.RiwaqDb = { get, forPreviewOwner };
})();
