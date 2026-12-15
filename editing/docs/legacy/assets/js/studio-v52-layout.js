(() => {
    'use strict';
    window.addEventListener('riwaq-studio-ready', e => {
        if (!e.detail?.owner) {
            // Delegated users work in the SAME admin panel, never in a separate Studio editor.
            location.replace('riwaq-control-8f2c.html');
            return;
        }
        const nav = document.querySelector('.studio-tabs');
        if (!nav)
            return;
        for (const tab of nav.querySelectorAll('[data-tab]'))
            tab.hidden = !['roles', 'rooms'].includes(tab.dataset.tab);
        const university = document.createElement('a');
        university.href = 'universities-admin.html';
        university.textContent = 'إدارة الجامعات';
        university.className = 'studio-shortcut';
        const academic = document.createElement('a');
        academic.href = 'academic-admin.html';
        academic.textContent = 'الأقسام والمراحل والمجموعات';
        academic.className = 'studio-shortcut';
        nav.prepend(university, academic);
        const roles = nav.querySelector('[data-tab="roles"]');
        if (roles) {
            roles.hidden = false;
            roles.click();
        }
        const caption = document.querySelector('.studio-head p');
        if (caption)
            caption.textContent = 'إدارة الجامعات والهيكل والقاعات وصلاحيات المشرفين. المحتوى والإعلانات والإشعارات في لوحة التحكم.';
    });
})();
