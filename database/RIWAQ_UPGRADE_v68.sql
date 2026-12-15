-- Riwaq v68. Apply to v63 after a database backup.
begin;

alter table public.riwaq_delegations add column if not exists expires_at timestamptz;
alter table public.riwaq_delegations drop constraint if exists riwaq_delegations_permission_check;
alter table public.riwaq_delegations add constraint riwaq_delegations_permission_check check (
  permission in ('events','resources','announcements','assignments','exams','timetable',
    'rooms','materials','notes','review','reports','services','study_moderation')
);
drop policy if exists riwaq46_self_delegations on public.riwaq_delegations;
create policy riwaq46_self_delegations on public.riwaq_delegations for select to authenticated
using (user_id = auth.uid() and (expires_at is null or expires_at > now()));

create or replace function public.riwaq_can_action(
  p_permission text, p_action text, p_university uuid default null,
  p_department uuid default null, p_stage uuid default null,
  p_shift text default null, p_group text default null
) returns boolean language sql stable security definer set search_path = '' as $$
  select public.riwaq_is_owner() or exists (
    select 1 from public.riwaq_delegations d
    where d.user_id = auth.uid() and d.enabled and d.permission = p_permission
      and (d.expires_at is null or d.expires_at > now())
      and case p_action when 'view' then d.can_view when 'create' then d.can_create
        when 'update' then d.can_update when 'hide' then d.can_hide
        when 'delete' then d.can_delete else false end
      and (d.university_id is null or d.university_id = p_university)
      and (d.department_id is null or d.department_id = p_department)
      and (d.stage_id is null or d.stage_id = p_stage)
      and (d.shift is null or d.shift = p_shift)
      and (d.group_code is null or d.group_code = p_group)
  );
$$;

create or replace function public.riwaq_can(
  p_permission text, p_university uuid default null, p_department uuid default null,
  p_stage uuid default null, p_shift text default null, p_group text default null
) returns boolean language sql stable security definer set search_path = '' as $$
  select public.riwaq_is_owner() or exists (
    select 1 from public.riwaq_delegations d
    where d.user_id = auth.uid() and d.enabled and d.permission = p_permission
      and (d.expires_at is null or d.expires_at > now())
      and (d.can_view or d.can_create or d.can_update or d.can_hide or d.can_delete)
      and (d.university_id is null or d.university_id = p_university)
      and (d.department_id is null or d.department_id = p_department)
      and (d.stage_id is null or d.stage_id = p_stage)
      and (d.shift is null or d.shift = p_shift)
      and (d.group_code is null or d.group_code = p_group)
  );
$$;

-- Preserve publication privileges held before the distinction between edit and publish.
do $$ begin
  if not exists (
    select 1 from pg_policies where schemaname = 'public' and tablename = 'weekly_schedule_slots'
      and policyname = 'riwaq68_weekly_publish_insert'
  ) then
    update public.riwaq_delegations set can_hide = true
    where permission = 'timetable' and (can_create or can_update or can_delete);
  end if;
end $$;
drop policy if exists riwaq68_weekly_publish_insert on public.weekly_schedule_slots;
create policy riwaq68_weekly_publish_insert on public.weekly_schedule_slots as restrictive for insert
to authenticated with check (public.riwaq_can_action('timetable','hide',
  university_id,academic_department_id,academic_stage_id,study_shift,group_code));
drop policy if exists riwaq68_weekly_publish_update on public.weekly_schedule_slots;
create policy riwaq68_weekly_publish_update on public.weekly_schedule_slots as restrictive for update
to authenticated using (public.riwaq_can_action('timetable','hide',
  university_id,academic_department_id,academic_stage_id,study_shift,group_code))
with check (public.riwaq_can_action('timetable','hide',
  university_id,academic_department_id,academic_stage_id,study_shift,group_code));
drop policy if exists riwaq68_weekly_publish_delete on public.weekly_schedule_slots;
create policy riwaq68_weekly_publish_delete on public.weekly_schedule_slots as restrictive for delete
to authenticated using (public.riwaq_can_action('timetable','hide',
  university_id,academic_department_id,academic_stage_id,study_shift,group_code));
revoke execute on function public.riwaq_save_weekly_v56(uuid,jsonb,jsonb) from public, anon, authenticated;

create or replace function public.riwaq_group_access_v68(p_group uuid, p_action text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.academic_groups g
    join public.academic_stages s on s.id = g.stage_id
    join public.academic_departments d on d.id = s.department_id
    where g.id = p_group and (
      case when p_action = 'draft' then
        public.riwaq_can_action('timetable','create',d.university_id,d.id,s.id,g.shift,g.code) or
        public.riwaq_can_action('timetable','update',d.university_id,d.id,s.id,g.shift,g.code) or
        public.riwaq_can_action('timetable','delete',d.university_id,d.id,s.id,g.shift,g.code)
      when p_action = 'read' then public.riwaq_can('timetable',d.university_id,d.id,s.id,g.shift,g.code)
      else public.riwaq_can_action('timetable','hide',d.university_id,d.id,s.id,g.shift,g.code) end
    )
  );
$$;
revoke all on function public.riwaq_group_access_v68(uuid,text) from public, anon;
grant execute on function public.riwaq_group_access_v68(uuid,text) to authenticated;
drop policy if exists riwaq68_draft_read on public.riwaq_weekly_drafts;
create policy riwaq68_draft_read on public.riwaq_weekly_drafts for select to authenticated
using (public.riwaq_group_access_v68(group_id,'read'));
drop policy if exists riwaq68_draft_create on public.riwaq_weekly_drafts;
create policy riwaq68_draft_create on public.riwaq_weekly_drafts for insert to authenticated
with check (public.riwaq_group_access_v68(group_id,'draft'));
drop policy if exists riwaq68_draft_update on public.riwaq_weekly_drafts;
create policy riwaq68_draft_update on public.riwaq_weekly_drafts for update to authenticated
using (public.riwaq_group_access_v68(group_id,'draft'))
with check (public.riwaq_group_access_v68(group_id,'draft'));
drop policy if exists riwaq68_version_read on public.riwaq_weekly_versions;
create policy riwaq68_version_read on public.riwaq_weekly_versions for select to authenticated
using (public.riwaq_group_access_v68(group_id,'read'));

alter table public.riwaq_weekly_drafts add column if not exists author_id uuid;
create or replace function public.riwaq_draft_author_v68()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.author_id := auth.uid();
  return new;
end;
$$;
drop trigger if exists riwaq68_draft_author on public.riwaq_weekly_drafts;
create trigger riwaq68_draft_author before insert or update on public.riwaq_weekly_drafts
for each row execute function public.riwaq_draft_author_v68();

create or replace function public.riwaq_timetable_actor_v68(p_actor uuid, p_action text,
 p_university uuid,p_department uuid,p_stage uuid,p_shift text,p_group text)
returns boolean language sql stable security definer set search_path = '' as $$
 select exists (select 1 from public.riwaq_site_owner o where o.user_id=p_actor) or exists (
  select 1 from public.riwaq_delegations d where d.user_id=p_actor and d.enabled
    and d.permission='timetable' and (d.expires_at is null or d.expires_at>now())
    and case p_action when 'create' then d.can_create when 'update' then d.can_update
      when 'delete' then d.can_delete else false end
    and (d.university_id is null or d.university_id=p_university)
    and (d.department_id is null or d.department_id=p_department)
    and (d.stage_id is null or d.stage_id=p_stage)
    and (d.shift is null or d.shift=p_shift)
    and (d.group_code is null or d.group_code=p_group)
 );
$$;
revoke all on function public.riwaq_timetable_actor_v68(uuid,text,uuid,uuid,uuid,text,text) from public,anon,authenticated;

CREATE OR REPLACE FUNCTION public.riwaq_apply_weekly_v68(p_group uuid, p_rows jsonb, p_expected jsonb, p_actor uuid)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    track record;
    entry record;
    original public.weekly_schedule_slots%ROWTYPE;
    replacement public.weekly_schedule_slots%ROWTYPE;
    staged jsonb := '[]'::jsonb;
    removed uuid[] := ARRAY[]::uuid[];
    remove_id uuid;
    changed integer := 0;
    may_create boolean;
    may_update boolean;
    may_delete boolean;
BEGIN
    IF (SELECT auth.uid()) IS NULL THEN
        RAISE EXCEPTION 'يلزم تسجيل الدخول.' USING ERRCODE = '42501';
    END IF;
    IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array'
        OR jsonb_typeof(p_expected) IS DISTINCT FROM 'array'
        OR jsonb_array_length(p_rows) > 120
    THEN RAISE EXCEPTION 'بيانات الجدول غير صالحة.'; END IF;

    LOCK TABLE public.weekly_schedule_slots IN SHARE ROW EXCLUSIVE MODE;

    SELECT g.id, g.code, g.shift, g.stage_id, s.department_id, d.university_id
      INTO track
      FROM public.academic_groups g
      JOIN public.academic_stages s ON s.id = g.stage_id
      JOIN public.academic_departments d ON d.id = s.department_id
      WHERE g.id = p_group AND g.active AND s.active AND d.active;
    IF NOT FOUND THEN RAISE EXCEPTION 'المجموعة غير موجودة أو غير مفعّلة.'; END IF;

    may_create := public.riwaq_timetable_actor_v68(p_actor,'create',track.university_id,track.department_id,track.stage_id,track.shift,track.code);
    may_update := public.riwaq_timetable_actor_v68(p_actor,'update',track.university_id,track.department_id,track.stage_id,track.shift,track.code);
    may_delete := public.riwaq_timetable_actor_v68(p_actor,'delete',track.university_id,track.department_id,track.stage_id,track.shift,track.code);
    IF NOT (may_create OR may_update OR may_delete) THEN
        RAISE EXCEPTION 'لا تملك صلاحية تغيير جدول هذه المجموعة.' USING ERRCODE = '42501';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.weekly_schedule_slots w
        WHERE w.academic_group_id IS NULL AND w.group_code = track.code
          AND w.academic_department_id = track.department_id AND w.academic_stage_id = track.stage_id
          AND w.study_shift = track.shift
    ) THEN RAISE EXCEPTION 'توجد فترات قديمة لهذا المسار دون معرّف مجموعة. افحص الربط قبل تعديلها.'; END IF;

    IF jsonb_array_length(p_expected) <> (SELECT count(*) FROM public.weekly_schedule_slots WHERE academic_group_id = p_group)
       OR EXISTS (
           SELECT 1 FROM public.weekly_schedule_slots w
           WHERE w.academic_group_id = p_group AND NOT EXISTS (
               SELECT 1 FROM jsonb_to_recordset(p_expected) AS e(id uuid, updated_at timestamptz)
               WHERE e.id = w.id AND e.updated_at = w.updated_at
           )
       )
    THEN RAISE EXCEPTION 'تغيّر الجدول منذ فتحه. حدّث الصفحة ثم أعد التعديل.' USING ERRCODE = '40001'; END IF;

    IF EXISTS (
        SELECT 1
        FROM jsonb_to_recordset(p_rows) AS r(id uuid, day_of_week integer, slot_order integer)
        GROUP BY r.day_of_week, r.slot_order HAVING count(*) > 1
    ) OR EXISTS (
        SELECT 1 FROM jsonb_to_recordset(p_rows) AS r(id uuid)
        WHERE r.id IS NOT NULL GROUP BY r.id HAVING count(*) > 1
    ) THEN RAISE EXCEPTION 'هناك فترة مكررة في الجدول.'; END IF;

    FOR entry IN
        SELECT * FROM jsonb_to_recordset(p_rows) AS r(
            id uuid, day_of_week smallint, slot_order smallint, slot_type text, title text,
            subject_id uuid, doctor_name text, start_time time, end_time time,
            room text, room_id uuid, card_color text, keep boolean
        )
    LOOP
        IF entry.day_of_week IS NULL OR entry.day_of_week NOT BETWEEN 0 AND 6
           OR entry.slot_order IS NULL OR entry.slot_order NOT BETWEEN 1 AND 120
           OR entry.slot_type IS NULL OR entry.slot_type NOT IN ('lecture', 'break', 'off')
        THEN RAISE EXCEPTION 'اليوم أو ترتيب الفترة أو نوعها غير صالح.'; END IF;

        SELECT * INTO original FROM public.weekly_schedule_slots w
        WHERE w.id = entry.id AND w.academic_group_id = p_group;
        IF entry.id IS NOT NULL AND NOT FOUND THEN
            RAISE EXCEPTION 'الفترة لا تتبع هذه المجموعة.' USING ERRCODE = '42501';
        END IF;
        IF entry.keep IS TRUE THEN
            IF entry.id IS NULL OR entry.day_of_week IS DISTINCT FROM original.day_of_week
                OR entry.slot_order IS DISTINCT FROM original.slot_order
            THEN RAISE EXCEPTION 'موقع الفترة المحفوظة لا يطابق الجدول.'; END IF;
            CONTINUE;
        END IF;
        IF entry.subject_id IS NOT NULL AND entry.subject_id IS DISTINCT FROM original.subject_id AND NOT EXISTS (
            SELECT 1 FROM public.subjects s WHERE s.id = entry.subject_id
              AND s.academic_department_id = track.department_id AND s.academic_stage_id = track.stage_id
              AND s.study_shift = track.shift AND (s.group_code IS NULL OR s.group_code = track.code)
        ) THEN RAISE EXCEPTION 'المادة لا تتبع مسار المجموعة.'; END IF;
        IF entry.room_id IS NOT NULL AND entry.room_id IS DISTINCT FROM original.room_id AND NOT EXISTS (
            SELECT 1 FROM public.riwaq_rooms r WHERE r.id = entry.room_id AND r.active
        ) THEN RAISE EXCEPTION 'القاعة غير مفعّلة.'; END IF;

        replacement := original;
        replacement.id := coalesce(entry.id, gen_random_uuid());
        replacement.academic_group_id := p_group;
        replacement.group_code := track.code;
        replacement.academic_department_id := track.department_id;
        replacement.academic_stage_id := track.stage_id;
        replacement.university_id := track.university_id;
        replacement.study_shift := track.shift;
        replacement.day_of_week := entry.day_of_week;
        replacement.slot_order := entry.slot_order;
        replacement.slot_type := entry.slot_type;
        replacement.title := left(btrim(coalesce(entry.title, '')), 120);
        replacement.subject_id := entry.subject_id;
        replacement.doctor_name := nullif(left(btrim(coalesce(entry.doctor_name, '')), 100), '');
        replacement.start_time := entry.start_time;
        replacement.end_time := entry.end_time;
        replacement.room := nullif(left(btrim(coalesce(entry.room, '')), 100), '');
        replacement.location := coalesce(replacement.room, '');
        replacement.room_id := entry.room_id;
        replacement.card_color := entry.card_color;
        replacement.is_visible := coalesce(original.is_visible, true);
        replacement.notes := coalesce(original.notes, '');
        replacement.created_at := coalesce(original.created_at, now());
        replacement.updated_at := original.updated_at;

        IF entry.id IS NULL THEN
            IF NOT may_create THEN RAISE EXCEPTION 'لا تملك صلاحية إضافة فترة.' USING ERRCODE = '42501'; END IF;
        ELSIF to_jsonb(replacement) IS NOT DISTINCT FROM to_jsonb(original) THEN
            CONTINUE;
        ELSE
            IF NOT may_update THEN RAISE EXCEPTION 'لا تملك صلاحية تعديل فترة محفوظة.' USING ERRCODE = '42501'; END IF;
            removed := array_append(removed, original.id);
        END IF;
        replacement.updated_at := clock_timestamp();
        staged := staged || jsonb_build_array(to_jsonb(replacement));
    END LOOP;

    FOR remove_id IN SELECT w.id FROM public.weekly_schedule_slots w
        WHERE w.academic_group_id = p_group AND NOT EXISTS (
            SELECT 1 FROM jsonb_to_recordset(p_rows) AS r(id uuid) WHERE r.id = w.id
        )
    LOOP
        IF NOT may_delete THEN RAISE EXCEPTION 'لا تملك صلاحية حذف فترة.' USING ERRCODE = '42501'; END IF;
        removed := array_append(removed, remove_id);
        changed := changed + 1;
    END LOOP;

    -- Reinsert only changed rows, preserving their identifiers and creation time.
    -- Validates the final layout without comparing it with its own superseded slots.
    DELETE FROM public.weekly_schedule_slots WHERE id = ANY(removed);
    INSERT INTO public.weekly_schedule_slots
    SELECT * FROM jsonb_populate_recordset(NULL::public.weekly_schedule_slots, staged);
    RETURN changed + jsonb_array_length(staged);
END;
$$;
revoke all on function public.riwaq_apply_weekly_v68(uuid,jsonb,jsonb,uuid) from public,anon,authenticated;

alter table public.riwaq_notifications add column if not exists schedule_slot_id uuid;
alter table public.riwaq_notifications add column if not exists schedule_change boolean not null default false;
alter table public.riwaq_notifications add column if not exists schedule_revision uuid;

create or replace function public.riwaq_publish_weekly_v58(
  p_group uuid, p_rows jsonb, p_expected jsonb, p_draft_revision uuid default null
) returns integer language plpgsql security definer set search_path = '' as $$
declare
  prior jsonb;
  changed integer;
  first_slot uuid;
  changes text;
  v_group record;
  actor uuid := auth.uid();
begin
  if not public.riwaq_group_access_v68(p_group,'publish') then
    raise exception 'تحتاج إذن نشر جدول هذه المجموعة.' using errcode = '42501';
  end if;
  lock table public.weekly_schedule_slots in share row exclusive mode;
  if p_draft_revision is not null then
    select author_id into actor from public.riwaq_weekly_drafts where group_id = p_group
      and revision = p_draft_revision and slots = p_rows and expected = p_expected for update;
    if not found then raise exception 'تغيّرت المسودة. افتحها من جديد.' using errcode = '40001'; end if;
    if actor is null then select user_id into actor from public.riwaq_site_owner limit 1; end if;
  end if;
  select g.code,g.shift,s.id stage_id,d.id department_id,d.university_id into strict v_group
    from public.academic_groups g join public.academic_stages s on s.id=g.stage_id
    join public.academic_departments d on d.id=s.department_id where g.id=p_group;
  select coalesce(jsonb_agg(to_jsonb(w) order by w.day_of_week,w.slot_order),'[]'::jsonb)
    into prior from public.weekly_schedule_slots w where w.academic_group_id = p_group;
  changed := public.riwaq_apply_weekly_v68(p_group,p_rows,p_expected,actor);
  if changed > 0 then
    insert into public.riwaq_weekly_versions(group_id,slots) values(p_group,prior);
    with old_slots as (
      select w.* from jsonb_populate_recordset(null::public.weekly_schedule_slots,prior) w
      where w.is_visible and w.slot_type='lecture'
    ), new_slots as (
      select w.* from public.weekly_schedule_slots w
      where w.academic_group_id=p_group and w.is_visible and w.slot_type='lecture'
    ), diff as (
      select n.id, coalesce(n.day_of_week,o.day_of_week) day_index, coalesce(n.slot_order,o.slot_order) slot_index,
        (case when n.id is null then 'أُلغيت ' when o.id is null then 'أُضيفت ' else '' end) ||
        coalesce(nullif(n.title,''),sn.name,nullif(o.title,''),so.name,'محاضرة') || ' · ' ||
        (array['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'])[
          coalesce(n.day_of_week,o.day_of_week)+1] ||
        case when o.id is null or n.id is null then ' · ' || left(coalesce(n.start_time,o.start_time)::text,5)
        else concat(
          case when n.day_of_week is distinct from o.day_of_week then
            ' · من يوم ' || (array['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'])[o.day_of_week+1] end,
          case when n.start_time is distinct from o.start_time then
            ' · من ' || left(o.start_time::text,5) || ' إلى ' || left(n.start_time::text,5) end,
          case when n.end_time is distinct from o.end_time then
            ' · وقت الانتهاء ' || left(o.end_time::text,5) || ' ← ' || left(n.end_time::text,5) end,
          case when n.room is distinct from o.room then
            ' · القاعة من ' || coalesce(nullif(o.room,''),'غير محددة') || ' إلى ' || coalesce(nullif(n.room,''),'غير محددة') end,
          case when (n.title,n.subject_id) is distinct from (o.title,o.subject_id) then ' · تغير عنوان المحاضرة' end,
          case when n.doctor_name is distinct from o.doctor_name then ' · تغير المدرّس' end
        ) end line
      from old_slots o full join new_slots n on o.id=n.id
      left join public.subjects sn on sn.id=n.subject_id left join public.subjects so on so.id=o.subject_id
      where o.id is null or n.id is null or
        (o.day_of_week,o.start_time,o.end_time,o.room,o.title,o.subject_id,o.doctor_name)
        is distinct from (n.day_of_week,n.start_time,n.end_time,n.room,n.title,n.subject_id,n.doctor_name)
    )
    select left(string_agg(line,E'\n' order by day_index,slot_index),4800),
      (array_agg(id order by day_index,slot_index) filter(where id is not null))[1]
      into changes,first_slot from diff;
    if changes is not null then
      insert into public.riwaq_notifications(title,body,kind,university_id,department_id,stage_id,shift,
        group_code,published,publish_at,schedule_slot_id,schedule_change,schedule_revision)
      values('تم تحديث الجدول','المجموعة ' || v_group.code || E'\n' || changes,
        'notice',v_group.university_id,v_group.department_id,v_group.stage_id,v_group.shift,
        v_group.code,true,now(),first_slot,true,p_draft_revision);
    end if;
  end if;
  if p_draft_revision is not null then
    delete from public.riwaq_weekly_drafts where group_id=p_group and revision=p_draft_revision;
  end if;
  return changed;
end;
$$;

-- Typed references and campus content share one publishing workflow.
create or replace function public.riwaq_feature_module_v68(p_kind text)
returns text language sql immutable set search_path = '' as $$
  select case p_kind
    when 'hours' then 'timetable' when 'lecture' then 'timetable' when 'makeup' then 'timetable'
    when 'lab' then 'timetable' when 'room' then 'rooms'
    when 'exam' then 'exams' when 'assignment' then 'assignments'
    when 'chapter' then 'materials' when 'file' then 'notes'
    when 'paper' then 'resources' when 'quiz' then 'resources' when 'term' then 'resources'
    when 'resource' then 'resources' when 'archive' then 'resources'
    when 'qa' then 'study_moderation' when 'summary' then 'study_moderation'
    when 'session' then 'study_moderation'
    when 'service' then 'services' when 'deadline' then 'services' when 'footer' then 'services'
  end;
$$;
create table if not exists public.riwaq_study_content (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (public.riwaq_feature_module_v68(kind) is not null),
  university_id uuid references public.riwaq_universities(id) on delete restrict,
  department_id uuid references public.academic_departments(id) on delete restrict,
  stage_id uuid references public.academic_stages(id) on delete restrict,
  shift text check (shift is null or shift in ('morning','evening')),
  group_code text check (group_code is null or group_code ~ '^[A-Z0-9_-]{1,15}$'),
  subject_id uuid references public.subjects(id) on delete cascade,
  note_id uuid references public.notes(id) on delete cascade,
  event_id uuid references public.schedule_events(id) on delete cascade,
  room_id uuid references public.riwaq_rooms(id) on delete cascade,
  slot_id uuid,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  body text not null default '' check (char_length(body) <= 5000),
  url text check (url is null or url ~ '^https://' and char_length(url) <= 2048),
  data jsonb not null default '{}' check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 16000),
  status text not null default 'draft' check (status in ('draft','review','published')),
  starts_at timestamptz,
  updated_at timestamptz not null default now()
);
create index if not exists riwaq68_content_scope on public.riwaq_study_content (department_id,stage_id,shift,group_code,status,kind);
create index if not exists riwaq68_content_note on public.riwaq_study_content (note_id) where note_id is not null;
alter table public.riwaq_study_content enable row level security;
grant select on public.riwaq_study_content to anon,authenticated;
grant insert,update,delete on public.riwaq_study_content to authenticated;
drop policy if exists riwaq68_study_public on public.riwaq_study_content;
create policy riwaq68_study_public on public.riwaq_study_content for select to anon,authenticated using (
  status='published'
  and (kind not in ('qa','summary','session','term') or
    public.riwaq_v56_can_read_notice(university_id,department_id,stage_id,shift,group_code))
  and (subject_id is null or exists (
    select 1 from public.subjects s where s.id=subject_id and s.is_visible
  ))
  and (note_id is null or exists (
    select 1 from public.notes n where n.id=note_id and n.is_visible
  ))
);
drop policy if exists riwaq68_study_read on public.riwaq_study_content;
create policy riwaq68_study_read on public.riwaq_study_content for select to authenticated
using (public.riwaq_can(public.riwaq_feature_module_v68(kind),university_id,department_id,stage_id,shift,group_code));
drop policy if exists riwaq68_study_insert on public.riwaq_study_content;
create policy riwaq68_study_insert on public.riwaq_study_content for insert to authenticated
with check (status <> 'published' and public.riwaq_can_action(public.riwaq_feature_module_v68(kind),
  'create',university_id,department_id,stage_id,shift,group_code));
drop policy if exists riwaq68_study_update on public.riwaq_study_content;
create policy riwaq68_study_update on public.riwaq_study_content for update to authenticated
using (public.riwaq_can(public.riwaq_feature_module_v68(kind),university_id,department_id,stage_id,shift,group_code))
with check (public.riwaq_can(public.riwaq_feature_module_v68(kind),university_id,department_id,stage_id,shift,group_code));
drop policy if exists riwaq68_study_delete on public.riwaq_study_content;
create policy riwaq68_study_delete on public.riwaq_study_content for delete to authenticated
using (public.riwaq_can_action(public.riwaq_feature_module_v68(kind),'delete',university_id,department_id,stage_id,shift,group_code)
  and (status <> 'published' or public.riwaq_can_action(public.riwaq_feature_module_v68(kind),'hide',university_id,department_id,stage_id,shift,group_code)));

create or replace function public.riwaq_study_content_guard_v68()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  permitted text := public.riwaq_feature_module_v68(new.kind);
  expected_scope record;
begin
  if tg_op = 'UPDATE' then
    if row(old.id,old.kind,old.university_id,old.department_id,old.stage_id,old.shift,old.group_code)
       is distinct from row(new.id,new.kind,new.university_id,new.department_id,new.stage_id,new.shift,new.group_code) then
      raise exception 'افتح عنصرًا جديدًا لتغيير نوع المحتوى أو نطاقه.' using errcode='42501';
    end if;
    if (to_jsonb(old) - array['status','updated_at']) is distinct from (to_jsonb(new) - array['status','updated_at'])
       and not public.riwaq_can_action(permitted,'update',new.university_id,new.department_id,new.stage_id,new.shift,new.group_code) then
      raise exception 'لا تملك صلاحية تعديل هذا المحتوى.' using errcode='42501';
    end if;
    if (old.status = 'published' or new.status = 'published') and
       not public.riwaq_can_action(permitted,'hide',new.university_id,new.department_id,new.stage_id,new.shift,new.group_code) then
      raise exception 'لا تملك صلاحية نشر هذا المحتوى.' using errcode='42501';
    end if;
    if old.status is distinct from new.status and new.status = 'review' and
       not public.riwaq_can_action(permitted,'update',new.university_id,new.department_id,new.stage_id,new.shift,new.group_code)
       and not public.riwaq_can_action(permitted,'create',new.university_id,new.department_id,new.stage_id,new.shift,new.group_code) then
      raise exception 'لا تملك صلاحية إرسال هذا المحتوى للمراجعة.' using errcode='42501';
    end if;
    if old.status is distinct from new.status and new.status = 'draft' and
       not public.riwaq_can_action(permitted,'update',new.university_id,new.department_id,new.stage_id,new.shift,new.group_code)
       and not public.riwaq_can_action(permitted,'hide',new.university_id,new.department_id,new.stage_id,new.shift,new.group_code) then
      raise exception 'لا تملك صلاحية إعادة هذا المحتوى إلى المسودة.' using errcode='42501';
    end if;
  end if;
  if new.kind = 'footer' and not public.riwaq_is_owner() then
    raise exception 'إدارة التذييل للمالك.' using errcode='42501';
  end if;
  if new.department_id is not null and not exists (
    select 1 from public.academic_departments d where d.id=new.department_id
      and d.university_id is not distinct from new.university_id
  ) then raise exception 'القسم لا يطابق الجامعة.'; end if;
  if new.stage_id is not null and not exists (
    select 1 from public.academic_stages s where s.id=new.stage_id and s.department_id=new.department_id
  ) then raise exception 'المرحلة لا تتبع القسم.'; end if;
  if new.group_code is not null and not exists (
    select 1 from public.academic_groups g where g.stage_id=new.stage_id and g.shift=new.shift and g.code=new.group_code
  ) then raise exception 'المجموعة لا تتبع المرحلة والدوام.'; end if;

  if new.note_id is not null then
    select n.subject_id into expected_scope from public.notes n where n.id=new.note_id;
    if new.subject_id is distinct from expected_scope.subject_id then raise exception 'الملزمة لا تتبع المادة.'; end if;
  end if;
  if new.subject_id is not null and not exists (
    select 1 from public.subjects s where s.id=new.subject_id
      and s.academic_department_id=new.department_id and s.academic_stage_id=new.stage_id
      and s.study_shift=new.shift and (s.group_code is null or s.group_code=new.group_code)
  ) then raise exception 'المادة لا تتبع هذا المسار.'; end if;
  if new.event_id is not null and not exists (
    select 1 from public.schedule_events e where e.id=new.event_id
      and e.academic_department_id=new.department_id and e.academic_stage_id=new.stage_id
      and e.study_shift=new.shift and (e.group_code is null or e.group_code=new.group_code)
      and (new.kind not in ('exam','assignment') or e.event_type=new.kind)
  ) then raise exception 'الموعد لا يتبع هذا المسار.'; end if;
  if new.slot_id is not null and not exists (
    select 1 from public.weekly_schedule_slots w where w.id=new.slot_id and w.slot_type='lecture'
      and w.academic_department_id=new.department_id and w.academic_stage_id=new.stage_id
      and w.study_shift=new.shift and w.group_code=new.group_code
      and (new.subject_id is null or w.subject_id=new.subject_id)
  ) then raise exception 'المحاضرة لا تتبع هذه المجموعة والمادة.'; end if;
  if new.room_id is not null and not exists (
    select 1 from public.riwaq_rooms r where r.id=new.room_id
      and (r.university_id is null or r.university_id=new.university_id)
      and (r.department_id is null or r.department_id=new.department_id)
  ) then raise exception 'القاعة لا تتبع هذا النطاق.'; end if;
  if new.kind='hours' and (
    coalesce(new.data->>'day','') !~ '^[0-6]$' or
    jsonb_typeof(new.data->'active') is distinct from 'boolean' or
    coalesce(new.data->>'start','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or
    coalesce(new.data->>'end','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or
    new.data->>'start' >= new.data->>'end'
  ) then raise exception 'حدد يومًا ووقت بداية ونهاية صحيحين.'; end if;
  if (new.kind='file' and new.note_id is null) or (new.kind='room' and new.room_id is null)
     or (new.kind in ('lecture','lab') and new.slot_id is null)
     or (new.kind in ('exam','assignment') and new.event_id is null)
     or (new.kind in ('chapter','paper','quiz','term','archive','resource') and new.subject_id is null) then
    raise exception 'اختر المرجع الدراسي المطلوب.';
  end if;
  if new.kind='quiz' and (
    jsonb_typeof(new.data->'choices') is distinct from 'array'
    or jsonb_array_length(new.data->'choices') not between 2 and 5
    or coalesce(new.data->>'answer','') !~ '^[0-4]$'
    or (new.data->>'answer')::integer >= jsonb_array_length(new.data->'choices')
  ) then raise exception 'اكتب خيارات السؤال واختر الإجابة الصحيحة.'; end if;
  new.updated_at := clock_timestamp();
  return new;
end;
$$;
drop trigger if exists riwaq68_content_guard on public.riwaq_study_content;
create trigger riwaq68_content_guard before insert or update on public.riwaq_study_content
for each row execute function public.riwaq_study_content_guard_v68();
drop trigger if exists riwaq68_study_audit on public.riwaq_study_content;
create trigger riwaq68_study_audit after insert or update or delete on public.riwaq_study_content
for each row execute function public.riwaq_log_change();

create or replace function public.riwaq_schedule_notice_guard_v68()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('anon','authenticated') then
    if tg_op = 'INSERT' and (new.schedule_change or new.schedule_slot_id is not null or new.schedule_revision is not null) then
      raise exception 'إشعار الجدول ينشأ من نشر الجدول.' using errcode='42501';
    elsif tg_op = 'UPDATE' and
      (new.schedule_change,new.schedule_slot_id,new.schedule_revision) is distinct from
      (old.schedule_change,old.schedule_slot_id,old.schedule_revision) then
      raise exception 'ارتباط الإشعار بالجدول لا يتغير.' using errcode='42501';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists riwaq68_schedule_notice_guard on public.riwaq_notifications;
create trigger riwaq68_schedule_notice_guard before insert or update on public.riwaq_notifications
for each row execute function public.riwaq_schedule_notice_guard_v68();

create table if not exists public.riwaq_study_requests (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references auth.users(id) on delete cascade,
  university_id uuid references public.riwaq_universities(id) on delete restrict,
  department_id uuid not null references public.academic_departments(id) on delete restrict,
  stage_id uuid not null references public.academic_stages(id) on delete restrict,
  shift text not null check (shift in ('morning','evening')),
  group_code text not null,
  kind text not null check (kind in ('qa','summary','session','missing','quality','term')),
  subject_id uuid references public.subjects(id) on delete set null,
  note_id uuid references public.notes(id) on delete set null,
  title text not null check (char_length(btrim(title)) between 2 and 160),
  body text not null check (char_length(btrim(body)) between 2 and 3500),
  page_number integer check (page_number between 1 and 9999),
  url text check (url is null or url ~ '^https://' and char_length(url)<=2048),
  show_name boolean not null default false,
  starts_at timestamptz,
  status text not null default 'new' check (status in ('new','review','closed','approved')),
  reply text not null default '' check (char_length(reply)<=3500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.riwaq_study_requests enable row level security;
grant select on public.riwaq_study_requests to authenticated;
revoke insert,update,delete on public.riwaq_study_requests from anon,authenticated;
create index if not exists riwaq68_requests_user on public.riwaq_study_requests(author_id,created_at desc);
create index if not exists riwaq68_requests_scope on public.riwaq_study_requests(department_id,stage_id,shift,group_code,created_at desc);
drop policy if exists riwaq68_requests_read on public.riwaq_study_requests;
create policy riwaq68_requests_read on public.riwaq_study_requests for select to authenticated
using (author_id=auth.uid() or public.riwaq_can('study_moderation',university_id,department_id,stage_id,shift,group_code));

create or replace function public.riwaq_submit_request_v68(
  p_kind text,p_title text,p_body text,p_subject uuid,p_note uuid,p_page integer,
  p_url text,p_show_name boolean,p_starts timestamptz
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  track record;
  v_id uuid;
begin
  select d.university_id,d.id department_id,s.id stage_id,g.shift,g.code into track
  from public.profiles p join public.academic_groups g on g.id=p.academic_group_id
  join public.academic_stages s on s.id=g.stage_id join public.academic_departments d on d.id=s.department_id
  where p.id=auth.uid() and p.academic_stage_id=s.id and p.academic_department_id=d.id and p.study_shift=g.shift;
  if not found then raise exception 'احفظ مسارك الدراسي في حسابك أولًا.' using errcode='42501'; end if;
  if p_kind in ('qa','quality') and (p_note is null or p_page is null) then
    raise exception 'اختر الملزمة ورقم الصفحة.'; end if;
  if p_kind in ('summary','term','missing','qa','quality') and p_subject is null then
    raise exception 'اختر المادة.'; end if;
  if p_kind='session' and (p_starts is null or p_starts <= now()) then
    raise exception 'اختر موعد جلسة قادمًا.'; end if;
  if p_subject is not null and not exists (
    select 1 from public.subjects s where s.id=p_subject and s.is_visible
      and s.academic_department_id=track.department_id and s.academic_stage_id=track.stage_id
      and s.study_shift=track.shift and (s.group_code is null or s.group_code=track.code)
  ) then raise exception 'المادة غير متاحة لمسارك.' using errcode='42501'; end if;
  if p_note is not null and not exists (
    select 1 from public.notes n where n.id=p_note and n.subject_id=p_subject and n.is_visible
      and (n.group_code is null or n.group_code=track.code)
  ) then raise exception 'الملزمة غير متاحة لمسارك.' using errcode='42501'; end if;
  insert into public.riwaq_study_requests(author_id,university_id,department_id,stage_id,shift,group_code,
    kind,subject_id,note_id,title,body,page_number,url,show_name,starts_at)
  values(auth.uid(),track.university_id,track.department_id,track.stage_id,track.shift,track.code,
    p_kind,p_subject,p_note,btrim(p_title),btrim(p_body),p_page,nullif(btrim(p_url),''),
    coalesce(p_show_name,false),p_starts)
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function public.riwaq_submit_request_v68(text,text,text,uuid,uuid,integer,text,boolean,timestamptz) from public,anon;
grant execute on function public.riwaq_submit_request_v68(text,text,text,uuid,uuid,integer,text,boolean,timestamptz) to authenticated;

create or replace function public.riwaq_review_request_v68(p_id uuid,p_status text,p_reply text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  item public.riwaq_study_requests;
  v_author text;
begin
  select * into strict item from public.riwaq_study_requests where id=p_id for update;
  if not public.riwaq_can_action('study_moderation','update',item.university_id,item.department_id,item.stage_id,item.shift,item.group_code) then
    raise exception 'لا تملك صلاحية مراجعة هذا الطلب.' using errcode='42501';
  end if;
  if item.status='approved' then raise exception 'هذا الطلب اعتُمد سابقًا.'; end if;
  if p_status='approved' then
    if item.kind not in ('qa','summary','session','term') then raise exception 'هذا البلاغ خاص. أرسل الرد إلى الطالب.'; end if;
    if not public.riwaq_can_action('study_moderation','hide',item.university_id,item.department_id,item.stage_id,item.shift,item.group_code) then
      raise exception 'لا تملك صلاحية النشر.' using errcode='42501';
    end if;
    if item.kind='qa' and char_length(btrim(coalesce(p_reply,'')))<2 then raise exception 'اكتب جواب الصفحة قبل النشر.'; end if;
    if item.kind='session' and item.starts_at<=now() then raise exception 'وقت الجلسة انتهى.'; end if;
    if item.show_name then
      select coalesce(nullif(p.display_name,''),'طالب رواق') into v_author from public.profiles p where p.id=item.author_id;
    end if;
    insert into public.riwaq_study_content(kind,university_id,department_id,stage_id,shift,group_code,
      subject_id,note_id,title,body,url,data,status,starts_at)
    values(item.kind,item.university_id,item.department_id,item.stage_id,item.shift,item.group_code,
      item.subject_id,item.note_id,item.title,item.body,item.url,
      jsonb_strip_nulls(jsonb_build_object('page',item.page_number,'answer',nullif(btrim(p_reply),''),
        'author',v_author)),'published',item.starts_at);
  end if;
  update public.riwaq_study_requests set status=p_status,reply=coalesce(btrim(p_reply),''),updated_at=now()
    where id=item.id;
end;
$$;
revoke all on function public.riwaq_review_request_v68(uuid,text,text) from public,anon;
grant execute on function public.riwaq_review_request_v68(uuid,text,text) to authenticated;

create table if not exists public.riwaq_study_rsvps (
  session_id uuid not null references public.riwaq_study_content(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  primary key(session_id,user_id)
);
alter table public.riwaq_study_rsvps enable row level security;
grant select,insert,delete on public.riwaq_study_rsvps to authenticated;
drop policy if exists riwaq68_rsvp_read on public.riwaq_study_rsvps;
create policy riwaq68_rsvp_read on public.riwaq_study_rsvps for select to authenticated using (user_id=auth.uid());
drop policy if exists riwaq68_rsvp_leave on public.riwaq_study_rsvps;
create policy riwaq68_rsvp_leave on public.riwaq_study_rsvps for delete to authenticated using (user_id=auth.uid());
drop policy if exists riwaq68_rsvp_join on public.riwaq_study_rsvps;
create policy riwaq68_rsvp_join on public.riwaq_study_rsvps for insert to authenticated with check (
  user_id=auth.uid() and exists (
    select 1 from public.riwaq_study_content c join public.profiles p on p.id=auth.uid()
      join public.academic_groups g on g.id=p.academic_group_id
    where c.id=session_id and c.kind='session' and c.status='published' and c.starts_at>now()
      and (c.department_id is null or c.department_id=p.academic_department_id)
      and (c.stage_id is null or c.stage_id=p.academic_stage_id)
      and (c.shift is null or c.shift=p.study_shift) and (c.group_code is null or c.group_code=g.code)
  )
);
create or replace function public.riwaq_session_count_v68(p_id uuid)
returns bigint language sql stable security definer set search_path = '' as $$
  select count(*) from public.riwaq_study_rsvps r join public.riwaq_study_content c on c.id=r.session_id
    where c.id=p_id and c.kind='session' and c.status='published';
$$;
revoke all on function public.riwaq_session_count_v68(uuid) from public;
grant execute on function public.riwaq_session_count_v68(uuid) to anon,authenticated;



alter table public.riwaq_notifications add column if not exists study_subject_id uuid references public.subjects(id) on delete cascade;
alter table public.riwaq_notifications add column if not exists study_note_id uuid references public.notes(id) on delete cascade;
create unique index if not exists riwaq68_note_notice_once on public.riwaq_notifications(study_note_id) where study_note_id is not null;

create or replace function public.riwaq_note_notice_v68()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  lesson public.subjects;
begin
  if auth.uid() is null or not new.is_visible then return new; end if;
  if tg_op='UPDATE' and old.is_visible then return new; end if;
  select * into lesson from public.subjects where id=new.subject_id and is_visible;
  if not found then return new; end if;
  insert into public.riwaq_notifications(title,body,kind,university_id,department_id,stage_id,shift,
    group_code,published,publish_at,study_subject_id,study_note_id)
  values('ملزمة جديدة',left(lesson.name||' · '||new.title,5000),'notice',
    coalesce(new.university_id,lesson.university_id),coalesce(new.academic_department_id,lesson.academic_department_id),
    coalesce(new.academic_stage_id,lesson.academic_stage_id),coalesce(new.study_shift,lesson.study_shift),
    coalesce(new.group_code,lesson.group_code),true,now(),lesson.id,new.id)
  on conflict (study_note_id) where study_note_id is not null do nothing;
  return new;
end;
$$;
drop trigger if exists riwaq68_note_notice on public.notes;
create trigger riwaq68_note_notice after insert or update of is_visible on public.notes
for each row execute function public.riwaq_note_notice_v68();

create table if not exists public.riwaq_study_alert_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  schedule boolean not null default true,
  subjects uuid[] not null default '{}' check (cardinality(subjects)<=250),
  quiet_start time, quiet_end time,
  check ((quiet_start is null)=(quiet_end is null))
);
alter table public.riwaq_study_alert_preferences enable row level security;
grant select,insert,update on public.riwaq_study_alert_preferences to authenticated;
drop policy if exists riwaq68_alerts_own on public.riwaq_study_alert_preferences;
create policy riwaq68_alerts_own on public.riwaq_study_alert_preferences for all to authenticated
using (user_id=auth.uid()) with check (user_id=auth.uid());
create or replace function public.riwaq_push_recipients_v68(
  p_kind text,p_university uuid,p_department uuid,p_stage uuid,p_shift text,p_group text,p_room uuid,
  p_schedule boolean,p_subject uuid
) returns table(id uuid,endpoint text,p256dh text,auth_key text)
language sql stable security definer set search_path = '' as $$
  select picked.id,picked.endpoint,picked.p256dh,picked.auth_key
  from public.riwaq_push_recipients_v57(p_kind,p_university,p_department,p_stage,p_shift,p_group,p_room) picked
  join public.riwaq_push_subscriptions subscription on subscription.id=picked.id
  left join public.riwaq_study_alert_preferences pref on pref.user_id=subscription.user_id
  cross join lateral (select (now() at time zone 'Asia/Baghdad')::time local_time) c
  where (not p_schedule or coalesce(pref.schedule,true))
    and (p_subject is null or pref.user_id is null or p_subject=any(pref.subjects))
    and (pref.quiet_start is null or pref.quiet_start=pref.quiet_end or not (
      case when pref.quiet_start<pref.quiet_end then c.local_time>=pref.quiet_start and c.local_time<pref.quiet_end
      else c.local_time>=pref.quiet_start or c.local_time<pref.quiet_end end))
  order by picked.id;
$$;
revoke all on function public.riwaq_push_recipients_v68(text,uuid,uuid,uuid,text,text,uuid,boolean,uuid) from public,anon,authenticated;
grant execute on function public.riwaq_push_recipients_v68(text,uuid,uuid,uuid,text,text,uuid,boolean,uuid) to service_role;


alter table public.notes add column if not exists riwaq_upload_path text;
create unique index if not exists riwaq68_pdf_path on public.notes(riwaq_upload_path) where riwaq_upload_path is not null;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('riwaq-study-pdf','riwaq-study-pdf',false,52428800,array['application/pdf'])
on conflict(id) do nothing;
drop policy if exists riwaq68_pdf_read on storage.objects;
create policy riwaq68_pdf_read on storage.objects for select to anon,authenticated using (
  bucket_id='riwaq-study-pdf' and (
    (select auth.uid())::text=(storage.foldername(name))[1] or exists(
      select 1 from public.notes n join public.subjects s on s.id=n.subject_id
      where n.riwaq_upload_path=storage.objects.name and n.is_visible and s.is_visible
    )
  )
);
drop policy if exists riwaq68_pdf_insert on storage.objects;
create policy riwaq68_pdf_insert on storage.objects for insert to authenticated with check (
  bucket_id='riwaq-study-pdf' and (storage.foldername(name))[1]=(select auth.uid())::text
    and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.pdf$'
    and (public.riwaq_is_owner() or exists(
      select 1 from public.riwaq_delegations d where d.user_id=auth.uid() and d.permission='notes'
        and d.enabled and d.can_create and (d.expires_at is null or d.expires_at>now())
    ))
);
drop policy if exists riwaq68_pdf_delete on storage.objects;
create policy riwaq68_pdf_delete on storage.objects for delete to authenticated using (
  bucket_id='riwaq-study-pdf' and (storage.foldername(name))[1]=(select auth.uid())::text
    and not exists(select 1 from public.notes n where n.riwaq_upload_path=storage.objects.name)
);

create or replace function public.riwaq_batch_notes_v68(p_subject uuid,p_items jsonb,p_root text,p_publish boolean,p_offline boolean)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  s public.subjects;
  item record;
  new_id uuid;
  counter integer := 0;
begin
  select * into strict s from public.subjects where id=p_subject;
  if not public.riwaq_can_action('notes','create',s.university_id,s.academic_department_id,s.academic_stage_id,s.study_shift,s.group_code)
     or (p_publish and not public.riwaq_can_action('notes','hide',s.university_id,s.academic_department_id,s.academic_stage_id,s.study_shift,s.group_code)) then
    raise exception 'لا تملك صلاحية إضافة الملازم أو نشرها لهذا النطاق.' using errcode='42501';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 12
    or p_root !~ '^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?$'
    or p_publish is null or p_offline is null then
    raise exception 'اختر من ملزمة واحدة إلى ١٢ ملزمة.';
  end if;
  for item in select * from jsonb_to_recordset(p_items) as x(path text,title text,size_mb numeric) loop
    if item.title is null or char_length(btrim(item.title)) not between 1 and 160
      or item.path !~ ('^' || auth.uid()::text || '/[0-9a-f-]{36}\.pdf$')
      or not exists(select 1 from storage.objects o where o.bucket_id='riwaq-study-pdf' and o.name=item.path) then
      raise exception 'تأكد من رفع ملفات PDF وعناوينها.';
    end if;
    insert into public.notes(subject_id,title,drive_url,description,file_type,is_visible,
      university_id,academic_department_id,academic_stage_id,study_shift,group_code,riwaq_upload_path)
    values(s.id,btrim(item.title),p_root||'/storage/v1/object/authenticated/riwaq-study-pdf/'||item.path,
      '','PDF',p_publish,s.university_id,s.academic_department_id,s.academic_stage_id,s.study_shift,s.group_code,item.path)
    returning id into new_id;
    if p_offline then
      insert into public.riwaq_study_content(kind,university_id,department_id,stage_id,shift,group_code,
        subject_id,note_id,title,data,status)
      values('file',s.university_id,s.academic_department_id,s.academic_stage_id,s.study_shift,s.group_code,
        s.id,new_id,btrim(item.title),jsonb_build_object('allow_save',true,'size_mb',item.size_mb),
        case when p_publish then 'published' else 'draft' end);
    end if;
    counter := counter+1;
  end loop;
  return counter;
end;
$$;
revoke all on function public.riwaq_batch_notes_v68(uuid,jsonb,text,boolean,boolean) from public,anon;
grant execute on function public.riwaq_batch_notes_v68(uuid,jsonb,text,boolean,boolean) to authenticated;

create or replace function public.riwaq_pdf_path_guard_v68()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('anon','authenticated') then
    if tg_op='INSERT' and new.riwaq_upload_path is not null then
      raise exception 'ارفع الملزمة من محرر الدفعات.' using errcode='42501';
    elsif tg_op='UPDATE' and old.riwaq_upload_path is distinct from new.riwaq_upload_path then
      raise exception 'ارتباط الملف المرفوع محفوظ.' using errcode='42501';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists riwaq68_pdf_path_guard on public.notes;
create trigger riwaq68_pdf_path_guard before insert or update on public.notes
for each row execute function public.riwaq_pdf_path_guard_v68();
create or replace function public.riwaq_pdf_linked_v68(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.notes n where n.riwaq_upload_path=p_name)
$$;
revoke all on function public.riwaq_pdf_linked_v68(text) from public,anon;
grant execute on function public.riwaq_pdf_linked_v68(text) to authenticated;
drop policy if exists riwaq68_pdf_delete on storage.objects;
create policy riwaq68_pdf_delete on storage.objects for delete to authenticated using (
  bucket_id='riwaq-study-pdf' and (storage.foldername(name))[1]=(select auth.uid())::text
    and not public.riwaq_pdf_linked_v68(storage.objects.name)
);
notify pgrst, 'reload schema';
commit;
