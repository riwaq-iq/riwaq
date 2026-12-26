-- Riwaq v85 course work and optional software. Apply after RIWAQ_SECURITY_v80.sql.
begin;

alter table public.riwaq_delegations drop constraint if exists riwaq_delegations_permission_check;
alter table public.riwaq_delegations add constraint riwaq_delegations_permission_check check (
  permission in ('notices', 'past_papers', 'timetable', 'rooms', 'exams', 'assignments', 'materials', 'notes', 'resources', 'study_moderation', 'services', 'events', 'announcements', 'overlays', 'review', 'reports', 'campus_hours', 'campus_lecture', 'campus_makeup', 'campus_lab', 'campus_room', 'campus_exam', 'campus_assignment', 'campus_chapter', 'campus_file', 'campus_paper', 'campus_quiz', 'campus_term', 'campus_resource', 'campus_archive', 'campus_qa', 'campus_summary', 'campus_session', 'campus_service', 'campus_deadline', 'campus_quality', 'campus_missing', 'campus_term_request','campus_course_work','campus_course_software')
);

create table if not exists public.riwaq_course_entries (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid not null references public.subjects(id) on delete cascade,
  group_id uuid references public.academic_groups(id) on delete restrict,
  kind text not null check (kind in ('assignment','report','research','software')),
  title text not null check (char_length(btrim(title)) between 2 and 160),
  requirements text not null default '' check (char_length(requirements) <= 6000),
  due_at timestamptz,
  official_url text check (official_url is null or
    (char_length(official_url) <= 2048 and official_url ~ '^https://[^[:space:]]+$')),
  install_notes text not null default '' check (char_length(install_notes) <= 6000),
  status text not null default 'draft' check (status in ('draft','review','published')),
  created_by uuid not null default auth.uid() references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default clock_timestamp(),
  check (kind <> 'software' or (official_url is not null and due_at is null)),
  check (kind = 'software' or char_length(btrim(requirements)) >= 2)
);
alter table public.riwaq_notifications add column if not exists course_entry_id uuid
  references public.riwaq_course_entries(id) on delete set null;

create index if not exists riwaq85_course_subject
  on public.riwaq_course_entries(subject_id,status,group_id,due_at);
alter table public.riwaq_course_entries enable row level security;
revoke all on public.riwaq_course_entries from public, anon, authenticated;
grant select on public.riwaq_course_entries to anon, authenticated;

create or replace function public.rq85_course_can(
  p_kind text, p_action text, p_subject uuid, p_group uuid default null
) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.subjects s
    left join public.academic_groups g on g.id = p_group
    where s.id = p_subject
      and (p_group is null or (g.stage_id = s.academic_stage_id and g.shift = s.study_shift
        and (s.group_code is null or s.group_code = g.code)))
      and public.riwaq_can_action(
        case when p_kind = 'software' then 'campus_course_software' else 'campus_course_work' end,
        p_action, s.university_id, s.academic_department_id, s.academic_stage_id,
        s.study_shift, case when p_group is null then s.group_code else g.code end)
  );
$$;
revoke all on function public.rq85_course_can(text,text,uuid,uuid) from public, anon;
grant execute on function public.rq85_course_can(text,text,uuid,uuid) to authenticated;

create or replace function public.rq85_course_visible(p_subject uuid, p_group uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.subjects s
    left join public.academic_groups g on g.id = p_group
    where s.id = p_subject and s.is_visible
      and public.riwaq_v56_can_read_notice(
        s.university_id, s.academic_department_id, s.academic_stage_id, s.study_shift,
        coalesce(g.code,s.group_code))
  );
$$;
revoke all on function public.rq85_course_visible(uuid,uuid) from public;
grant execute on function public.rq85_course_visible(uuid,uuid) to anon, authenticated;

drop policy if exists rq85_course_read on public.riwaq_course_entries;
create policy rq85_course_read on public.riwaq_course_entries for select to anon, authenticated using (
  (status = 'published' and public.rq85_course_visible(subject_id,group_id))
  or (auth.uid() is not null and (
    public.rq85_course_can(kind,'view',subject_id,group_id)
    or public.rq85_course_can(kind,'create',subject_id,group_id)
    or public.rq85_course_can(kind,'update',subject_id,group_id)
    or public.rq85_course_can(kind,'publish',subject_id,group_id)
    or public.rq85_course_can(kind,'hide',subject_id,group_id)
    or public.rq85_course_can(kind,'delete',subject_id,group_id)
  ))
);

create or replace function public.rq85_course_catalog(p_manage boolean default false)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  selected jsonb;
begin
  if p_manage and auth.uid() is null then
    raise exception 'سجّل الدخول لإدارة متطلبات المادة.' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',s.id,'name',s.name,'semester',s.semester,
    'department_id',s.academic_department_id,'stage_id',s.academic_stage_id,'shift',s.study_shift,
    'group_code',s.group_code,
    'can_create_work',public.rq85_course_can('assignment','create',s.id,null),
    'can_create_software',public.rq85_course_can('software','create',s.id,null),
    'groups',coalesce((
      select jsonb_agg(jsonb_build_object('id',g.id,'code',g.code,
        'can_create_work',public.rq85_course_can('assignment','create',s.id,g.id),
        'can_create_software',public.rq85_course_can('software','create',s.id,g.id)) order by g.code)
      from public.academic_groups g where g.stage_id = s.academic_stage_id
        and g.shift = s.study_shift and g.active
        and (s.group_code is null or s.group_code = g.code)
    ),'[]'::jsonb)
  ) order by s.semester,s.name),'[]'::jsonb) into selected
  from public.subjects s
  where (not p_manage and public.rq85_course_visible(s.id,null))
    or (p_manage and exists (
      select 1 from (values('assignment'),('software')) as kind(name)
      cross join (values('view'),('create'),('update'),('publish'),('hide'),('delete')) as action(name)
      where public.rq85_course_can(kind.name,action.name,s.id,null)
        or exists (select 1 from public.academic_groups g
          where g.stage_id = s.academic_stage_id and g.shift = s.study_shift
            and public.rq85_course_can(kind.name,action.name,s.id,g.id))
    ));
  return selected;
end;
$$;
revoke all on function public.rq85_course_catalog(boolean) from public, anon;
grant execute on function public.rq85_course_catalog(boolean) to authenticated;

create or replace function public.rq85_course_list(
  p_subject uuid, p_group uuid default null, p_manage boolean default false
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  if auth.uid() is null then
    raise exception 'سجّل الدخول لعرض متطلبات المادة.' using errcode = '42501';
  end if;
  if p_group is not null and not exists (
    select 1 from public.subjects s join public.academic_groups g
      on g.stage_id = s.academic_stage_id and g.shift = s.study_shift
    where s.id = p_subject and g.id = p_group
      and (s.group_code is null or s.group_code = g.code)
  ) then raise exception 'المجموعة لا تتبع المادة.' using errcode = '22023'; end if;

  select coalesce(jsonb_agg(item order by item->>'due_at' nulls last,item->>'title'),'[]'::jsonb)
  into result
  from (
    select to_jsonb(e) - array['created_by'] || jsonb_build_object(
      'subject_name',s.name,'group_code',g.code,
      'can_update',public.rq85_course_can(e.kind,'update',e.subject_id,e.group_id),
      'can_publish',public.rq85_course_can(e.kind,'publish',e.subject_id,e.group_id),
      'can_hide',public.rq85_course_can(e.kind,'hide',e.subject_id,e.group_id),
      'can_delete',public.rq85_course_can(e.kind,'delete',e.subject_id,e.group_id)
    ) item
    from public.riwaq_course_entries e join public.subjects s on s.id = e.subject_id
    left join public.academic_groups g on g.id = e.group_id
    where e.subject_id = p_subject
      and (p_group is null or e.group_id is null or e.group_id = p_group)
      and (
        (not p_manage and e.status = 'published' and public.rq85_course_visible(e.subject_id,e.group_id))
        or (p_manage and exists (
          select 1 from (values('view'),('create'),('update'),('publish'),('hide'),('delete')) as action(name)
          where public.rq85_course_can(e.kind,action.name,e.subject_id,e.group_id)
        ))
      )
  ) q;
  return result;
end;
$$;
revoke all on function public.rq85_course_list(uuid,uuid,boolean) from public, anon;
grant execute on function public.rq85_course_list(uuid,uuid,boolean) to authenticated;

create or replace function public.rq85_course_save(
  p_id uuid, p_payload jsonb, p_expected timestamptz default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  previous public.riwaq_course_entries;
  proposed public.riwaq_course_entries;
  subject public.subjects;
  target_group public.academic_groups;
  changed boolean;
  notice_text text;
  notify_id uuid;
begin
  if auth.uid() is null then
    raise exception 'سجّل الدخول لإدارة متطلبات المادة.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_payload) is distinct from 'object' or octet_length(p_payload::text) > 22000 then
    raise exception 'بيانات المتطلب غير صالحة.' using errcode = '22023';
  end if;
  if p_id is not null then
    select * into previous from public.riwaq_course_entries where id = p_id for update;
    if not found or not exists (
      select 1 from (values('view'),('create'),('update'),('publish'),('hide'),('delete')) as action(name)
      where public.rq85_course_can(previous.kind,action.name,previous.subject_id,previous.group_id)
    ) then raise exception 'العنصر غير متاح لك.' using errcode = '42501'; end if;
    if p_expected is null or previous.updated_at is distinct from p_expected then
      raise exception 'تغيّر العنصر. حدّث القائمة وافتحه مرة أخرى.' using errcode = '40001';
    end if;
  end if;
  proposed := jsonb_populate_record(null::public.riwaq_course_entries,p_payload);
  proposed.id := coalesce(p_id,gen_random_uuid());
  proposed.title := btrim(coalesce(proposed.title,''));
  proposed.requirements := btrim(coalesce(proposed.requirements,''));
  proposed.install_notes := btrim(coalesce(proposed.install_notes,''));
  proposed.official_url := nullif(btrim(proposed.official_url),'');
  proposed.status := coalesce(proposed.status,'draft');
  if proposed.kind is null or proposed.kind not in ('assignment','report','research','software')
     or proposed.status not in ('draft','review','published')
     or char_length(proposed.title) not between 2 and 160
     or char_length(proposed.requirements) > 6000 or char_length(proposed.install_notes) > 6000
     or (proposed.kind <> 'software' and char_length(proposed.requirements) < 2)
     or (proposed.kind = 'software' and (proposed.official_url is null or proposed.due_at is not null))
     or (proposed.official_url is not null and
       (char_length(proposed.official_url)>2048 or proposed.official_url !~ '^https://[^[:space:]]+$'))
  then raise exception 'أكمل العنوان والمتطلبات والرابط الرسمي الصحيح.' using errcode = '22023'; end if;
  select * into subject from public.subjects where id = proposed.subject_id;
  if not found then raise exception 'المادة غير موجودة.' using errcode = '22023'; end if;
  if proposed.group_id is not null then
    select * into target_group from public.academic_groups
      where id = proposed.group_id and stage_id = subject.academic_stage_id
        and shift = subject.study_shift and active
        and (subject.group_code is null or subject.group_code = code);
    if not found then raise exception 'المجموعة لا تتبع مسار المادة.' using errcode = '22023'; end if;
  end if;
  if p_id is not null and row(previous.subject_id,previous.group_id,previous.kind)
    is distinct from row(proposed.subject_id,proposed.group_id,proposed.kind) then
    raise exception 'أنشئ عنصرًا جديدًا لتغيير المادة أو المجموعة أو النوع.' using errcode = '22023';
  end if;
  changed := p_id is null or row(previous.title,previous.requirements,previous.due_at,
      previous.official_url,previous.install_notes)
    is distinct from row(proposed.title,proposed.requirements,proposed.due_at,
      proposed.official_url,proposed.install_notes);
  if p_id is null and not public.rq85_course_can(proposed.kind,'create',proposed.subject_id,proposed.group_id) then
    raise exception 'لا تملك صلاحية إضافة هذا المحتوى.' using errcode = '42501';
  end if;
  if p_id is not null and changed and
    not public.rq85_course_can(proposed.kind,'update',proposed.subject_id,proposed.group_id) then
    raise exception 'لا تملك صلاحية تعديل هذا المحتوى.' using errcode = '42501';
  end if;
  if proposed.status = 'published' and (p_id is null or previous.status <> 'published' or changed)
    and not public.rq85_course_can(proposed.kind,'publish',proposed.subject_id,proposed.group_id) then
    raise exception 'تحتاج صلاحية النشر لاعتماد المحتوى.' using errcode = '42501';
  end if;
  if previous.status = 'published' and proposed.status <> 'published'
    and not public.rq85_course_can(proposed.kind,'hide',proposed.subject_id,proposed.group_id) then
    raise exception 'تحتاج صلاحية الإخفاء لسحب المنشور.' using errcode = '42501';
  end if;
  if p_id is not null and previous.status <> proposed.status and proposed.status in ('draft','review')
    and previous.status <> 'published'
    and not public.rq85_course_can(proposed.kind,'update',proposed.subject_id,proposed.group_id)
    and not public.rq85_course_can(proposed.kind,'create',proposed.subject_id,proposed.group_id) then
    raise exception 'لا تملك صلاحية إرسال العنصر للمراجعة.' using errcode = '42501';
  end if;
  if not changed and previous.status = proposed.status then
    return to_jsonb(previous) - 'created_by';
  end if;
  if p_id is null then
    insert into public.riwaq_course_entries(id,subject_id,group_id,kind,title,requirements,due_at,
      official_url,install_notes,status)
    values(proposed.id,proposed.subject_id,proposed.group_id,proposed.kind,proposed.title,
      proposed.requirements,proposed.due_at,proposed.official_url,proposed.install_notes,proposed.status)
    returning * into proposed;
  else
    update public.riwaq_course_entries set title=proposed.title,requirements=proposed.requirements,
      due_at=proposed.due_at,official_url=proposed.official_url,install_notes=proposed.install_notes,
      status=proposed.status,updated_at=clock_timestamp()
    where id = p_id returning * into proposed;
  end if;
  if proposed.status = 'published' then
    notice_text := subject.name || E'\n' ||
      case proposed.kind when 'assignment' then 'واجب' when 'report' then 'تقرير'
        when 'research' then 'بحث' else 'برنامج المادة' end || ' — ' || proposed.title;
    if proposed.due_at is not null then
      notice_text := notice_text || E'\nموعد التسليم: ' ||
        to_char(proposed.due_at at time zone 'Asia/Baghdad','YYYY-MM-DD HH24:MI');
    end if;
    notice_text := notice_text || E'\n' || left(proposed.requirements,1200);
    insert into public.riwaq_notifications(
      title,body,kind,kind_label,published,university_id,department_id,stage_id,shift,group_code,course_entry_id)
    values(
      case when p_id is null then 'أُضيف متطلب للمادة' else 'تحديث متطلبات المادة' end,
      notice_text,case when proposed.kind='software' then 'resource' else 'assignment' end,
      case proposed.kind when 'report' then 'تقرير' when 'research' then 'بحث'
        when 'software' then 'برنامج المادة' else 'واجب' end,
      true,subject.university_id,subject.academic_department_id,subject.academic_stage_id,
      subject.study_shift,coalesce(target_group.code,subject.group_code),proposed.id)
    returning id into notify_id;
  end if;
  return to_jsonb(proposed) - 'created_by' || jsonb_build_object('notification_id',notify_id);
end;
$$;
revoke all on function public.rq85_course_save(uuid,jsonb,timestamptz) from public, anon;
grant execute on function public.rq85_course_save(uuid,jsonb,timestamptz) to authenticated;

create or replace function public.rq85_course_delete(p_id uuid,p_expected timestamptz)
returns boolean language plpgsql security definer set search_path = '' as $$
declare item public.riwaq_course_entries;
begin
  select * into item from public.riwaq_course_entries where id = p_id for update;
  if not found then return true; end if;
  if auth.uid() is null
    or not public.rq85_course_can(item.kind,'delete',item.subject_id,item.group_id)
    or (item.status = 'published'
      and not public.rq85_course_can(item.kind,'hide',item.subject_id,item.group_id)) then
    raise exception 'لا تملك صلاحية حذف هذا المحتوى.' using errcode = '42501';
  end if;
  if p_expected is null or item.updated_at is distinct from p_expected then
    raise exception 'تغيّر العنصر. حدّث القائمة قبل الحذف.' using errcode = '40001';
  end if;
  delete from public.riwaq_course_entries where id = p_id;
  return true;
end;
$$;
revoke all on function public.rq85_course_delete(uuid,timestamptz) from public, anon;
grant execute on function public.rq85_course_delete(uuid,timestamptz) to authenticated;

create or replace function public.rq85_course_entry(p_entry uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select to_jsonb(e) - 'created_by'
  from public.riwaq_course_entries e
  where e.id = p_entry and e.status = 'published'
    and public.rq85_course_visible(e.subject_id,e.group_id);
$$;
revoke all on function public.rq85_course_entry(uuid) from public, anon;
grant execute on function public.rq85_course_entry(uuid) to authenticated;

commit;
