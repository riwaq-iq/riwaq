begin;
create or replace function public.rq87_my_attendance()
returns table(subject_name text, opened_at timestamptz, present boolean)
language sql stable security definer set search_path='' as $$
 select sub.name,s.opened_at,r.marked_at is not null
 from riwaq_attendance.enrollments e
 join riwaq_attendance.roll r on r.enrollment_id=e.id
 join riwaq_attendance.sessions s on s.id=r.session_id
 join riwaq_attendance.assignments a on a.id=s.assignment_id
 join public.subjects sub on sub.id=a.subject_id
 where e.user_id=auth.uid() and s.closed_at is not null
 order by s.opened_at desc,s.id
$$;
revoke all on function public.rq87_my_attendance() from public,anon;
grant execute on function public.rq87_my_attendance() to authenticated;
commit;
