(() => {
  'use strict';
  let catalog;
  function load(db) {
    if (!catalog) {
      catalog = Promise.all([
        db.from('riwaq_universities').select('id,name').eq('active', true).order('name'),
        db.from('academic_departments').select('id,name,university_id').order('name'),
        db.from('academic_stages').select('id,name,department_id').order('sort_order'),
        db.from('riwaq_rooms').select('id,name,department_id,university_id,active').order('name'),
      ])
        .then((results) => {
          const failure = results.find((result) => result.error);
          if (failure) throw failure.error;
          const [universities, departments, stages, rooms] = results.map(
            (result) => result.data || [],
          );
          const university = universities.find((item) => item.name === 'جامعة الشيخ الطوسي');
          const belongs = (item) =>
            !university || !item.university_id || item.university_id === university.id;
          return { departments: departments.filter(belongs), stages, rooms: rooms.filter(belongs) };
        })
        .catch((error) => {
          catalog = null;
          throw error;
        });
    }
    return catalog;
  }
  for (const event of ['riwaq:admin-ready', 'riwaq:rooms-changed', 'riwaq:structure-changed'])
    document.addEventListener(event, () => {
      catalog = null;
    });
  const controllers = new WeakMap();
  async function mount(form, db) {
    let lookup = await load(db);
    if (controllers.has(form)) return controllers.get(form);
    const root = form.querySelector('[data-audience]');
    const preview = form.querySelector('[data-audience-preview]');
    root.append(document.getElementById('riwaq-audience-template').content.cloneNode(true));
    const fields = Object.fromEntries(
      [...root.querySelectorAll('select,input')].map((field) => [field.name, field]),
    );
    const modes = {
      all: [],
      department: ['department_id', 'shift'],
      shift: ['shift'],
      room: ['room_id', 'shift'],
      advanced: ['department_id', 'stage_id', 'shift', 'group_code'],
    };
    const keys = ['department_id', 'stage_id', 'shift', 'group_code', 'room_id'];
    let disabled = false;
    let savedUniversity = null;
    let defaults = {};
    function fill(key, rows, empty, selected = fields[key].value) {
      const field = fields[key];
      field.replaceChildren(
        new Option(empty, ''),
        ...rows.map((item) => new Option(item.name, item.id)),
      );
      if (selected && !rows.some((item) => item.id === selected))
        field.add(new Option('اختيار سابق', selected));
      field.value = selected || '';
    }
    fill('department_id', lookup.departments, 'اختر القسم');
    fill('stage_id', lookup.stages, 'كل المراحل');
    function fillRooms() {
      const roomName = (room) =>
        [room.name, lookup.departments.find((dep) => dep.id === room.department_id)?.name]
          .filter(Boolean)
          .join(' · ');
      fill(
        'room_id',
        lookup.rooms
          .filter((room) => room.active !== false)
          .map((room) => ({
            ...room,
            name: roomName(room),
          })),
        'اختر القاعة',
      );
    }
    fillRooms();
    document.addEventListener('riwaq:rooms-changed', async () => {
      try {
        lookup = await load(db);
        fillRooms();
      } catch {
        /* Keep the current form if the refresh fails. */
      }
    });
    function refresh() {
      const active = modes[fields.audience_mode.value] || [];
      fields.audience_mode.disabled = disabled;
      for (const key of keys) {
        const visible = !disabled && active.includes(key);
        fields[key].closest('label').hidden = !visible;
        fields[key].disabled = !visible;
      }
      fields.department_id.required =
        !disabled && ['department', 'advanced'].includes(fields.audience_mode.value);
      fields.room_id.required = !disabled && fields.audience_mode.value === 'room';
      fields.shift.required = !disabled && fields.audience_mode.value === 'shift';
      fields.shift.options[0].text = fields.shift.required ? 'اختر نوع الدوام' : 'الصباحي والمسائي';
      root.hidden = disabled;
      if (preview) {
        preview.hidden = disabled;
        if (!disabled) {
          try { preview.textContent = 'الجمهور: ' + describe(read()); }
          catch (error) { preview.textContent = error.message; }
        }
      }
    }
    function set(row = {}) {
      const { department_id, stage_id, group_code, room_id, shift } = row;
      savedUniversity = row.university_id || null;
      fields.audience_mode.value = room_id
        ? 'room'
        : stage_id || group_code
          ? 'advanced'
          : department_id
            ? 'department'
            : shift
              ? 'shift'
              : 'all';
      fill('department_id', lookup.departments, 'اختر القسم', department_id);
      fill(
        'stage_id',
        lookup.stages.filter((stage) => !department_id || stage.department_id === department_id),
        'كل المراحل',
        stage_id,
      );
      for (const key of keys) {
        if (
          key === 'room_id' &&
          row[key] &&
          !Array.from(fields[key].options).some((option) => option.value === row[key])
        )
          fields[key].add(new Option('قاعة محفوظة سابقًا', row[key]));
        fields[key].value = row[key] || '';
      }
      refresh();
    }
    root.addEventListener('change', (event) => {
      if (event.target === fields.audience_mode) {
        savedUniversity = null;
        keys.forEach((key) => {
          fields[key].value = '';
        });
      }
      if (event.target === fields.department_id) {
        savedUniversity = null;
        fill(
          'stage_id',
          lookup.stages.filter(
            (stage) =>
              !fields.department_id.value || stage.department_id === fields.department_id.value,
          ),
          'كل المراحل',
          '',
        );
      }
      refresh();
    });
    fields.group_code.addEventListener('input', refresh);
    form.addEventListener('reset', () =>
      queueMicrotask(() => {
        if (!form.elements.id.value) set(defaults);
      }),
    );
    function read() {
      const row = Object.fromEntries(
        keys.map((key) => [key, (!fields[key].disabled && fields[key].value.trim()) || null]),
      );
      if (['department', 'advanced'].includes(fields.audience_mode.value) && !row.department_id)
        throw Error('اختر القسم المستهدف.');
      if (fields.audience_mode.value === 'room' && !row.room_id)
        throw Error('اختر القاعة المستهدفة.');
      if (fields.audience_mode.value === 'shift' && !row.shift)
        throw Error('اختر نوع الدوام المستهدف.');
      row.university_id = savedUniversity;
      const room = lookup.rooms.find((item) => item.id === row.room_id);
      if (row.room_id && !room) throw Error('القاعة المختارة غير متوفرة.');
      if (room) {
        row.department_id = room.department_id || null;
        row.university_id = room.university_id || null;
      }
      const dep = lookup.departments.find((item) => item.id === row.department_id);
      if (dep?.university_id) row.university_id = dep.university_id;
      if (row.group_code) row.group_code = row.group_code.toUpperCase();
      return row;
    }

    function describe(row) {
      const name = (rows, id, fallback) => id && (rows.find((item) => item.id === id)?.name || fallback);
      const shift = { morning: 'صباحي', evening: 'مسائي' };
      const labels = [
        name(lookup.departments, row.department_id, 'القسم المحدد'),
        name(lookup.stages, row.stage_id, 'المرحلة المحددة'),
        shift[row.shift],
        row.group_code && 'المجموعة ' + row.group_code,
        row.room_id && 'القاعة ' + name(lookup.rooms, row.room_id, 'المحددة'),
      ];
      return labels.filter(Boolean).join(' · ') || 'جميع الطلاب';
    }

    const api = {
      set,
      setDefault(row = {}) {
        defaults = row;
        set(defaults);
      },
      disable(value) {
        disabled = value;
        refresh();
      },
      read,
      describe,
    };
    controllers.set(form, api);
    set();
    return api;
  }
  window.RiwaqAudience = { mount, load };
})();
