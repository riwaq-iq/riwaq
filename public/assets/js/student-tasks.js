(async () => {
  'use strict';
  await window.RiwaqTaskAccount.ready;

  const page = document.querySelector('[data-riwaq-tasks]');
  if (!page) return;

  const key = window.RiwaqTaskAccount.key();
  const deletedKey = key + ':deleted-v127';
  const taskUserId = window.RiwaqTaskAccount.userId?.() || null;
  const taskDb = window.RiwaqDb?.get?.() || null;
  const labels = { custom: 'مهمة شخصية', chapter: 'إكمال فصل', subject: 'مرتبطة بمادة' };
  const timeZone = 'Asia/Baghdad';
  const dateKey = new Intl.DateTimeFormat('sv-SE', { timeZone });
  const dateLabel = new Intl.DateTimeFormat('ar-IQ', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone });
  const groups = {
    overdue: 'المتأخرة',
    today: 'اليوم',
    upcoming: 'القادمة',
    undated: 'بلا موعد',
    done: 'المكتملة',
  };
  const number = new Intl.NumberFormat('ar-IQ');
  const select = (name) => page.querySelector(`[data-task-${name}]`);
  const form = select('form');
  const editor = form.elements;
  const subjectField = select('subject-field');
  const status = select('status');
  const feedback = select('feedback');
  const completionMark = select('completion-mark');
  const undo = select('undo');
  const filters = page.querySelectorAll('[data-task-filter]');
  const rows = select('list');
  const template = document.getElementById('task-row-template');
  const completionTemplate = document.getElementById('task-completion-template');
  let tasks = read();
  let filter = 'all';
  let editing = null;
  let deleted = null;
  let subjectRequest;
  let feedbackTimer;
  let editorRevision = 0;

  function read() {
    try {
      const items = JSON.parse(localStorage.getItem(key) || '[]');
      return Array.isArray(items)
        ? items.filter((item) => item && typeof item.text === 'string' && item.id != null)
        : [];
    } catch {
      return [];
    }
  }

  function readTombstones() {
    try { const rows = JSON.parse(localStorage.getItem(deletedKey) || '[]'); return Array.isArray(rows) ? rows : []; }
    catch { return []; }
  }
  function clearTombstone(id) {
    try { localStorage.setItem(deletedKey, JSON.stringify(readTombstones().filter(row => String(row.id) !== String(id)))); } catch {}
  }

  function cloudStatus(message) {
    const note = page.querySelector('.tasks-local');
    if (note && message) note.textContent = message;
  }
  function save(items, changedId = null) {
    try {
      localStorage.setItem(key, JSON.stringify(items));
      tasks = items;
      if (changedId !== null) clearTombstone(changedId);
      if (taskUserId && taskDb && navigator.onLine !== false && changedId !== null) {
        const changed = items.find(item => String(item.id) === String(changedId));
        if (changed) {
          cloudStatus('جارٍ حفظ التغيير في حسابك…');
          taskDb.from('riwaq_student_tasks').upsert({ user_id: taskUserId, task_id: String(changed.id), payload: changed, updated_at: changed.updatedAt || new Date().toISOString() }, { onConflict: 'user_id,task_id' }).then(({ error }) => {
            if (error) {
              console.warn('[Riwaq] task sync failed:', error.message);
              cloudStatus('حُفظت المهمة على هذا الجهاز، لكن تعذرت مزامنتها مع الحساب. تأكد من تطبيق ترحيل المهام في Supabase.');
            } else cloudStatus('تتم مزامنة مهامك مع حسابك عند الاتصال بالإنترنت.');
          }).catch(error => cloudStatus('حُفظت المهمة محلياً؛ تعذرت المزامنة حالياً.'));
        }
      } else if (taskUserId && navigator.onLine === false) cloudStatus('أنت غير متصل؛ حُفظت التغييرات محلياً وستتم المزامنة عند عودة الإنترنت.');
      else if (!taskUserId) cloudStatus('تُحفظ المهام محلياً على هذا الجهاز. سجّل الدخول لمزامنتها بين أجهزتك.');
      return true;
    } catch {
      notify('تعذّر حفظ المهام في هذا المتصفح.');
      return false;
    }
  }

  async function syncCloudTasks() {
    if (!taskUserId || !taskDb || navigator.onLine === false) return;
    const result = await taskDb.from('riwaq_student_tasks').select('task_id,payload,updated_at').eq('user_id', taskUserId);
    if (result.error) {
      console.warn('[Riwaq] task download failed:', result.error.message);
      cloudStatus('مهامك الحالية محفوظة محلياً، لكن مزامنة الحساب غير جاهزة. نفّذ ترحيل مهام v128 في Supabase.');
      return;
    }
    cloudStatus('تتم مزامنة مهامك مع حسابك عند الاتصال بالإنترنت.');
    const local = read();
    const tombstones = readTombstones();
    const tombstoneById = new Map(tombstones.map(row => [String(row.id), row]));
    const localById = new Map(local.map(row => [String(row.id), row]));
    const cloudById = new Map((result.data || []).map(row => [String(row.task_id), row]));
    const merged = new Map();
    const upload = [];
    const stamp = value => Date.parse(value || '') || 0;
    for (const [id, row] of cloudById) {
      if (row.payload && !row.payload._deleted && typeof row.payload.text === 'string') merged.set(id, row.payload);
    }
    for (const item of local) {
      const id = String(item.id);
      const tombstone = tombstoneById.get(id);
      if (tombstone && stamp(tombstone.updatedAt) > stamp(item.updatedAt)) continue;
      const cloud = cloudById.get(id);
      if (!cloud) {
        merged.set(id, item); upload.push({ id, payload: item, updatedAt: item.updatedAt }); continue;
      }
      const localIsNewer = stamp(item.updatedAt) > stamp(cloud.updated_at || cloud.payload?.updatedAt);
      if (localIsNewer) {
        merged.set(id, item); upload.push({ id, payload: item, updatedAt: item.updatedAt });
      } else if (cloud.payload?._deleted) merged.delete(id);
    }
    for (const tombstone of tombstones) {
      const id = String(tombstone.id);
      const localItem = localById.get(id);
      if (localItem && stamp(localItem.updatedAt) > stamp(tombstone.updatedAt)) continue;
      const cloud = cloudById.get(id);
      if (!cloud || stamp(tombstone.updatedAt) > stamp(cloud.updated_at || cloud.payload?.updatedAt)) {
        merged.delete(id);
        upload.push({ id, payload: { id, _deleted: true, updatedAt: tombstone.updatedAt }, updatedAt: tombstone.updatedAt });
      } else if (cloud.payload?._deleted) merged.delete(id);
    }
    if (upload.length) {
      const uploaded = await taskDb.from('riwaq_student_tasks').upsert(upload.map(item => ({
        user_id: taskUserId, task_id: String(item.id), payload: item.payload, updated_at: item.updatedAt || new Date().toISOString(),
      })), { onConflict: 'user_id,task_id' });
      if (uploaded.error) { console.warn('[Riwaq] local task merge failed:', uploaded.error.message); return; }
    }
    try {
      localStorage.setItem(key, JSON.stringify([...merged.values()]));
      localStorage.setItem(deletedKey, '[]');
      tasks = [...merged.values()];
    } catch {}
  }

  async function deleteCloudTask(id) {
    const tombstone = { id, updatedAt: new Date().toISOString() };
    try {
      const rows = readTombstones().filter(row => String(row.id) !== String(id));
      rows.push(tombstone);
      localStorage.setItem(deletedKey, JSON.stringify(rows));
    } catch {}
    if (!taskUserId || !taskDb || navigator.onLine === false) return;
    const result = await taskDb.from('riwaq_student_tasks').upsert({ user_id: taskUserId, task_id: String(id), payload: { id, _deleted: true, updatedAt: tombstone.updatedAt }, updated_at: tombstone.updatedAt }, { onConflict: 'user_id,task_id' });
    if (result.error) console.warn('[Riwaq] task delete sync failed:', result.error.message);
  }

  function notify(message, completed = false) {
    clearTimeout(feedbackTimer);
    feedback.classList.toggle('is-completion', completed);
    completionMark.replaceChildren();
    if (completed) completionMark.append(completionTemplate.content.cloneNode(true));
    status.textContent = message;
    undo.hidden = !deleted;
    if (!deleted) {
      feedbackTimer = setTimeout(() => {
        status.textContent = '';
        feedback.classList.remove('is-completion');
        completionMark.replaceChildren();
      }, 3600);
    }
  }

  function completionDay(task) {
    if (!task.done || !task.completedAt) return '';
    const stamp = new Date(task.completedAt);
    return Number.isNaN(stamp.valueOf()) ? '' : dateKey.format(stamp);
  }

  function groupOf(task, today) {
    if (task.done) return 'done';
    if (!task.due) return 'undated';
    if (task.due < today) return 'overdue';
    return task.due === today ? 'today' : 'upcoming';
  }

  function appendGroup(key) {
    const section = document.createElement('section');
    section.className = 'tasks-group';
    section.dataset.taskGroup = key;
    const title = document.createElement('h3');
    title.textContent = groups[key];
    const list = document.createElement('ul');
    list.className = 'tasks-group-list';
    section.append(title, list);
    rows.append(section);
    return list;
  }

  function render(focusId = null, completedId = null) {
    const now = new Date();
    const today = dateKey.format(now);
    const finished = tasks.filter((task) => completionDay(task) === today).length;
    const remaining = tasks.filter((task) => !task.done && task.due === today).length;
    const total = finished + remaining;
    const percentage = total ? Math.round(100 * finished / total) : 0;
    select('today').textContent = dateLabel.format(now);
    select('finished').textContent = number.format(finished);
    select('remaining').textContent = number.format(remaining);
    const overdue = tasks.filter((task) => groupOf(task, today) === 'overdue').length;
    select('overdue').textContent = number.format(overdue);
    const progress = select('progress');
    const progressText = `${number.format(percentage)}٪`;
    select('percent').textContent = progressText;
    progress.setAttribute('aria-valuenow', percentage);
    progress.setAttribute('aria-valuetext', progressText);
    select('bar').style.width = percentage + '%';
    select('summary').textContent = total
      ? `${progressText} من مهام اليوم`
      : 'ما عندك مهام مجدولة اليوم.';

    const matches = tasks.filter((task) => {
      if (filter === 'today') return task.due === today || completionDay(task) === today;
      if (filter === 'done') return task.done;
      if (filter === 'open') return !task.done;
      if (filter === 'overdue') return groupOf(task, today) === 'overdue';
      return true;
    });
    rows.replaceChildren();
    let focus;
    if (!matches.length) {
      const empty = document.createElement('p');
      empty.className = 'tasks-empty';
      empty.textContent = filter === 'all'
        ? 'ما عندك مهام بعد. ابدأ بإضافة مهمة.'
        : 'ماكو مهام ضمن هذا العرض.';
      rows.append(empty);
    }
    for (const key of Object.keys(groups)) {
      const items = matches.filter((task) => groupOf(task, today) === key);
      if (!items.length) continue;
      const list = appendGroup(key);
      if (key === 'upcoming' || key === 'overdue')
        items.sort((left, right) => left.due.localeCompare(right.due));
      for (const task of items) {
        const row = template.content.firstElementChild.cloneNode(true);
        const checkbox = row.querySelector('input');
        const state = task.done ? 'done' : task.due && task.due < today ? 'overdue' : 'open';
        const due = task.due ? new Date(task.due + 'T12:00:00+03:00') : null;
        const dueText = due && !Number.isNaN(due.valueOf()) ? dateLabel.format(due) : '';
        row.dataset.state = state;
        if (task.id === completedId) row.classList.add('is-completing');
        row.querySelector('[data-task-title]').textContent = task.text;
        row.querySelector('[data-task-detail]').textContent =
          [labels[task.kind] || labels.custom, task.subjectName, dueText].filter(Boolean).join(' · ');
        row.querySelector('[data-task-state]').textContent =
          { done: 'مكتملة', overdue: 'متأخرة', open: 'قيد الإنجاز' }[state];
        checkbox.checked = Boolean(task.done);
        checkbox.addEventListener('change', () => toggle(task, checkbox));
        row.querySelector('[data-task-edit]').addEventListener('click', () => openEditor(task));
        row.querySelector('[data-task-delete]').addEventListener('click', () => remove(task));
        if (task.id === focusId) focus = checkbox;
        list.append(row);
      }
    }
    if (focusId !== null) {
      (focus || page.querySelector(`[data-task-filter="${filter}"]`)).focus({ preventScroll: true });
    }
    return progressText;
  }

  function toggle(task, checkbox) {
    const done = checkbox.checked;
    const items = read();
    const current = items.find((item) => item.id === task.id);
    if (!current) {
      tasks = items;
      render(task.id);
      notify('حُذفت هذه المهمة من نافذة أخرى.');
      return;
    }
    if (Boolean(current.done) === done) {
      tasks = items;
      render(task.id);
      return;
    }
    const next = items.map((item) => item.id === task.id
      ? { ...item, done, completedAt: done ? new Date().toISOString() : null, updatedAt: new Date().toISOString() }
      : item,
    );
    if (!save(next, task.id)) {
      checkbox.checked = Boolean(current.done);
      return;
    }
    deleted = null;
    const progress = render(task.id, done ? task.id : null);
    if (done) notify(`أحسنت! إنجازك اليوم ${progress}.`, true);
    else notify('رجّعنا المهمة إلى قيد الإنجاز.');
  }

  function remove(task) {
    const items = read();
    const index = items.findIndex((item) => item.id === task.id);
    if (index < 0 || !save(items.filter((item) => item.id !== task.id))) return;
    deleted = { task: items[index], index };
    deleteCloudTask(task.id);
    if (editing === task.id) closeEditor();
    render();
    notify('حُذفت المهمة.');
    undo.focus({ preventScroll: true });
  }

  async function loadSubjects() {
    const academic = window.RiwaqAcademic;
    const prefs = academic?.read();
    if (!prefs) return [];
    try {
      const cache = 'riwaq-courses-notes-cache-v33-' + academic.cacheKey();
      const saved = JSON.parse(localStorage.getItem(cache) || 'null');
      if (Array.isArray(saved?.subjects) && saved.subjects.length)
        return saved.subjects.filter((subject) => subject.is_visible !== false && academic.sameScope(subject, prefs));
    } catch {}
    if (!window.RiwaqDb && document.readyState !== 'complete') {
      await new Promise((resolve) => window.addEventListener('load', resolve, { once: true }));
    }
    const db = window.RiwaqDb?.get();
    if (!db) throw Error('Academic connection unavailable');
    const response = await db
      .from('subjects')
      .select('id,name,university_id,academic_department_id,academic_stage_id,study_shift,group_code')
      .eq('is_visible', true)
      .order('sort_order');
    if (response.error) throw response.error;
    return (response.data || []).filter((subject) => academic.sameScope(subject, prefs));
  }

  async function syncSubject(task = null) {
    const revision = ++editorRevision;
    const linked = editor.kind.value === 'subject';
    const visible = editor.kind.value !== 'custom';
    subjectField.hidden = !visible;
    editor.subject.disabled = true;
    editor.subject.required = linked;
    editor.subject.replaceChildren(new Option('اختر المادة', ''));
    select('subject-status').textContent = visible ? 'جارٍ تحميل المواد…' : '';
    select('save').disabled = linked || (visible && Boolean(task?.subjectId));
    if (!visible) return;

    try {
      subjectRequest ||= loadSubjects();
      const subjects = await subjectRequest;
      if (revision !== editorRevision) return;
      for (const subject of subjects) editor.subject.add(new Option(subject.name, subject.id));
      select('subject-status').textContent = subjects.length ? '' : 'ماكو مواد منشورة لمسارك حاليًا.';
    } catch {
      subjectRequest = null;
      if (revision !== editorRevision) return;
      select('subject-status').textContent = 'تعذّر تحميل المواد. أعد اختيار نوع المهمة للمحاولة.';
    }
    if (task?.subjectId) {
      if (![...editor.subject.options].some((option) => option.value === String(task.subjectId))) {
        editor.subject.add(new Option(task.subjectName || 'المادة المحفوظة', task.subjectId));
      }
      editor.subject.value = task.subjectId;
    }
    editor.subject.disabled = editor.subject.options.length < 2;
    select('save').disabled = linked && editor.subject.disabled;
  }

  function openEditor(task = null) {
    editing = task?.id ?? null;
    editor.kind.value = Object.hasOwn(labels, task?.kind) ? task.kind : 'custom';
    editor.text.value = task?.text || '';
    editor.due.value = task ? task.due || '' : dateKey.format(new Date());
    select('save').textContent = editing === null ? 'حفظ المهمة' : 'حفظ التعديل';
    form.hidden = false;
    select('new').setAttribute('aria-expanded', 'true');
    syncSubject(task);
    editor.text.focus();
  }

  function closeEditor() {
    editorRevision++;
    editing = null;
    form.hidden = true;
    select('new').setAttribute('aria-expanded', 'false');
    select('new').focus({ preventScroll: true });
  }

  function setFilter(value) {
    filter = value;
    for (const button of filters) {
      button.setAttribute('aria-pressed', String(button.dataset.taskFilter === filter));
    }
    render();
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = editor.text.value.trim();
    const subjectId = editor.subject.disabled ? '' : editor.subject.value;
    if (!text || (editor.kind.value === 'subject' && !subjectId)) return;
    const items = read();
    const previous = items.find((item) => item.id === editing);
    if (editing !== null && !previous) {
      closeEditor();
      tasks = items;
      render();
      notify('حُذفت هذه المهمة من نافذة أخرى.');
      return;
    }
    const item = {
      ...previous,
      id: previous?.id ?? (globalThis.crypto?.randomUUID?.() || Date.now().toString(36)),
      text,
      kind: editor.kind.value,
      due: editor.due.value,
      done: previous?.done || false,
      subjectId: subjectId || null,
      subjectName: subjectId ? editor.subject.selectedOptions[0].text : null,
      updatedAt: new Date().toISOString(),
    };
    deleted = null;
    if (!save(previous ? items.map((entry) => entry.id === editing ? item : entry) : [item, ...items], item.id)) return;
    closeEditor();
    setFilter('all');
    notify(previous ? 'حُفظ التعديل.' : 'أضفنا المهمة إلى قائمتك.');
  });

  undo.addEventListener('click', () => {
    if (!deleted) return;
    const { task, index } = deleted;
    task.updatedAt = new Date().toISOString();
    clearTombstone(task.id);
    const items = read();
    if (!items.some((item) => item.id === task.id)) items.splice(index, 0, task);
    if (!save(items, task.id)) return;
    deleted = null;
    render(task.id);
    notify('استرجعنا المهمة.');
  });

  select('new').addEventListener('click', () => form.hidden ? openEditor() : closeEditor());
  select('cancel').addEventListener('click', closeEditor);
  editor.kind.addEventListener('change', () => syncSubject());
  for (const button of filters)
    button.addEventListener('click', () => setFilter(button.dataset.taskFilter));
  window.addEventListener('storage', (event) => {
    if (event.key !== key && event.key !== null) return;
    tasks = read();
    render();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) syncCloudTasks().then(() => render()).catch(() => render());
  });
  window.addEventListener('online', () => syncCloudTasks().then(() => { cloudStatus('تمت مزامنة مهامك مع حسابك.'); render(); }).catch(() => {}));
  await syncCloudTasks().catch(error => console.warn('[Riwaq] task cloud sync unavailable:', error?.message || error));
  render();
})();
