// يحافظ على روابط الحساب القديمة: الحساب صار صفحة مستقلة (account.html).
const settings = new URL('account.html', location.href);
settings.search = location.search;
settings.hash = location.hash === '#account' ? '' : location.hash;
location.replace(settings);
