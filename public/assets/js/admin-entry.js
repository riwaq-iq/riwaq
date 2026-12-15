(() => {
  const url = new URL('riwaq-control-8f2c.html', location.href);
  const parameters = new URLSearchParams(location.search);
  const studioTabs = {
    rooms: 'rooms',
    roles: 'delegations',
    posts: 'events',
    learning: 'subjects',
    schedule: 'schedule',
    promotion: 'university',
  };
  const tab = parameters.get('tab');
  const panel = document.body.dataset.adminPanel;
  parameters.delete('tab');
  url.search = parameters.toString();
  url.hash = location.hash || (panel === 'studio' ? studioTabs[tab] || 'delegations' : panel || '');
  location.replace(url);
})();
