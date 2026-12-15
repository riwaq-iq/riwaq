/* Riwaq 28: consistent Arabic controls without browser calendar/time popups.
   Source inputs retain ISO values for existing save functions. */
(() => {
    'use strict';
    const months = ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'];
    const pad = n => String(n).padStart(2, '0');
    const choices = (array, selected, placeholder) => `<option value="">${placeholder}</option>` + array.map(([v, label]) => `<option value="${v}" ${String(selected) === String(v) ? 'selected' : ''}>${label}</option>`).join('');
    function enhance(input) {
        if (input.dataset.v28Picker)
            return;
        const type = input.type;
        if (!['date', 'time', 'datetime-local'].includes(type))
            return;
        input.dataset.v28Picker = '1';
        const initial = input.value, wrapper = document.createElement('div');
        wrapper.className = 'v28-picker';
        wrapper.setAttribute('role', 'group');
        wrapper.setAttribute('aria-label', type === 'time' ? 'اختيار الوقت' : 'اختيار التاريخ والوقت');
        const date = type !== 'time', time = type !== 'date';
        let yyyy = '', mm = '', dd = '', hh = '', mi = '';
        if (date && /^\d{4}-\d\d-\d\d/.test(initial)) {
            [yyyy, mm, dd] = initial.slice(0, 10).split('-');
        }
        if (time) {
            const match = (date ? initial.slice(11) : initial).match(/^(\d\d):(\d\d)/);
            if (match) {
                hh = match[1];
                mi = match[2];
            }
        }
        if (date) {
            const now = new Date(), years = Array.from({ length: 12 }, (_, i) => String(now.getFullYear() - 2 + i));
            if (yyyy && !years.includes(yyyy))
                years.push(yyyy);
            wrapper.innerHTML += `<select class="v28-day" aria-label="اليوم">${choices(Array.from({ length: 31 }, (_, i) => [pad(i + 1), i + 1]), dd, 'اليوم')}</select><select class="v28-month" aria-label="الشهر">${choices(months.map((m, i) => [pad(i + 1), m]), mm, 'الشهر')}</select><select class="v28-year" aria-label="السنة">${choices(years.map(y => [y, y]), yyyy, 'السنة')}</select>`;
        }
        if (time) {
            const hour24 = hh ? Number(hh) : null, hour12 = hour24 === null ? '' : String(hour24 % 12 || 12), period = hour24 === null ? '' : hour24 >= 12 ? 'PM' : 'AM';
            const hOpts = choices(Array.from({ length: 12 }, (_, i) => [String(i + 1).padStart(2, '0'), String(i + 1).padStart(2, '0')]), hour12.padStart(2, '0'), 'الساعة');
            const mOpts = choices(Array.from({ length: 60 }, (_, i) => [pad(i), pad(i)]), mi, 'الدقيقة');
            if (weekly) {
                const h24 = choices(Array.from({ length: 24 }, (_, i) => [pad(i), pad(i)]), hh, 'الساعة');
                wrapper.innerHTML += `<div class="v29-time-control v30-week-time" role="group" aria-label="وقت الجدول الدراسي"><select class="v29-hour" aria-label="الساعة">${h24}</select><span>:</span><select class="v29-minute" aria-label="الدقيقة">${mOpts}</select></div>`;
            }
            else
                wrapper.innerHTML += `<div class="v29-time-control" role="group" aria-label="الوقت بنظام 12 ساعة"><select class="v29-hour" aria-label="الساعة">${hOpts}</select><span>:</span><select class="v29-minute" aria-label="الدقيقة">${mOpts}</select><div class="v29-period" role="group" aria-label="صباحًا أو مساءً"><button type="button" data-period="AM" class="${period === 'AM' ? 'active' : ''}" aria-pressed="${period === 'AM'}">ص</button><button type="button" data-period="PM" class="${period === 'PM' ? 'active' : ''}" aria-pressed="${period === 'PM'}">م</button></div></div>`;
        }
        input.insertAdjacentElement('afterend', wrapper);
        input.type = 'hidden';
        input.required = false;
        function sync() {
            if (date) {
                const y = wrapper.querySelector('.v28-year').value, m = wrapper.querySelector('.v28-month').value, d = wrapper.querySelector('.v28-day').value;
                if (!(y && m && d)) {
                    input.value = '';
                    return;
                }
                const test = new Date(`${y}-${m}-${d}T12:00:00`);
                if (test.getFullYear() !== +y || test.getMonth() + 1 !== +m || test.getDate() !== +d) {
                    input.value = '';
                    wrapper.dataset.invalid = '1';
                    return;
                }
                wrapper.dataset.invalid = '0';
            }
            let value = date ? `${wrapper.querySelector('.v28-year').value}-${wrapper.querySelector('.v28-month').value}-${wrapper.querySelector('.v28-day').value}` : '';
            if (time) {
                const hour = wrapper.querySelector('.v29-hour').value, minute = wrapper.querySelector('.v29-minute').value, period = weekly ? '' : wrapper.querySelector('.v29-period button.active')?.dataset.period;
                if (!(hour && minute && (weekly || period))) {
                    input.value = '';
                    return;
                }
                const t = weekly ? `${hour}:${minute}` : `${pad((+hour % 12) + (period === 'PM' ? 12 : 0))}:${minute}`;
                value += (date ? 'T' : '') + t;
            }
            input.value = value;
            input.dispatchEvent(new Event('input', { bubbles: true }));
        }
        wrapper.addEventListener('change', sync);
        wrapper.querySelectorAll('[data-period]').forEach(btn => btn.addEventListener('click', () => { wrapper.querySelectorAll('[data-period]').forEach(x => { x.classList.toggle('active', x === btn); x.setAttribute('aria-pressed', String(x === btn)); }); sync(); }));
        if (initial)
            sync();
    }
    function run(root = document) { root.querySelectorAll('input[type="date"],input[type="time"],input[type="datetime-local"]').forEach(enhance); }
    // Update newly inserted weekly slots / exam rows / admin dialogs.
    const observer = new MutationObserver(() => run());
    document.addEventListener('DOMContentLoaded', () => { run(); observer.observe(document.body, { childList: true, subtree: true }); });
    // Notify on incomplete selections before a save; existing save code continues to validate server-side.
    document.addEventListener('click', e => {
        const btn = e.target.closest('#save-weekly-table,#save-exam-plan,#edit-save');
        if (!btn)
            return;
        const scope = btn.id === 'save-weekly-table' ? document.querySelector('#schedule-weekly-mode') : btn.id === 'save-exam-plan' ? document.querySelector('#schedule-exams-mode') : document.querySelector('#edit-dialog');
        if (!scope)
            return;
        const incomplete = [...scope.querySelectorAll('.v28-picker')].some(w => { const input = w.previousElementSibling; return input?.dataset.v28Picker && input?.value === '' && w.closest('.weekly-slot-card')?.querySelector('.weekly-slot-kind')?.value === 'lecture' && w.querySelector('.v29-time-control'); });
        if (incomplete) {
            e.preventDefault();
            e.stopImmediatePropagation();
            alert('اختر وقت البداية والنهاية للمحاضرات قبل الحفظ.');
        }
    }, true);
})();
