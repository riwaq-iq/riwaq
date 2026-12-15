-- Riwaq v73. Apply after RIWAQ_UPGRADE_v72.sql.
begin;

alter table public.riwaq_delegations drop constraint if exists riwaq_delegations_permission_check;
alter table public.riwaq_delegations add constraint riwaq_delegations_permission_check check (
  permission in ('notices', 'past_papers', 'timetable', 'rooms', 'exams', 'assignments', 'materials', 'notes', 'resources', 'study_moderation', 'services', 'events', 'announcements', 'overlays', 'review', 'reports', 'campus_hours', 'campus_lecture', 'campus_makeup', 'campus_lab', 'campus_room', 'campus_exam', 'campus_assignment', 'campus_chapter', 'campus_file', 'campus_paper', 'campus_quiz', 'campus_term', 'campus_resource', 'campus_archive', 'campus_qa', 'campus_summary', 'campus_session', 'campus_service', 'campus_deadline', 'campus_quality', 'campus_missing', 'campus_term_request')
);

CREATE OR REPLACE FUNCTION public.riwaq_save_delegation_v57(p_id uuid, p_rule jsonb, p_title text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
 r public.riwaq_delegations;
 saved uuid;
BEGIN
 IF NOT public.riwaq_is_owner() THEN RAISE EXCEPTION 'Owner access required.' USING ERRCODE = '42501'; END IF;
 r := jsonb_populate_record(NULL::public.riwaq_delegations, p_rule);
 r.enabled := coalesce(r.enabled, true);
 r.can_view := coalesce(r.can_view, false);
 r.can_create := coalesce(r.can_create, false);
 r.can_update := coalesce(r.can_update, false);
 r.can_hide := coalesce(r.can_hide, false);
 r.can_publish := coalesce(r.can_publish, false);
 IF r.can_publish AND left(r.permission,7) <> 'campus_' AND r.permission NOT IN
     ('materials','notes','timetable','exams','assignments','events','resources','announcements','notices','past_papers','overlays') THEN
   RAISE EXCEPTION 'هذا القسم لا يدعم صلاحية النشر.';
 END IF;
 r.can_delete := coalesce(r.can_delete, false);
 IF r.user_id IS NULL OR r.user_id = auth.uid() THEN RAISE EXCEPTION 'Choose a different account.'; END IF;
 IF NOT (coalesce(r.can_view,false) OR coalesce(r.can_create,false) OR coalesce(r.can_update,false)
     OR coalesce(r.can_hide,false) OR coalesce(r.can_delete,false) OR r.can_publish) THEN RAISE EXCEPTION 'Choose at least one permission.'; END IF;
 IF char_length(coalesce(p_title,'')) > 100 THEN RAISE EXCEPTION 'The role title is too long.'; END IF;
 -- Serialize writes for this account, including simultaneous requests from two tabs.
 LOCK TABLE public.riwaq_delegations IN SHARE ROW EXCLUSIVE MODE;
 PERFORM 1 FROM public.profiles WHERE id = r.user_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Account not found.'; END IF;
 IF p_id IS NULL THEN
   SELECT id INTO p_id FROM public.riwaq_delegations d WHERE d.user_id = r.user_id
   AND d.permission = r.permission AND d.university_id IS NOT DISTINCT FROM r.university_id
   AND d.department_id IS NOT DISTINCT FROM r.department_id AND d.stage_id IS NOT DISTINCT FROM r.stage_id
   AND d.shift IS NOT DISTINCT FROM r.shift AND d.group_code IS NOT DISTINCT FROM r.group_code;
 END IF;
 IF p_id IS NULL THEN
   INSERT INTO public.riwaq_delegations(user_id,permission,university_id,department_id,stage_id,shift,group_code,
     enabled,can_view,can_create,can_update,can_hide,can_delete,can_publish)
   VALUES(r.user_id,r.permission,r.university_id,r.department_id,r.stage_id,r.shift,r.group_code,
     r.enabled,r.can_view,r.can_create,r.can_update,r.can_hide,r.can_delete,r.can_publish) RETURNING id INTO saved;
 ELSE
   UPDATE public.riwaq_delegations SET permission=r.permission, university_id=r.university_id,
     department_id=r.department_id, stage_id=r.stage_id, shift=r.shift, group_code=r.group_code,
     enabled=r.enabled, can_view=r.can_view, can_create=r.can_create, can_update=r.can_update,
     can_hide=r.can_hide, can_delete=r.can_delete, can_publish=r.can_publish WHERE id=p_id AND user_id=r.user_id RETURNING id INTO saved;
 END IF;
 IF saved IS NULL THEN RAISE EXCEPTION 'This delegation no longer belongs to the selected account.'; END IF;
 UPDATE public.profiles SET job_title = btrim(coalesce(p_title,'')) WHERE id = r.user_id;
 RETURN saved;
END;
$$;

-- Permissions match the normalized audience of each row.
create or replace function public.riwaq_overlay_action_v73(
  item public.riwaq_overlays, operation text
) returns boolean language sql stable security invoker set search_path = '' as $$
  select public.riwaq_can_action(
    'overlays', operation, item.university_id, item.department_id,
    item.stage_id, item.shift, item.group_code
  );
$$;
revoke all on function public.riwaq_overlay_action_v73(public.riwaq_overlays,text) from public, anon;
grant execute on function public.riwaq_overlay_action_v73(public.riwaq_overlays,text) to authenticated;

create or replace function public.riwaq_overlay_guard_v73()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  audience_changed boolean;
  scheduling_changed boolean;
begin
  if (auth.uid() is null and coalesce(auth.role(),'') = ''
      and current_user not in ('anon','authenticated'))
      or auth.role() = 'service_role' or public.riwaq_is_owner() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.active and not public.riwaq_overlay_action_v73(new,'publish') then
      raise exception 'يتطلب تفعيل الإعلان صلاحية النشر.' using errcode = '42501';
    end if;
    return new;
  end if;
  if old.id is distinct from new.id or old.created_at is distinct from new.created_at then
    raise exception 'لا يمكن تعديل هوية الإعلان.' using errcode = '42501';
  end if;
  if (to_jsonb(old) - array['active','updated_at']) is distinct from
     (to_jsonb(new) - array['active','updated_at'])
     and (not public.riwaq_overlay_action_v73(old,'update')
          or not public.riwaq_overlay_action_v73(new,'update')) then
    raise exception 'يتطلب تغيير بيانات الإعلان صلاحية التعديل في النطاقين.' using errcode = '42501';
  end if;
  audience_changed := row(old.university_id,old.department_id,old.stage_id,old.shift,old.group_code,old.room_id,old.page_key,old.kind)
    is distinct from row(new.university_id,new.department_id,new.stage_id,new.shift,new.group_code,new.room_id,new.page_key,new.kind);
  scheduling_changed := row(old.starts_on,old.ends_on) is distinct from row(new.starts_on,new.ends_on);
  if old.active and (not new.active or audience_changed or scheduling_changed)
     and not public.riwaq_overlay_action_v73(old,'hide') then
    raise exception 'يتطلب تغيير ظهور الإعلان الحالي صلاحية الإخفاء.' using errcode = '42501';
  end if;
  if new.active and (not old.active or audience_changed or scheduling_changed)
     and not public.riwaq_overlay_action_v73(new,'publish') then
    raise exception 'يتطلب تغيير ظهور الإعلان الجديد صلاحية النشر.' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.riwaq_overlay_guard_v73() from public, anon, authenticated;
drop trigger if exists riwaq98_overlay_guard_v73 on public.riwaq_overlays;
create trigger riwaq98_overlay_guard_v73 before insert or update on public.riwaq_overlays
  for each row execute function public.riwaq_overlay_guard_v73();

drop policy if exists riwaq73_overlays_archive on public.riwaq_overlays;
create policy riwaq73_overlays_archive on public.riwaq_overlays for select to authenticated
  using (public.riwaq_can('overlays',university_id,department_id,stage_id,shift,group_code));
drop policy if exists riwaq57_overlays_scope on public.riwaq_overlays;
create policy riwaq57_overlays_scope on public.riwaq_overlays as restrictive
  for select to authenticated using (
    (public.riwaq_v56_can_read_notice(university_id,department_id,stage_id,shift,group_code)
      and public.riwaq_can_read_room_v57(room_id))
    or public.riwaq_can('overlays',university_id,department_id,stage_id,shift,group_code)
  );
drop policy if exists riwaq73_overlays_create on public.riwaq_overlays;
create policy riwaq73_overlays_create on public.riwaq_overlays for insert to authenticated
  with check (public.riwaq_overlay_action_v73(riwaq_overlays,'create'));

drop policy if exists riwaq73_overlays_update on public.riwaq_overlays;
create policy riwaq73_overlays_update on public.riwaq_overlays for update to authenticated
  using (public.riwaq_overlay_action_v73(riwaq_overlays,'update')
      or public.riwaq_overlay_action_v73(riwaq_overlays,'publish')
      or public.riwaq_overlay_action_v73(riwaq_overlays,'hide'))
  with check (public.riwaq_overlay_action_v73(riwaq_overlays,'update')
      or public.riwaq_overlay_action_v73(riwaq_overlays,'publish')
      or public.riwaq_overlay_action_v73(riwaq_overlays,'hide'));

drop policy if exists riwaq73_overlays_delete on public.riwaq_overlays;
create policy riwaq73_overlays_delete on public.riwaq_overlays for delete to authenticated
  using (public.riwaq_overlay_action_v73(riwaq_overlays,'delete'));

create or replace view public.riwaq_overlay_archive_v73 with (security_invoker = true) as
  select * from public.riwaq_overlays
  where public.riwaq_can('overlays',university_id,department_id,stage_id,shift,group_code);
revoke all on public.riwaq_overlay_archive_v73 from public, anon, authenticated;
grant select on public.riwaq_overlay_archive_v73 to authenticated;

-- The student feed excludes administrative visibility from its audience filter.
create or replace view public.riwaq_overlay_public_v73 with (security_invoker = true) as
  select * from public.riwaq_overlays
  where active
    and (starts_on is null or starts_on <= current_date)
    and (ends_on is null or ends_on >= current_date)
    and ((auth.uid() is null
          and university_id is null and department_id is null and stage_id is null
          and shift is null and group_code is null and room_id is null)
        or (auth.uid() is not null
          and public.riwaq_v56_can_read_notice(university_id,department_id,stage_id,shift,group_code)
          and public.riwaq_can_read_room_v57(room_id)));
revoke all on public.riwaq_overlay_public_v73 from public, anon, authenticated;
grant select on public.riwaq_overlay_public_v73 to anon, authenticated;

commit;
