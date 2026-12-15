-- Riwaq v90: community, student digital card, cross-device reading progress.
-- Apply AFTER RIWAQ_UPGRADE_v89.sql on a backed-up staging project.
begin;

alter table public.profiles add column if not exists account_active boolean not null default true;

-- Cross-device reading progress. Local progress remains available offline.
create table if not exists public.riwaq_reading_progress_v90 (
  user_id uuid not null references auth.users(id) on delete cascade,
  note_id uuid not null references public.notes(id) on delete cascade,
  page_number integer not null default 1 check (page_number between 1 and 9999),
  page_count integer check (page_count is null or page_count between 1 and 9999),
  updated_at timestamptz not null default now(),
  primary key(user_id,note_id)
);
alter table public.riwaq_reading_progress_v90 enable row level security;
revoke all on public.riwaq_reading_progress_v90 from anon, public;
grant select,insert,update on public.riwaq_reading_progress_v90 to authenticated;
drop policy if exists rq90_read_progress_self on public.riwaq_reading_progress_v90;
create policy rq90_read_progress_self on public.riwaq_reading_progress_v90 for select to authenticated using(user_id=auth.uid());
drop policy if exists rq90_write_progress_self on public.riwaq_reading_progress_v90;
create policy rq90_write_progress_self on public.riwaq_reading_progress_v90 for insert to authenticated with check(user_id=auth.uid());
drop policy if exists rq90_update_progress_self on public.riwaq_reading_progress_v90;
create policy rq90_update_progress_self on public.riwaq_reading_progress_v90 for update to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());

-- Private student card token. Verification returns only minimal academic identity fields.
create table if not exists public.riwaq_student_cards_v90 (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  token uuid not null unique default gen_random_uuid(),
  active boolean not null default true,
  issued_at timestamptz not null default now(),
  revoked_at timestamptz
);
alter table public.riwaq_student_cards_v90 enable row level security;
revoke all on public.riwaq_student_cards_v90 from public,anon,authenticated;

create or replace function public.riwaq_my_student_card_v90()
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  if auth.uid() is null then raise exception 'سجّل الدخول أولاً.'; end if;
  insert into public.riwaq_student_cards_v90(user_id) values(auth.uid()) on conflict(user_id) do nothing;
  select jsonb_build_object(
    'token',c.token,'active',c.active,'issued_at',c.issued_at,
    'name',coalesce(p.display_name,'طالب رواق'),
    'department',coalesce(d.name,p.department,''),
    'stage',coalesce(st.name,''),
    'shift',case when g.shift='morning' then 'صباحي' when g.shift='evening' then 'مسائي' else '' end,
    'group_code',coalesce(g.code,p.group_code,'')
  ) into result
  from public.riwaq_student_cards_v90 c
  join public.profiles p on p.id=c.user_id
  left join public.academic_groups g on g.id=p.academic_group_id
  left join public.academic_stages st on st.id=coalesce(p.academic_stage_id,g.stage_id)
  left join public.academic_departments d on d.id=coalesce(p.academic_department_id,st.department_id)
  where c.user_id=auth.uid();
  return result;
end $$;
revoke all on function public.riwaq_my_student_card_v90() from public,anon;
grant execute on function public.riwaq_my_student_card_v90() to authenticated;

create or replace function public.riwaq_verify_student_card_v90(p_token uuid)
returns jsonb language sql stable security definer set search_path='' as $$
  select case when c.active and c.revoked_at is null and coalesce(p.account_active,true) then jsonb_build_object(
    'valid',true,'name',coalesce(p.display_name,'طالب رواق'),
    'department',coalesce(d.name,p.department,''),'stage',coalesce(st.name,''),
    'shift',case when g.shift='morning' then 'صباحي' when g.shift='evening' then 'مسائي' else '' end,
    'group_code',coalesce(g.code,p.group_code,''),'issued_at',c.issued_at
  ) else jsonb_build_object('valid',false) end
  from public.riwaq_student_cards_v90 c
  join public.profiles p on p.id=c.user_id
  left join public.academic_groups g on g.id=p.academic_group_id
  left join public.academic_stages st on st.id=coalesce(p.academic_stage_id,g.stage_id)
  left join public.academic_departments d on d.id=coalesce(p.academic_department_id,st.department_id)
  where c.token=p_token
  union all select jsonb_build_object('valid',false) where not exists(select 1 from public.riwaq_student_cards_v90 where token=p_token)
  limit 1
$$;
revoke all on function public.riwaq_verify_student_card_v90(uuid) from public;
grant execute on function public.riwaq_verify_student_card_v90(uuid) to anon,authenticated;

create or replace function public.riwaq_renew_student_card_v90()
returns jsonb language plpgsql security definer set search_path='' as $$
declare fresh uuid := gen_random_uuid();
begin
  if auth.uid() is null then raise exception 'سجّل الدخول أولاً.'; end if;
  insert into public.riwaq_student_cards_v90(user_id,token,active,issued_at,revoked_at)
  values(auth.uid(),fresh,true,clock_timestamp(),null)
  on conflict(user_id) do update set token=excluded.token,active=true,issued_at=excluded.issued_at,revoked_at=null;
  return public.riwaq_my_student_card_v90();
end $$;
revoke all on function public.riwaq_renew_student_card_v90() from public,anon;
grant execute on function public.riwaq_renew_student_card_v90() to authenticated;

-- Moderated academic community. New contributions are pending until reviewed.
create table if not exists public.riwaq_community_posts_v90 (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references auth.users(id) on delete cascade,
  subject_id uuid references public.subjects(id) on delete set null,
  department_id uuid references public.academic_departments(id) on delete restrict,
  stage_id uuid references public.academic_stages(id) on delete restrict,
  shift text check(shift is null or shift in ('morning','evening')),
  group_code text,
  title text not null check(char_length(btrim(title)) between 4 and 140),
  body text not null check(char_length(btrim(body)) between 8 and 4000),
  status text not null default 'pending' check(status in ('pending','approved','hidden','rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.riwaq_community_replies_v90 (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.riwaq_community_posts_v90(id) on delete cascade,
  author_id uuid not null references auth.users(id) on delete cascade,
  body text not null check(char_length(btrim(body)) between 2 and 2500),
  status text not null default 'pending' check(status in ('pending','approved','hidden','rejected')),
  created_at timestamptz not null default now()
);
create index if not exists rq90_community_feed on public.riwaq_community_posts_v90(status,created_at desc);
create index if not exists rq90_community_replies on public.riwaq_community_replies_v90(post_id,status,created_at);
alter table public.riwaq_community_posts_v90 enable row level security;
alter table public.riwaq_community_replies_v90 enable row level security;
revoke all on public.riwaq_community_posts_v90,public.riwaq_community_replies_v90 from public,anon,authenticated;

create or replace function public.riwaq_community_list_v90(p_subject uuid default null)
returns table(id uuid,title text,body text,subject_name text,author_name text,created_at timestamptz,reply_count bigint)
language sql stable security definer set search_path='' as $$
 select p.id,p.title,p.body,coalesce(s.name,'عام'),
   case when p.author_id=auth.uid() then coalesce(pr.display_name,'طالب') else 'طالب رواق' end,
   p.created_at,(select count(*) from public.riwaq_community_replies_v90 r where r.post_id=p.id and r.status='approved')
 from public.riwaq_community_posts_v90 p
 left join public.subjects s on s.id=p.subject_id
 left join public.profiles pr on pr.id=p.author_id
 where p.status='approved' and (p_subject is null or p.subject_id=p_subject)
   and exists(select 1 from public.profiles me where me.id=auth.uid() and me.academic_department_id=p.department_id and me.academic_stage_id=p.stage_id and (p.shift is null or me.study_shift=p.shift))
 order by p.created_at desc limit 100
$$;
revoke all on function public.riwaq_community_list_v90(uuid) from public;
grant execute on function public.riwaq_community_list_v90(uuid) to anon,authenticated;

create or replace function public.riwaq_community_replies_list_v90(p_post uuid)
returns table(id uuid,body text,author_name text,created_at timestamptz)
language sql stable security definer set search_path='' as $$
 select r.id,r.body,case when r.author_id=auth.uid() then coalesce(p.display_name,'طالب') else 'طالب رواق' end,r.created_at
 from public.riwaq_community_replies_v90 r
 join public.riwaq_community_posts_v90 t on t.id=r.post_id and t.status='approved'
 left join public.profiles p on p.id=r.author_id
 where r.post_id=p_post and r.status='approved'
   and exists(select 1 from public.profiles me join public.riwaq_community_posts_v90 cp on cp.id=p_post where me.id=auth.uid() and me.academic_department_id=cp.department_id and me.academic_stage_id=cp.stage_id and (cp.shift is null or me.study_shift=cp.shift))
 order by r.created_at asc limit 100
$$;
revoke all on function public.riwaq_community_replies_list_v90(uuid) from public;
grant execute on function public.riwaq_community_replies_list_v90(uuid) to anon,authenticated;

create or replace function public.riwaq_community_submit_v90(p_title text,p_body text,p_subject uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare track record; new_id uuid;
begin
  if auth.uid() is null then raise exception 'سجّل الدخول للمشاركة.'; end if;
  if char_length(btrim(coalesce(p_title,''))) not between 4 and 140 or char_length(btrim(coalesce(p_body,''))) not between 8 and 4000 then raise exception 'تحقق من العنوان والتفاصيل.'; end if;
  select d.id department_id,st.id stage_id,g.shift,g.code group_code into track
  from public.profiles p join public.academic_groups g on g.id=p.academic_group_id
  join public.academic_stages st on st.id=g.stage_id join public.academic_departments d on d.id=st.department_id
  where p.id=auth.uid() and p.academic_stage_id=st.id and p.academic_department_id=d.id and p.study_shift=g.shift;
  if not found then raise exception 'احفظ مسارك الدراسي أولاً.'; end if;
  if (select count(*) from public.riwaq_community_posts_v90 p where p.author_id=auth.uid() and p.created_at>now()-interval '10 minutes')>=3 then raise exception 'أرسلت عدة مشاركات خلال فترة قصيرة. انتظر قليلاً.'; end if;
  if p_subject is not null and not exists(select 1 from public.subjects s where s.id=p_subject and s.academic_department_id=track.department_id and s.academic_stage_id=track.stage_id) then raise exception 'المادة لا تطابق مسارك الدراسي.'; end if;
  insert into public.riwaq_community_posts_v90(author_id,subject_id,department_id,stage_id,shift,group_code,title,body)
  values(auth.uid(),p_subject,track.department_id,track.stage_id,track.shift,track.group_code,btrim(p_title),btrim(p_body)) returning id into new_id;
  return new_id;
end $$;
revoke all on function public.riwaq_community_submit_v90(text,text,uuid) from public,anon;
grant execute on function public.riwaq_community_submit_v90(text,text,uuid) to authenticated;

create or replace function public.riwaq_community_reply_v90(p_post uuid,p_body text)
returns uuid language plpgsql security definer set search_path='' as $$
declare new_id uuid;
begin
  if auth.uid() is null then raise exception 'سجّل الدخول للرد.'; end if;
  if char_length(btrim(coalesce(p_body,''))) not between 2 and 2500 then raise exception 'الرد قصير جداً أو طويل جداً.'; end if;
  if not exists(
    select 1 from public.riwaq_community_posts_v90 p
    join public.profiles me on me.id=auth.uid()
    where p.id=p_post and p.status='approved'
      and p.department_id=me.academic_department_id and p.stage_id=me.academic_stage_id
      and (p.shift is null or p.shift=me.study_shift)
  ) then raise exception 'المشاركة غير متاحة ضمن مسارك الدراسي.'; end if;
  if (select count(*) from public.riwaq_community_replies_v90 r where r.author_id=auth.uid() and r.created_at>now()-interval '10 minutes')>=8 then
    raise exception 'أرسلت عدة ردود خلال فترة قصيرة. انتظر قليلاً.';
  end if;
  insert into public.riwaq_community_replies_v90(post_id,author_id,body) values(p_post,auth.uid(),btrim(p_body)) returning id into new_id;
  return new_id;
end $$;
revoke all on function public.riwaq_community_reply_v90(uuid,text) from public,anon;
grant execute on function public.riwaq_community_reply_v90(uuid,text) to authenticated;

create or replace function public.riwaq_community_review_v90(p_type text,p_id uuid,p_status text)
returns boolean language plpgsql security definer set search_path='' as $$
declare allowed boolean;
begin
  if auth.uid() is null or p_status not in ('approved','hidden','rejected') then raise exception 'طلب غير صالح.'; end if;
  allowed:=public.riwaq_is_owner() or public.riwaq_can('study_moderation');
  if not allowed then raise exception 'لا تملك صلاحية مراجعة المشاركات.'; end if;
  if p_type='post' then update public.riwaq_community_posts_v90 set status=p_status,updated_at=now() where id=p_id;
  elsif p_type='reply' then update public.riwaq_community_replies_v90 set status=p_status where id=p_id;
  else raise exception 'نوع السجل غير صالح.'; end if;
  return found;
end $$;
revoke all on function public.riwaq_community_review_v90(text,uuid,text) from public,anon;
grant execute on function public.riwaq_community_review_v90(text,uuid,text) to authenticated;


create or replace function public.riwaq_community_pending_v90()
returns table(id uuid,record_type text,title text,body text,subject_name text,created_at timestamptz)
language plpgsql stable security definer set search_path='' as $$
begin
  if not (public.riwaq_is_owner() or public.riwaq_can('study_moderation')) then
    raise exception 'لا تملك صلاحية مراجعة المشاركات.';
  end if;
  return query
  select p.id,'post'::text,p.title,p.body,coalesce(s.name,'عام'),p.created_at
  from public.riwaq_community_posts_v90 p left join public.subjects s on s.id=p.subject_id
  where p.status='pending'
  union all
  select r.id,'reply'::text,'رد على مشاركة',r.body,'',r.created_at
  from public.riwaq_community_replies_v90 r where r.status='pending'
  order by created_at desc limit 200;
end $$;
revoke all on function public.riwaq_community_pending_v90() from public,anon;
grant execute on function public.riwaq_community_pending_v90() to authenticated;


-- Student absence correction workflow. A teacher must review every request.
alter table riwaq_attendance.roll drop constraint if exists roll_method_check;
alter table riwaq_attendance.roll add constraint rq90_roll_method_check
  check(method is null or method in ('manual','online','correction'));

create table if not exists riwaq_attendance.absence_correction_requests (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references riwaq_attendance.sessions(id) on delete cascade,
  enrollment_id uuid not null references riwaq_attendance.enrollments(id) on delete cascade,
  reason text not null check(char_length(btrim(reason)) between 8 and 1200),
  status text not null default 'pending' check(status in ('pending','approved','rejected')),
  review_note text not null default '' check(char_length(review_note)<=1200),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null
);
alter table riwaq_attendance.absence_correction_requests enable row level security;
revoke all on riwaq_attendance.absence_correction_requests from public,anon,authenticated;
create index if not exists rq90_absence_requests_status on riwaq_attendance.absence_correction_requests(status,created_at desc);
create unique index if not exists rq90_one_pending_absence_request on riwaq_attendance.absence_correction_requests(session_id,enrollment_id) where status='pending';

create or replace function public.rq90_my_absence_sessions()
returns table(session_id uuid,subject_name text,opened_at timestamptz,group_code text)
language sql stable security definer set search_path='' as $$
 select s.id,sub.name,s.opened_at,g.code
 from riwaq_attendance.enrollments e
 join riwaq_attendance.roll r on r.enrollment_id=e.id
 join riwaq_attendance.sessions s on s.id=r.session_id and s.closed_at is not null
 join riwaq_attendance.assignments a on a.id=s.assignment_id
 join public.subjects sub on sub.id=a.subject_id
 join public.academic_groups g on g.id=a.group_id
 where e.user_id=auth.uid() and r.marked_at is null
   and not exists(select 1 from riwaq_attendance.absence_correction_requests q where q.session_id=s.id and q.enrollment_id=e.id and q.status in ('pending','approved'))
 order by s.opened_at desc limit 100
$$;
revoke all on function public.rq90_my_absence_sessions() from public,anon;
grant execute on function public.rq90_my_absence_sessions() to authenticated;

create or replace function public.rq90_my_absence_requests()
returns table(id uuid,subject_name text,opened_at timestamptz,reason text,status text,review_note text,created_at timestamptz)
language sql stable security definer set search_path='' as $$
 select q.id,sub.name,s.opened_at,q.reason,q.status,q.review_note,q.created_at
 from riwaq_attendance.absence_correction_requests q
 join riwaq_attendance.enrollments e on e.id=q.enrollment_id and e.user_id=auth.uid()
 join riwaq_attendance.sessions s on s.id=q.session_id
 join riwaq_attendance.assignments a on a.id=s.assignment_id
 join public.subjects sub on sub.id=a.subject_id
 order by q.created_at desc limit 100
$$;
revoke all on function public.rq90_my_absence_requests() from public,anon;
grant execute on function public.rq90_my_absence_requests() to authenticated;

create or replace function public.rq90_request_absence_correction(p_session uuid,p_reason text)
returns uuid language plpgsql security definer set search_path='' as $$
declare enrollment uuid; result uuid;
begin
  if auth.uid() is null then raise exception 'سجّل الدخول أولاً.'; end if;
  if char_length(btrim(coalesce(p_reason,''))) not between 8 and 1200 then raise exception 'اكتب سبباً واضحاً بين 8 و1200 حرف.'; end if;
  select e.id into enrollment
  from riwaq_attendance.enrollments e
  join riwaq_attendance.roll r on r.enrollment_id=e.id and r.session_id=p_session
  join riwaq_attendance.sessions s on s.id=r.session_id
  where e.user_id=auth.uid() and r.marked_at is null and s.closed_at is not null
  for update of r;
  if not found then raise exception 'لا يوجد غياب مؤهل لطلب التصحيح لهذه المحاضرة.'; end if;
  insert into riwaq_attendance.absence_correction_requests(session_id,enrollment_id,reason)
  values(p_session,enrollment,btrim(p_reason)) returning id into result;
  return result;
exception when unique_violation then raise exception 'سبق أن أرسلت طلباً لهذه المحاضرة.';
end $$;
revoke all on function public.rq90_request_absence_correction(uuid,text) from public,anon;
grant execute on function public.rq90_request_absence_correction(uuid,text) to authenticated;

create or replace function public.rq90_teacher_absence_requests()
returns table(id uuid,session_id uuid,student_name text,student_code text,subject_name text,opened_at timestamptz,reason text,created_at timestamptz)
language sql stable security definer set search_path='' as $$
 select q.id,q.session_id,e.name,e.code,sub.name,s.opened_at,q.reason,q.created_at
 from riwaq_attendance.absence_correction_requests q
 join riwaq_attendance.sessions s on s.id=q.session_id
 join riwaq_attendance.assignments a on a.id=s.assignment_id and riwaq_attendance.can_run(a.id)
 join riwaq_attendance.enrollments e on e.id=q.enrollment_id
 join public.subjects sub on sub.id=a.subject_id
 where q.status='pending'
 order by q.created_at asc limit 200
$$;
revoke all on function public.rq90_teacher_absence_requests() from public,anon;
grant execute on function public.rq90_teacher_absence_requests() to authenticated;

create or replace function public.rq90_review_absence_request(p_request uuid,p_approve boolean,p_note text default '')
returns boolean language plpgsql security definer set search_path='' as $$
declare req riwaq_attendance.absence_correction_requests; assignment uuid;
begin
  select q.* into req from riwaq_attendance.absence_correction_requests q where q.id=p_request and q.status='pending' for update;
  if not found then raise exception 'الطلب غير موجود أو تمت مراجعته.'; end if;
  select s.assignment_id into assignment from riwaq_attendance.sessions s where s.id=req.session_id;
  if not riwaq_attendance.can_run(assignment) then raise exception 'لا تملك صلاحية مراجعة هذا الطلب.'; end if;
  if char_length(coalesce(p_note,''))>1200 then raise exception 'ملاحظة المراجعة طويلة جداً.'; end if;
  if p_approve then
    update riwaq_attendance.roll set marked_at=clock_timestamp(),method='correction'
    where session_id=req.session_id and enrollment_id=req.enrollment_id and marked_at is null;
    if not found then raise exception 'تم تعديل سجل الحضور مسبقاً؛ لم يجر أي تغيير.'; end if;
  end if;
  update riwaq_attendance.absence_correction_requests
  set status=case when p_approve then 'approved' else 'rejected' end,
      review_note=btrim(coalesce(p_note,'')),reviewed_at=clock_timestamp(),reviewed_by=auth.uid()
  where id=p_request;
  return true;
end $$;
revoke all on function public.rq90_review_absence_request(uuid,boolean,text) from public,anon;
grant execute on function public.rq90_review_absence_request(uuid,boolean,text) to authenticated;

notify pgrst,'reload schema';
commit;
