begin;
create or replace function public.rq88_teacher_roster(p_assignment uuid)
returns table(code text,name text,member uuid) language sql stable security definer set search_path='' as $$
 select e.code,e.name,e.id from riwaq_attendance.assignments a join riwaq_attendance.enrollments e on e.group_id=a.group_id and e.term=a.term
 where a.id=p_assignment and a.active and a.teacher_id=auth.uid() and e.active order by e.code collate "C"
$$;

create table if not exists riwaq_attendance.offline_receipts (
 draft uuid primary key, assignment_id uuid not null references riwaq_attendance.assignments,
 session_id uuid not null references riwaq_attendance.sessions, payload jsonb not null
);
create or replace function public.rq88_submit(p_id uuid,p_assignment uuid,p_open timestamptz,p_close timestamptz,p_rows jsonb,p_remote uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare a riwaq_attendance.assignments; s riwaq_attendance.sessions; receipt riwaq_attendance.offline_receipts; payload jsonb; n int;
begin
 select * into a from riwaq_attendance.assignments where id=p_assignment and teacher_id=auth.uid() and active for update;
 if not found then raise exception 'التكليف غير نشط لهذا الحساب.' using errcode='42501'; end if;
 if p_id is null or p_open is null or p_close is null or p_close<p_open or p_close>now()+interval '10 minutes' or jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'راجع وقت المحاضرة وبيانات الكشف.'; end if;
 n:=jsonb_array_length(p_rows);
 if n not between 1 and 2000 or exists(select 1 from jsonb_array_elements(p_rows) r where jsonb_typeof(r->'present') is distinct from 'boolean')
 or n<>(select count(distinct x.code) from jsonb_to_recordset(p_rows) x(code text)) then raise exception 'الكشف فارغ أو يحتوي على صفوف غير صالحة.';end if;
 select jsonb_build_array(p_remote,p_open,p_close,jsonb_agg(jsonb_build_array(x.code,x.name,x.present) order by x.code collate "C")) into payload
 from jsonb_to_recordset(p_rows) x(code text,name text,present boolean);
 select * into receipt from riwaq_attendance.offline_receipts where draft=p_id;
 if found then
  if receipt.assignment_id<>p_assignment or (receipt.payload<>payload and not (
   p_remote is not null and p_remote=receipt.session_id and (receipt.payload-3)=(payload-3) and payload->3=(
      select jsonb_agg(jsonb_build_array(r.code,r.name,r.marked_at is not null) order by r.code collate "C")
      from riwaq_attendance.roll r where r.session_id=receipt.session_id)
  ) is true) then raise exception 'سبق اعتماد نسخة مختلفة من هذه المحاضرة.';end if;
  return receipt.session_id;
 end if;
 perform riwaq_attendance.group_lock(a.group_id,a.term);
 if p_remote is null then
  if exists(select 1 from riwaq_attendance.sessions where assignment_id=a.id and opened_at<=p_close and coalesce(closed_at,'infinity')>=p_open) then raise exception 'يتداخل وقت الكشف مع محاضرة موجودة. راجع دفتر المحاضرات قبل الاعتماد.';end if;
  insert into riwaq_attendance.sessions(id,assignment_id,opened_at,closed_at) values(p_id,a.id,p_open,p_close) returning * into s;
  insert into riwaq_attendance.roll(session_id,enrollment_id,code,name) select s.id,e.id,e.code,e.name from riwaq_attendance.enrollments e where e.group_id=a.group_id and e.term=a.term and e.active;
 else
  select * into s from riwaq_attendance.sessions where id=p_remote and assignment_id=a.id for update;
  if not found or s.closed_at is not null or abs(extract(epoch from(s.opened_at-p_open)))>1 then raise exception 'محاضرة الأونلاين مغلقة أو لا تطابق هذا الكشف.'; end if;
 end if;
 if n<>(select count(*) from riwaq_attendance.roll where session_id=s.id) or exists(
 select 1 from jsonb_to_recordset(p_rows) x(code text,name text,member uuid) left join riwaq_attendance.roll r on r.session_id=s.id and r.code=x.code
 where r.enrollment_id is null or r.name is distinct from x.name or (x.member is not null and r.enrollment_id<>x.member))
 then raise exception 'أسماء أو أكواد الملف لا تطابق كشف المجموعة. راجعها مع المسؤول.';end if;
 update riwaq_attendance.roll r set marked_at=p_close,method='manual' from jsonb_to_recordset(p_rows) x(code text,present boolean)
 where r.session_id=s.id and r.code=x.code and x.present and r.marked_at is null;
 update riwaq_attendance.sessions set closed_at=p_close,online=false where id=s.id;
 insert into riwaq_attendance.offline_receipts values(p_id,a.id,s.id,payload);
 return s.id;
end $$;
create or replace function public.rq88_archive_roster(p_group uuid,p_term text) returns void language plpgsql security definer set search_path='' as $$
begin
 perform riwaq_attendance.owner_only(); perform riwaq_attendance.group_lock(p_group,p_term);
 update riwaq_attendance.enrollments set active=false where group_id=p_group and term=p_term and active;
end $$;
revoke all on function public.rq88_teacher_roster(uuid),public.rq88_submit(uuid,uuid,timestamptz,timestamptz,jsonb,uuid),public.rq88_archive_roster(uuid,text) from public,anon;
grant execute on function public.rq88_teacher_roster(uuid),public.rq88_submit(uuid,uuid,timestamptz,timestamptz,jsonb,uuid),public.rq88_archive_roster(uuid,text) to authenticated;
commit;
