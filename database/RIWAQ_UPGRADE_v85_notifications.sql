-- Apply after RIWAQ_SECURITY_v80.sql. Existing notifications and votes are retained.
begin;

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
