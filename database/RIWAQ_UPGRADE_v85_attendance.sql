-- Apply once to the Riwaq v84 Supabase database. Safe to rerun.
begin;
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
commit;
