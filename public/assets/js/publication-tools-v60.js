(() => {
  'use strict';

  function editor(form) {
    const container = form.querySelector('[data-poll-editor]');
    if (!container) return null;
    const template = document.getElementById('rv60-poll-editor');
    container.append(template.content.cloneNode(true));
    const enabled = container.querySelector('[data-poll-enabled]');
    const fields = container.querySelector('fieldset');
    const question = fields.querySelector('[data-poll-question]');
    const choices = fields.querySelector('[data-poll-choices]');
    const add = fields.querySelector('[data-add-choice]');
    const option = fields.querySelector('template');

    function updateChoices() {
      const rows = [...choices.children];
      add.disabled = rows.length >= 6;
      rows.forEach((row, index) => {
        row.querySelector('span').textContent = 'الخيار ' + (index + 1);
        row.querySelector('button').disabled = rows.length <= 2;
      });
    }

    function appendChoice(value = '') {
      const fragment = option.content.cloneNode(true);
      const input = fragment.querySelector('input');
      input.value = value;
      fragment.querySelector('button').addEventListener('click', () => {
        input.closest('[data-poll-option]').remove();
        updateChoices();
        add.focus();
      });
      choices.append(fragment);
      updateChoices();
      return input;
    }

    function setChoices(values = ['نعم', 'لا']) {
      choices.replaceChildren();
      values.forEach(appendChoice);
    }

    add.addEventListener('click', () => appendChoice().focus());
    setChoices();
    function sync() {
      fields.hidden = fields.disabled = !enabled.checked;
    }
    enabled.addEventListener('change', sync);
    form.addEventListener('reset', () =>
      queueMicrotask(() => {
        if (!form.elements.namedItem('id')?.value && !enabled.checked) setChoices();
        sync();
      }),
    );
    sync();
    return {
      set(row = {}) {
        enabled.checked = Boolean(row.poll_question);
        question.value = row.poll_question || '';
        setChoices(row.poll_options || undefined);
        sync();
      },
      read() {
        if (!enabled.checked) return { poll_question: null, poll_options: null };
        const prompt = question.value.trim();
        const options = [...choices.querySelectorAll('input')].map((input) => input.value.trim());
        if (
          prompt.length < 3 ||
          options.length < 2 ||
          options.length > 6 ||
          options.some((value) => !value || value.length > 80) ||
          new Set(options.map((value) => value.toLocaleLowerCase('ar'))).size !== options.length
        ) {
          throw Error('أدخل سؤالًا وخيارين إلى ستة خيارات مختلفة. الحد الأقصى لكل خيار 80 حرفًا.');
        }
        return { poll_question: prompt, poll_options: options };
      },
    };
  }

  function phoneEditor(form, isOwner, live) {
    const field = form.querySelector('[data-phone-editor]');
    if (!field) return () => false;
    const input = field.querySelector('input');
    const hint = field.querySelector('small');
    const configured = Boolean(window.PORTAL_CONFIG?.PUSH_VAPID_PUBLIC_KEY);
    field.hidden = !isOwner;
    const refresh = () => {
      input.disabled = !configured || !live();
      if (input.disabled) input.checked = false;
      hint.textContent = !configured
        ? 'يلزم إعداد خدمة إشعارات الهاتف.'
        : !live()
          ? 'يمكن الإرسال بعد بدء النشر وقبل انتهاء المنشور.'
          : 'يصل إلى الأجهزة المشتركة ضمن الجمهور الذي حددته.';
    };
    form.addEventListener('change', refresh);
    form.addEventListener('reset', () => queueMicrotask(refresh));
    refresh();
    return () => isOwner && configured && input.checked && live();
  }

  async function phone(db, source, id) {
    try {
      const { data, error } = await db.functions.invoke('riwaq-send-push', {
        body: { source, id },
      });
      if (error) {
        const body = await error.context?.json?.().catch(() => null);
        return 'تعذّر إرسال الهاتف. ' + (body?.error || 'تحقّق من نشر وظيفة v60 وإعداداتها.');
      }
      if (data.already_sent) return 'سبق إرسال هذا المنشور أو أن الإرسال جارٍ.';
      if (!data.filtered) return 'لا توجد أجهزة مشتركة تطابق الجمهور وخيارات الاشتراك.';
      const reasonLabels = { provider_401: 'رفض المصادقة 401', provider_403: 'رفض مفتاح الإرسال 403', provider_404: 'اشتراك غير موجود 404', provider_410: 'اشتراك منتهي 410', invalid_endpoint: 'عنوان اشتراك غير مدعوم' };
      const reasons = Object.entries(data.failure_reasons || {}).map(([key, count]) => `${reasonLabels[key] || key}: ${count}`).join('، ');
      return `أُرسل إلى ${data.sent} جهاز، وتعذّر الإرسال إلى ${data.failed}.${reasons ? ' تفاصيل الفشل: ' + reasons : ''}`;
    } catch {
      return 'تعذّر الاتصال بخدمة إرسال الهاتف.';
    }
  }

  function addPhoneButton(host, db, source, id, status) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'button button-secondary';
    button.textContent = 'إرسال إلى الهاتف';
    button.disabled = !window.PORTAL_CONFIG?.PUSH_VAPID_PUBLIC_KEY;
    button.addEventListener('click', async () => {
      if (!confirm('إرسال هذا المنشور إلى الأجهزة المشتركة ضمن جمهوره؟')) return;
      button.disabled = true;
      status('جارٍ إرسال إشعار الهاتف…');
      try {
        status(await phone(db, source, id));
      } finally {
        button.disabled = false;
      }
    });
    host.append(button);
  }

  function addVoters(host, db, source, id, choice, option) {
    const details = document.createElement('details');
    details.className = 'poll-voters';
    const heading = document.createElement('summary');
    heading.textContent = 'أسماء المصوّتين';
    heading.setAttribute('aria-label', 'أسماء المصوّتين لخيار ' + option);
    const names = document.createElement('ul');
    const status = document.createElement('p');
    status.setAttribute('role', 'status');
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'button button-secondary';
    more.hidden = true;
    details.append(heading, names, status, more);
    host.append(details);

    let nextAfter = '0';
    let loading = false;
    let loaded = false;

    async function load() {
      if (loading || nextAfter === null) return;
      loading = true;
      more.disabled = true;
      status.textContent = 'جارٍ تحميل الأسماء…';
      try {
        const { data, error } = await db.rpc('riwaq_poll_voters_v62', {
          p_source: source,
          p_id: id,
          p_choice: choice,
          p_after: nextAfter,
        });
        if (error || !Array.isArray(data?.names)) throw error || new Error();

        for (const name of data.names) {
          const item = document.createElement('li');
          item.textContent = name;
          names.append(item);
        }
        nextAfter = data.next_after;
        loaded = true;
        status.textContent = names.children.length ? '' : 'لا توجد أصوات لهذا الخيار.';
        more.textContent = 'عرض المزيد';
        more.hidden = nextAfter === null;
      } catch {
        status.textContent = 'تعذّر تحميل الأسماء.';
        more.textContent = 'إعادة المحاولة';
        more.hidden = false;
      } finally {
        loading = false;
        more.disabled = false;
      }
    }

    details.addEventListener('toggle', () => {
      if (details.open && !loaded) void load();
    });
    more.addEventListener('click', load);
  }

  function addResults(host, db, source, row) {
    if (!row.poll_question) return;
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = 'نتائج الاستفتاء';
    const result = document.createElement('div');
    details.append(summary, result);
    let request = 0;
    details.addEventListener('toggle', async () => {
      const current = ++request;
      if (!details.open) {
        result.replaceChildren();
        return;
      }
      result.textContent = 'جارٍ تحميل النتائج…';
      const response = await db.rpc('riwaq_poll_v60', { p_source: source, p_id: row.id });
      if (current !== request || !details.open) return;
      if (
        response.error ||
        !Array.isArray(response.data?.totals) ||
        response.data.vote_count == null
      ) {
        result.textContent = 'تعذّر قراءة النتائج.';
        return;
      }
      const number = new Intl.NumberFormat('ar-IQ');
      const count = document.createElement('p');
      count.textContent = 'عدد المصوّتين: ' + number.format(response.data.vote_count);
      const percent = new Intl.NumberFormat('ar-IQ', {
        style: 'percent',
        maximumFractionDigits: 1,
      });
      const list = document.createElement('ul');
      for (const [index, option] of row.poll_options.entries()) {
        const item = document.createElement('li');
        const votes = response.data.totals[index];
        const share = percent.format(response.data.percentages[index] / 100);
        item.textContent = `${option} · ${share} · ${number.format(votes)} صوت`;
        if (votes > 0) addVoters(item, db, source, row.id, index + 1, option);
        list.append(item);
      }
      result.replaceChildren(count, list);
    });
    host.append(details);
  }

  // التحقق المرئي والمهلة المشتركة لمحررات النشر.
  function validateForm(form, status) {
    form.addEventListener(
      'invalid',
      (event) => {
        let parent = event.target.parentElement;
        while (parent && parent !== form) {
          if (parent.tagName === 'DETAILS') parent.open = true;
          parent = parent.parentElement;
        }
        status('راجع الحقل المطلوب. ' + event.target.validationMessage);
      },
      true,
    );
  }

  async function save(db, table, payload, id) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const key = id || crypto.randomUUID();
      let request = id
        ? db.from(table).update(payload).eq('id', id)
        : db.from(table).insert({ ...payload, id: key });
      request = request.select('id').single();
      if (request.abortSignal) request = request.abortSignal(controller.signal);
      const response = await request;
      if (response.error) throw response.error;
      return response.data.id;
    } catch (error) {
      if (controller.signal.aborted) throw Error('تأخر الاتصال. تحقّق من القائمة قبل إعادة النشر.');
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  function pages(listId, refresh, status, { sort = 'created_at', filter = (query) => query } = {}) {
    const nav = document.querySelector(`[data-pages-for="${listId}"]`);
    const order = nav.querySelector('[data-page-order]');
    const prev = nav.querySelector('[data-page-prev]');
    const next = nav.querySelector('[data-page-next]');
    const current = nav.querySelector('[data-page-current]');
    const size = 20;
    let index = 0;
    let total = 0;
    let pending = false;

    function render() {
      nav.hidden = false;
      order.disabled = pending;
      prev.disabled = pending || index === 0;
      next.disabled = pending || (index + 1) * size >= total;
      current.textContent = total ? `صفحة ${index + 1} من ${Math.ceil(total / size)}` : '';
    }

    async function go(to) {
      if (pending) return;
      const before = index;
      index = to;
      pending = true;
      render();
      try {
        await refresh();
      } catch (error) {
        index = before;
        status('تعذّر تحميل القائمة. ' + (error.message || 'حاول مرة أخرى.'));
      } finally {
        pending = false;
        render();
      }
    }

    order.addEventListener('change', () => go(0));
    prev.addEventListener('click', () => go(index - 1));
    next.addEventListener('click', () => go(index + 1));

    const load = async (db, table) => {
      const ascending = order.value === 'oldest';
      async function fetchPage() {
        return filter(db.from(table).select('*', { count: 'exact' }))
          .order(sort, { ascending })
          .order('id', { ascending })
          .range(index * size, (index + 1) * size - 1);
      }
      let result = await fetchPage();
      // PostgREST may reject the range after the last row on a page is deleted.
      if (result.error?.code === 'PGRST103' && index > 0) {
        index = 0;
        result = await fetchPage();
      }
      if (result.error) throw result.error;
      total = result.count ?? result.data?.length ?? 0;
      const last = Math.max(0, Math.ceil(total / size) - 1);
      if (index > last) {
        index = last;
        result = await fetchPage();
        if (result.error) throw result.error;
      }
      render();
      return result;
    };
    load.reset = () => { index = 0; };
    return load;
  }

  async function remove({ db, table, id, button, label, refresh, status }) {
    if (!window.confirm(`حذف «${label}» نهائيًا؟`)) return;
    button.disabled = true;
    try {
      const result = await db.from(table).delete().eq('id', id).select('id').maybeSingle();
      if (result.error) throw result.error;
      if (!result.data) {
        status('لم يُحذف السجل. تأكّد من صلاحيتك أو حدّث القائمة.');
        return;
      }
      try {
        await refresh();
        status('تم حذف «' + label + '».');
      } catch {
        status('تم الحذف. تعذّر تحديث القائمة تلقائيًا.');
      }
    } catch (error) {
      status('تعذّر الحذف. ' + (error.message || 'حاول مرة أخرى.'));
    } finally {
      button.disabled = false;
    }
  }

  const live = (enabled, start, end) =>
    enabled &&
    (!start || Date.parse(start) <= Date.now()) &&
    (!end || Date.parse(end) > Date.now());

  window.RiwaqPublication = {
    editor,
    phoneEditor,
    phone,
    addPhoneButton,
    addResults,
    validateForm,
    save,
    pages,
    remove,
    live,
  };
})();
