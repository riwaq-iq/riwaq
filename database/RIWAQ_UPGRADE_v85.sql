-- ترقية واحدة بعد قاعدة v80.
begin;

-- Apply once to the Riwaq v84 Supabase database. Safe to rerun.

create schema if not exists riwaq_attendance;
revoke all on schema riwaq_attendance from public, anon, authenticated;

create table if not exists riwaq_attendance.assignments (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles(id),
  subject_id uuid not null references public.subjects(id),
  group_id uuid not null references public.academic_groups(id),
  term text not null check (length(term) between 1 and 90),
  active boolean not null default true,
  unique(teacher_id,subject_id,group_id,term)
);
create table if not exists riwaq_attendance.enrollments (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.academic_groups(id),
  term text not null check (length(term) between 1 and 90),
  code text not null check (code ~ '^[A-Za-z0-9_-]{1,30}$'),
  name text not null check (length(name) between 1 and 150),
  user_id uuid references public.profiles(id) on delete set null,
  active boolean not null default true
);
create unique index if not exists rq85_active_code on riwaq_attendance.enrollments(group_id,term,code) where active;
create unique index if not exists rq85_active_binding on riwaq_attendance.enrollments(group_id,term,user_id) where active and user_id is not null;
create table if not exists riwaq_attendance.sessions (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references riwaq_attendance.assignments(id),
  opened_at timestamptz not null default now(), closed_at timestamptz,
  token uuid unique not null default gen_random_uuid(), online boolean not null default false
);
create unique index if not exists rq85_open_lecture on riwaq_attendance.sessions(assignment_id) where closed_at is null;
create index if not exists rq85_lectures on riwaq_attendance.sessions(assignment_id,opened_at desc);

-- One immutable roster snapshot per lecture. Changing group codes next semester cannot move old absences.
create table if not exists riwaq_attendance.roll (
  session_id uuid not null references riwaq_attendance.sessions(id),
  enrollment_id uuid not null references riwaq_attendance.enrollments(id),
  code text not null, name text not null,
  method text check (method in ('manual','online')), marked_at timestamptz,
  primary key(session_id,enrollment_id), unique(session_id,code),
  check ((marked_at is null) = (method is null))
);
create index if not exists rq85_missing on riwaq_attendance.roll(enrollment_id,session_id) where marked_at is null;

create or replace function riwaq_attendance.code(p text) returns text
language sql immutable strict set search_path='' as $$
  select translate(btrim(p),'٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹','01234567890123456789')
$$;
create or replace function riwaq_attendance.owner_only() returns void language plpgsql stable set search_path='' as $$
begin
  if not public.riwaq_is_owner() then raise exception 'هذه العملية لمالك رواق فقط.' using errcode='42501'; end if;
end $$;
create or replace function riwaq_attendance.group_lock(g uuid,t text) returns void language sql volatile set search_path='' as $$
  select pg_advisory_xact_lock(hashtextextended(g::text || ':' || t,85))
$$;

create or replace function public.rq85_assign(p_teacher uuid,p_subject uuid,p_group uuid,p_term text)
returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  perform riwaq_attendance.owner_only();
  perform 1 from public.profiles where id=p_teacher for update;
  if not found then raise exception 'حساب التدريسي غير موجود.'; end if;
  if not exists(select 1 from public.academic_groups g
     join public.academic_stages st on st.id=g.stage_id join public.academic_departments d on d.id=st.department_id
     join public.subjects sub on sub.id=p_subject
     where g.id=p_group and (sub.university_id is null or sub.university_id=d.university_id)
       and (sub.academic_department_id is null or sub.academic_department_id=d.id)
       and (sub.academic_stage_id is null or sub.academic_stage_id=st.id)
       and (nullif(sub.study_shift,'') is null or sub.study_shift=g.shift)
       and (nullif(sub.group_code,'') is null or sub.group_code=g.code))
  then raise exception 'المادة خارج مسار هذه المجموعة.'; end if;
  insert into riwaq_attendance.assignments(teacher_id,subject_id,group_id,term)
  values (p_teacher,p_subject,p_group,trim(p_term))
  on conflict(teacher_id,subject_id,group_id,term) do update set active=true returning id into result;
  return result;
end $$;

create or replace function public.rq85_assignments()
returns table(id uuid,teacher_id uuid,teacher_name text,subject_id uuid,subject_name text,group_id uuid,group_code text,shift text,
              stage text,department text,stage_id uuid,department_id uuid,university_id uuid,term text,active boolean)
language sql stable security definer set search_path='' as $$
  select a.id,a.teacher_id,p.display_name,a.subject_id,s.name,a.group_id,g.code,g.shift,st.name,d.name,st.id,d.id,d.university_id,a.term,a.active
  from riwaq_attendance.assignments a join public.profiles p on p.id=a.teacher_id join public.subjects s on s.id=a.subject_id
  join public.academic_groups g on g.id=a.group_id join public.academic_stages st on st.id=g.stage_id join public.academic_departments d on d.id=st.department_id
  where (a.teacher_id=auth.uid() and a.active) or public.riwaq_is_owner() order by a.term desc,s.name,g.code,a.id
$$;
create or replace function public.rq85_set_assignment(p_id uuid,p_active boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
  perform riwaq_attendance.owner_only();
  update riwaq_attendance.assignments set active=p_active where id=p_id;
  if not found then raise exception 'التكليف غير موجود.'; end if;
  if not p_active then
    update riwaq_attendance.sessions set online=false where assignment_id=p_id and closed_at is null;
  end if;
end $$;

create or replace function public.rq85_roster(p_group uuid,p_term text)
returns table(code text,name text,user_id uuid) language plpgsql stable security definer set search_path='' as $$
begin
  perform riwaq_attendance.owner_only();
  return query select e.code,e.name,e.user_id from riwaq_attendance.enrollments e
    where e.group_id=p_group and e.term=trim(p_term) and e.active order by length(e.code),e.code;
end $$;

create or replace function public.rq85_import_roster(p_group uuid,p_term text,p_rows jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare
  t text:=trim(p_term); r record; old_ids uuid[]; matching uuid; imported integer:=0;
begin
  perform riwaq_attendance.owner_only();
  if t is null or length(t) not between 1 and 90 or jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'ملف أو فصل غير صالح.'; end if;
  if jsonb_array_length(p_rows) not between 1 and 2000 then raise exception 'اختر من صف واحد إلى 2000 صف.'; end if;
  perform riwaq_attendance.group_lock(p_group,t);
  select array_agg(e.id) into old_ids from riwaq_attendance.enrollments e where e.group_id=p_group and e.term=t and active;
  update riwaq_attendance.enrollments set active=false where id=any(old_ids);
  for r in select riwaq_attendance.code(x.code) as code,trim(x.name) as name,x.user_id
      from jsonb_to_recordset(p_rows) as x(code text,name text,user_id uuid)
  loop
    -- Explicit verified identities win. Without one, preserve only an identical membership.
    select e.id into matching from riwaq_attendance.enrollments e where e.id=any(old_ids) and not e.active
      and ((r.user_id is not null and e.user_id=r.user_id) or
           (e.code=r.code and e.name=r.name and (r.user_id is null or e.user_id is null)))
      order by (e.user_id is not null and e.user_id=r.user_id) desc, e.id limit 1;
    if matching is null then
      insert into riwaq_attendance.enrollments(group_id,term,code,name,user_id) values(p_group,t,r.code,r.name,r.user_id);
    else
      update riwaq_attendance.enrollments set active=true,code=r.code,name=r.name,user_id=coalesce(r.user_id,user_id) where id=matching;
    end if;
    imported:=imported+1;
  end loop;
  return imported;
exception when unique_violation then raise exception 'رقم الطالب أو حسابه مكرر ضمن قائمة المجموعة.';
end $$;

-- Keep the existing "return to student" operation atomic across both permission systems.
create or replace function public.riwaq_return_to_student_v56(p_user uuid)
returns integer language plpgsql security definer set search_path='' as $$
declare removed integer; assignments_ended integer;
begin
  perform riwaq_attendance.owner_only();
  if p_user is null or exists(select 1 from public.riwaq_site_owner where user_id=p_user) then
    raise exception 'لا يمكن تغيير دور المالك.' using errcode='42501';
  end if;
  lock table public.riwaq_delegations in share row exclusive mode;
  perform 1 from public.profiles where id=p_user for update;
  if not found then raise exception 'الحساب غير موجود.'; end if;
  delete from public.riwaq_delegations where user_id=p_user;
  get diagnostics removed = row_count;
  update riwaq_attendance.assignments set active=false where teacher_id=p_user and active;
  get diagnostics assignments_ended = row_count;
  update riwaq_attendance.sessions s set online=false
    from riwaq_attendance.assignments a where s.assignment_id=a.id and a.teacher_id=p_user and s.online;
  update public.profiles set role='student',updated_at=now() where id=p_user and role<>'student';
  return removed + assignments_ended;
end $$;

-- Lock access and roster snapshot in a consistent order. Row-level session locks serialize
-- close/disable-online with requests already in flight; duplicate student marks never change the first timestamp.
create or replace function riwaq_attendance.can_run(a uuid) returns boolean language sql stable set search_path='' as $$
  select exists(select 1 from riwaq_attendance.assignments x where x.id=a
    and (public.riwaq_is_owner() or (x.active and x.teacher_id=auth.uid())))
$$;
create or replace function public.rq85_open(p_assignment uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare a riwaq_attendance.assignments; lecture uuid;
begin
  select * into a from riwaq_attendance.assignments where id=p_assignment for update;
  if not found or not a.active or not riwaq_attendance.can_run(a.id) then raise exception 'لا تملك صلاحية بدء هذه المحاضرة.' using errcode='42501'; end if;
  select s.id into lecture from riwaq_attendance.sessions s where s.assignment_id=a.id and s.closed_at is null;
  if found then return lecture; end if;
  perform riwaq_attendance.group_lock(a.group_id,a.term);
  insert into riwaq_attendance.sessions(assignment_id) values(a.id) returning id into lecture;
  insert into riwaq_attendance.roll(session_id,enrollment_id,code,name)
  select lecture,e.id,e.code,e.name from riwaq_attendance.enrollments e where e.group_id=a.group_id and e.term=a.term and e.active;
  if not found then raise exception 'أضف قائمة طلاب هذه المجموعة والفصل أولاً.'; end if;
  return lecture;
end $$;

create or replace function public.rq85_sessions(p_assignment uuid)
returns table(id uuid,opened_at timestamptz,closed_at timestamptz,online boolean,token uuid)
language sql stable security definer set search_path='' as $$
  select s.id,s.opened_at,s.closed_at,s.online,s.token from riwaq_attendance.sessions s
  where s.assignment_id=p_assignment and riwaq_attendance.can_run(s.assignment_id) order by s.opened_at desc,s.id
$$;
create or replace function public.rq85_roll(p_session uuid)
returns table(code text,name text,present boolean,method text,marked_at timestamptz)
language sql stable security definer set search_path='' as $$
  select r.code,r.name,r.marked_at is not null,r.method,r.marked_at from riwaq_attendance.roll r
  join riwaq_attendance.sessions s on s.id=r.session_id
  where s.id=p_session and riwaq_attendance.can_run(s.assignment_id) order by length(r.code),r.code
$$;
create or replace function public.rq85_online(p_session uuid,p_on boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
  update riwaq_attendance.sessions s set online=p_on where s.id=p_session and s.closed_at is null and riwaq_attendance.can_run(s.assignment_id)
    and exists(select 1 from riwaq_attendance.assignments a where a.id=s.assignment_id and a.active);
  if not found then raise exception 'تعذّر تعديل التسجيل لهذه المحاضرة.'; end if;
end $$;
create or replace function public.rq85_close(p_session uuid) returns void language plpgsql security definer set search_path='' as $$
begin
  update riwaq_attendance.sessions s set online=false,closed_at=coalesce(s.closed_at,now()) where s.id=p_session and riwaq_attendance.can_run(s.assignment_id);
  if not found then raise exception 'تعذّر إغلاق المحاضرة.'; end if;
end $$;

create or replace function public.rq85_manual(p_session uuid,p_code text) returns boolean language plpgsql security definer set search_path='' as $$
begin
  perform 1 from riwaq_attendance.sessions s where s.id=p_session and s.closed_at is null and riwaq_attendance.can_run(s.assignment_id) for share;
  if not found then raise exception 'التسجيل مغلق أو غير متاح.'; end if;
  update riwaq_attendance.roll r set marked_at=coalesce(r.marked_at,now()),method=coalesce(r.method,'manual')
    where r.session_id=p_session and r.code=riwaq_attendance.code(p_code);
  if not found then raise exception 'رقم الطالب غير موجود في قائمة هذه المحاضرة.'; end if;
  return true;
end $$;

create or replace function public.rq85_qr(p_token uuid) returns jsonb language sql stable security definer set search_path='' as $$
  select jsonb_build_object('subject_name',sub.name,'group_code',g.code,'online',s.online,'student_name',(
    select r.name from riwaq_attendance.roll r join riwaq_attendance.enrollments e on e.id=r.enrollment_id
    where r.session_id=s.id and e.user_id=auth.uid() limit 1))
  from riwaq_attendance.sessions s join riwaq_attendance.assignments a on a.id=s.assignment_id join public.academic_groups g on g.id=a.group_id
  join public.subjects sub on sub.id=a.subject_id where s.token=p_token and s.online and s.closed_at is null and a.active
$$;

create table if not exists riwaq_attendance.attempts (
  session_id uuid not null references riwaq_attendance.sessions(id), actor text not null,
  started timestamptz not null, hits integer not null, primary key(session_id,actor)
);
create or replace function public.rq85_checkin(p_token uuid,p_code text default null) returns boolean
language plpgsql security definer set search_path='' as $$
declare lecture uuid; actor_key text; headers jsonb; typed text:=riwaq_attendance.code(p_code); attempts integer; registered boolean;
begin
  select s.id into lecture from riwaq_attendance.sessions s join riwaq_attendance.assignments a on a.id=s.assignment_id
    where s.token=p_token and a.active and s.online and s.closed_at is null for share of s;
  if not found then raise exception 'التسجيل الإلكتروني مغلق.'; end if;
  if p_code is not null and (length(typed)>30 or length(typed)<1) then raise exception 'رقم غير صالح.'; end if;
  headers:=coalesce(nullif(current_setting('request.headers',true),''),'{}')::jsonb;
  -- The rightmost forwarded hop is appended by the API proxy. Include the session in the digest.
  actor_key:=md5(lecture::text || coalesce(auth.uid()::text, nullif(trim((regexp_split_to_array(headers->>'x-forwarded-for',','))[array_length(regexp_split_to_array(headers->>'x-forwarded-for',','),1)]),''),
                                             headers->>'cf-connecting-ip', 'shared'));
  insert into riwaq_attendance.attempts as b(session_id,actor,started,hits) values(lecture,actor_key,clock_timestamp(),1)
  on conflict(session_id,actor) do update set hits=case when b.started<clock_timestamp()-interval '1 minute' then 1 else least(b.hits+1,201) end,
    started=case when b.started<clock_timestamp()-interval '1 minute' then clock_timestamp() else b.started end
  returning hits into attempts;
  -- A university NAT can carry an entire group. A signed-in account needs fewer tries.
  if attempts>(case when auth.uid() is null then 180 else 12 end) then return false; end if;
  if p_code is null then
    update riwaq_attendance.roll r set marked_at=coalesce(r.marked_at,now()),method=coalesce(r.method,'online')
      from riwaq_attendance.enrollments e where r.session_id=lecture and r.enrollment_id=e.id and e.user_id=auth.uid();
    registered:=found;
    return registered;
  end if;
  update riwaq_attendance.roll r set marked_at=coalesce(r.marked_at,now()),method=coalesce(r.method,'online')
    where r.session_id=lecture and r.code=typed;
  -- A public code-only submission must not disclose who is in the class, or whether a code exists.
  return true;
end $$;

create or replace function public.rq85_my_absences()
returns table(subject_id uuid,subject_name text,term text,count bigint,last_absence timestamptz)
language sql stable security definer set search_path='' as $$
  select sub.id,sub.name,a.term,count(*),max(s.opened_at) from riwaq_attendance.roll r
  join riwaq_attendance.enrollments e on e.id=r.enrollment_id join riwaq_attendance.sessions s on s.id=r.session_id
  join riwaq_attendance.assignments a on a.id=s.assignment_id join public.subjects sub on sub.id=a.subject_id
  where e.user_id=auth.uid() and r.marked_at is null and s.closed_at is not null
  group by sub.id,sub.name,a.term order by max(s.opened_at) desc,sub.id,a.term
$$;

do $permissions$
declare f regprocedure; tab regclass;
begin
  for tab in select c.oid::regclass from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='riwaq_attendance' and c.relkind='r' loop
    execute format('alter table %s enable row level security',tab);
    execute format('revoke all on table %s from public, anon, authenticated',tab);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname=any(array['rq85_assign','rq85_assignments','rq85_set_assignment','rq85_roster','rq85_import_roster','rq85_open',
      'rq85_sessions','rq85_roll','rq85_online','rq85_close','rq85_manual','rq85_qr','rq85_checkin','rq85_my_absences'])
  loop
    execute format('revoke all on function %s from public, anon, authenticated',f);
    execute format('grant execute on function %s to authenticated',f);
  end loop;
end $permissions$;
grant execute on function public.rq85_qr(uuid),public.rq85_checkin(uuid,text) to anon;
notify pgrst,'reload schema';

-- Riwaq v85 course work and optional software. Apply after RIWAQ_SECURITY_v80.sql.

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

-- Apply after RIWAQ_SECURITY_v80.sql. Existing notifications and votes are retained.

-- RLS already defines owner and scoped editor operations. Supply the missing table privileges.
grant insert, update, delete on public.schedule_events to authenticated;

alter table public.riwaq_notifications add column if not exists schedule_event_id uuid
  references public.schedule_events(id) on delete set null;
alter table public.riwaq_notifications add column if not exists schedule_event_type text
  check (schedule_event_type is null or schedule_event_type in ('exam','assignment'));

-- Event identity is assigned by secured schedule operations.
create or replace function public.riwaq_event_notice_guard_v85()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if current_user in ('anon','authenticated') then
    if tg_op = 'INSERT' and (new.schedule_event_id is not null or new.schedule_event_type is not null) then
      raise exception 'إشعار الموعد ينشأ من الجدول الدراسي.' using errcode='42501';
    elsif tg_op = 'UPDATE' and
      row(new.schedule_event_id,new.schedule_event_type) is distinct from
      row(old.schedule_event_id,old.schedule_event_type) then
      raise exception 'ارتباط الإشعار بالموعد لا يتغير.' using errcode='42501';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.riwaq_event_notice_guard_v85() from public,anon,authenticated;
drop trigger if exists riwaq85_event_notice_guard on public.riwaq_notifications;
create trigger riwaq85_event_notice_guard before insert or update on public.riwaq_notifications
  for each row execute function public.riwaq_event_notice_guard_v85();

create or replace function public.riwaq_emit_event_notice_v85(
  item public.schedule_events, operation text, previous public.schedule_events default null,
  event_reference uuid default null
) returns void language plpgsql security definer set search_path = '' as $$
declare
  label text := case item.event_type when 'exam' then 'الامتحان' else 'الواجب' end;
  headline text;
  details text;
begin
  if item.event_type not in ('exam','assignment') then return; end if;
  headline := case operation when 'add' then 'تمت إضافة ' when 'remove' then 'تم إلغاء ' else 'تم تعديل موعد ' end || label;
  details := item.title || E'\n';
  if operation = 'update' then
    if previous.title is distinct from item.title then
      details := details || 'العنوان السابق ' || previous.title || E'\n';
    end if;
    if previous.event_at is distinct from item.event_at then
      details := details || 'الموعد السابق ' || to_char(previous.event_at at time zone 'Asia/Baghdad','YYYY/MM/DD HH24:MI') || E'\n'
        || 'الموعد الجديد ' || to_char(item.event_at at time zone 'Asia/Baghdad','YYYY/MM/DD HH24:MI') || E'\n';
    else
      details := details || 'الموعد ' || to_char(item.event_at at time zone 'Asia/Baghdad','YYYY/MM/DD HH24:MI') || E'\n';
    end if;
    if previous.location is distinct from item.location then
      details := details || 'المكان السابق ' || coalesce(nullif(previous.location,''),'غير محدد') || E'\n'
        || 'المكان الجديد ' || coalesce(nullif(item.location,''),'غير محدد');
    end if;
  else
    details := details || 'الموعد ' || to_char(item.event_at at time zone 'Asia/Baghdad','YYYY/MM/DD HH24:MI')
      || case when nullif(item.location,'') is not null then E'\nالمكان ' || item.location else '' end;
  end if;
  insert into public.riwaq_notifications(title,body,kind,university_id,department_id,stage_id,shift,
    group_code,published,publish_at,schedule_change,schedule_event_id,schedule_event_type)
  values(headline,details,case item.event_type when 'exam' then 'exam_alert' else 'assignment' end,
    item.university_id,item.academic_department_id,item.academic_stage_id,item.study_shift,
    item.group_code,true,now(),true,event_reference,item.event_type);
end;
$$;
revoke all on function public.riwaq_emit_event_notice_v85(public.schedule_events,text,public.schedule_events,uuid)
  from public,anon,authenticated,service_role;

create or replace function public.riwaq_schedule_event_notice_v85()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  old_public boolean := false;
  new_public boolean := false;
  same_audience boolean := false;
begin
  if tg_op <> 'INSERT' then
    old_public := old.is_visible and old.event_type in ('exam','assignment');
  end if;
  if tg_op <> 'DELETE' then
    new_public := new.is_visible and new.event_type in ('exam','assignment');
  end if;
  if tg_op = 'UPDATE' then
    same_audience := row(old.university_id,old.academic_department_id,old.academic_stage_id,old.study_shift,old.group_code,old.event_type)
      is not distinct from row(new.university_id,new.academic_department_id,new.academic_stage_id,new.study_shift,new.group_code,new.event_type);
    if same_audience and old_public and new_public then
      if row(old.title,old.event_at,old.location) is distinct from row(new.title,new.event_at,new.location) then
        perform public.riwaq_emit_event_notice_v85(new,'update',old,new.id);
      end if;
      return new;
    end if;
  end if;
  if old_public then
    perform public.riwaq_emit_event_notice_v85(old,'remove',null,
      case when tg_op = 'DELETE' then null else old.id end);
  end if;
  if new_public then
    perform public.riwaq_emit_event_notice_v85(new,'add',null,new.id);
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
revoke all on function public.riwaq_schedule_event_notice_v85() from public,anon,authenticated,service_role;
drop trigger if exists riwaq85_schedule_event_notice on public.schedule_events;
create trigger riwaq85_schedule_event_notice after insert or update or delete on public.schedule_events
  for each row execute function public.riwaq_schedule_event_notice_v85();

commit;
