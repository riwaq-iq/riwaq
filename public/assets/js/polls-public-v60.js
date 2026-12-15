(() => {
  'use strict';

  const format = new Intl.NumberFormat('ar-IQ', {
    style: 'percent',
    maximumFractionDigits: 1,
  });

  function append(host, row, source, db, preview) {
    if (!row.poll_question || !Array.isArray(row.poll_options) || row.poll_options.length < 2)
      return;

    const template = document.getElementById('poll-template');
    if (!template) return;
    const view = template.content.cloneNode(true);
    const details = view.querySelector('details');
    const form = view.querySelector('form');
    const choices = view.querySelector('fieldset');
    const button = view.querySelector('button');
    const results = view.querySelector('[data-poll-results]');
    const status = view.querySelector('[role="status"]');
    const choiceTemplate = document.getElementById('poll-choice-template');
    details.querySelector('summary').textContent = row.poll_question;

    row.poll_options.forEach((option, index) => {
      const choice = choiceTemplate.content.cloneNode(true);
      choice.querySelector('input').value = String(index + 1);
      choice.querySelector('span').textContent = option;
      choices.append(choice);
    });

    let pending = false;
    let voted = false;
    async function refresh(choice = null) {
      if (pending) return;
      pending = true;
      button.disabled = true;
      try {
        const { data } = await db.auth.getSession();
        if (!data?.session?.user) {
          status.textContent = 'سجّل الدخول لتتمكن من التصويت.';
          return;
        }

        const response = await db.rpc('riwaq_poll_v60', {
          p_source: source,
          p_id: row.id,
          p_choice: choice,
        });
        if (response.error) {
          status.textContent = 'التصويت متاح للحسابات المطابقة لجمهور المنشور.';
          return;
        }

        if (typeof response.data?.voted !== 'boolean') {
          status.textContent = 'الاستفتاء غير متاح حاليًا.';
          return;
        }

        voted = response.data.voted;
        const { percentages } = response.data;
        form.hidden = voted;
        if (voted) {
          const selected = Number(response.data.selected_choice ?? choice);
          results.toggleAttribute('data-riwaq-poll-voted', choice !== null);
          results.replaceChildren(
            ...row.poll_options.map((option, index) => {
              const item = document.createElement('li');
              const label = document.createElement('span');
              label.textContent = option;
              const share = Math.max(0, Math.min(100, Number(percentages?.[index]) || 0));
              const meter = document.createElement('span');
              meter.className = 'riwaq-poll-meter';
              meter.style.setProperty('--poll-share', share + '%');
              meter.setAttribute('aria-hidden', 'true');
              const percentage = document.createElement('strong');
              percentage.textContent = format.format(share / 100);
              item.append(meter, label);
              if (index + 1 === selected) {
                const marker = document.createElement('span');
                marker.className = 'riwaq-poll-choice';
                marker.textContent = '✓ اختيارك';
                item.append(marker);
              }
              item.append(percentage);
              return item;
            }),
          );
          results.hidden = false;
          status.textContent = choice ? 'حُفظ صوتك.' : 'سبق أن صوّت في هذا الاستفتاء.';
        } else {
          status.textContent = 'يمكنك التصويت مرة واحدة.';
          button.disabled = false;
        }
      } catch {
        status.textContent = 'تعذّر الاتصال. أغلق الاستفتاء وافتحه للمحاولة مجددًا.';
      } finally {
        pending = false;
        button.disabled = preview || voted;
      }
    }

    details.addEventListener('toggle', () => {
      if (!details.open) return;
      if (preview) {
        status.textContent = 'التصويت غير متاح في وضع المعاينة.';
        return;
      }
      void refresh();
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (preview) return;
      const choice = Number(new FormData(form).get('choice'));
      if (choice && !button.disabled) void refresh(choice);
    });

    button.disabled = Boolean(preview);
    host.append(view);
  }

  window.RiwaqPolls = { append };
})();
