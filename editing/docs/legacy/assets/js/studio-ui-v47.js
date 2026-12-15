(() => {
    'use strict';
    const search = document.getElementById('role-search'), users = document.getElementById('role-user');
    if (!search || !users)
        return;
    search.addEventListener('input', () => {
        const q = search.value.trim().toLocaleLowerCase();
        for (const o of users.options)
            o.hidden = !!q && !o.textContent.toLocaleLowerCase().includes(q);
        if (q && users.selectedOptions[0]?.hidden)
            users.value = '';
    });
})();
