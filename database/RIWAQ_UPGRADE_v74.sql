-- Riwaq v74. Apply after RIWAQ_UPGRADE_v73.sql.
begin;

-- An event timestamp distinguishes a newly resolved report from a reply edit.
alter table public.riwaq_study_requests
  add column if not exists resolved_at timestamptz;

create or replace function public.riwaq_stamp_report_resolution_v74()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.kind not in ('quality', 'missing') or new.status <> 'closed' then
    new.resolved_at := null;
  elsif old.status is distinct from 'closed' then
    new.resolved_at := clock_timestamp();
  else
    new.resolved_at := old.resolved_at;
  end if;
  return new;
end;
$$;
revoke all on function public.riwaq_stamp_report_resolution_v74() from public, anon, authenticated;
drop trigger if exists riwaq74_request_resolution on public.riwaq_study_requests;
create trigger riwaq74_request_resolution before update on public.riwaq_study_requests
  for each row execute function public.riwaq_stamp_report_resolution_v74();

create index if not exists riwaq74_request_resolved
  on public.riwaq_study_requests(author_id, resolved_at desc)
  where kind in ('quality', 'missing') and resolved_at is not null;

-- Read-only preview. The existing weekly trigger still checks the same rooms
-- inside the publish transaction, including writes from older clients.
create or replace function public.riwaq_weekly_room_conflicts_v74(p_group uuid, p_rows jsonb default null)
returns table (
  day_of_week integer, room_name text, lecture_title text, lecture_start time, lecture_end time,
  reserved_group text, reserved_title text, reserved_start time, reserved_end time
)
language plpgsql stable security definer set search_path = '' as $$
declare
  track record;
begin
  if auth.uid() is null or not public.riwaq_group_access_v68(p_group, 'publish') then
    raise exception 'تحتاج إذن نشر جدول هذه المجموعة.' using errcode = '42501';
  end if;
  if p_rows is not null and
     (jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 120) then
    raise exception 'بيانات الجدول غير صالحة.';
  end if;
  select d.id department_id, d.university_id, s.id stage_id, g.shift, g.code into strict track
  from public.academic_groups g
  join public.academic_stages s on s.id = g.stage_id
  join public.academic_departments d on d.id = s.department_id
  where g.id = p_group;

  return query
  with incoming as (
    select r.day_of_week, r.slot_type, r.room_id, r.room, r.subject_id, r.title, r.start_time, r.end_time
    from jsonb_to_recordset(p_rows) as r(
      id uuid, day_of_week integer, slot_type text, room_id uuid, room text, subject_id uuid,
      title text, start_time time, end_time time, keep boolean
    )
    where r.keep is distinct from true
    union all
    select w.day_of_week::integer, w.slot_type, w.room_id, coalesce(nullif(w.room, ''), w.location),
      w.subject_id, w.title, w.start_time, w.end_time
    from public.weekly_schedule_slots w
    where w.academic_group_id = p_group and (p_rows is null or exists (
      select 1 from jsonb_to_recordset(p_rows) as r(id uuid, keep boolean)
      where r.id = w.id and r.keep is true
    ))
  ), candidates as (
    select i.*, coalesce(r.name, i.room) label,
      public.riwaq_v56_room_key(coalesce(r.name, i.room)) room_key,
      case when i.room_id is null then track.department_id else r.department_id end room_department
    from incoming i
    left join public.riwaq_rooms r on r.id = i.room_id
    where i.slot_type = 'lecture' and i.start_time < i.end_time
      and (i.room_id is null or (r.id is not null
        and (r.university_id is null or r.university_id = track.university_id)
        and (r.department_id is null or r.department_id = track.department_id)))
  )
  select i.day_of_week, i.label,
    coalesce(nullif(btrim(i.title), ''), s.name, 'محاضرة'), i.start_time, i.end_time,
    a.group_code,
    case when public.riwaq_can('timetable', a.university_id, a.academic_department_id,
        a.academic_stage_id, a.study_shift, a.group_code)
      then coalesce(nullif(btrim(a.title), ''), reserved_subject.name, 'محاضرة')
      else null end,
    a.start_time, a.end_time
  from candidates i
  join public.weekly_schedule_slots a
    on a.academic_group_id is distinct from p_group
    and a.slot_type = 'lecture' and a.day_of_week = i.day_of_week
    and a.start_time < i.end_time and i.start_time < a.end_time
    and a.university_id is not distinct from track.university_id
  left join public.riwaq_rooms old_room on old_room.id = a.room_id
  left join public.subjects s on s.id = i.subject_id
    and s.academic_department_id = track.department_id and s.academic_stage_id = track.stage_id
    and s.study_shift = track.shift and (s.group_code is null or s.group_code = track.code)
  left join public.subjects reserved_subject on reserved_subject.id = a.subject_id
  where i.room_key <> '' and (
    a.room_id = i.room_id
    or ((a.room_id is null or i.room_id is null)
      and public.riwaq_v56_room_key(coalesce(nullif(a.room, ''), a.location)) = i.room_key
      and (i.room_department is null or (a.room_id is not null and old_room.department_id is null)
        or a.academic_department_id is not distinct from i.room_department))
  )
  order by i.day_of_week, i.start_time, a.start_time, a.id
  limit 12;
end;
$$;
revoke all on function public.riwaq_weekly_room_conflicts_v74(uuid,jsonb) from public, anon;
grant execute on function public.riwaq_weekly_room_conflicts_v74(uuid,jsonb) to authenticated;

commit;
