-- Riwaq v71. Apply after RIWAQ_UPGRADE_v70.sql.
begin;

-- Existing combined grants retain both operations until the owner edits them.
do $$
begin
  if not exists (select 1 from public.riwaq_schema_migrations where migration_key='v71_split_publication') then
    update public.riwaq_delegations set can_publish = true
      where can_hide and permission in ('materials','notes','timetable','exams','assignments','events','resources','announcements');
    insert into public.riwaq_schema_migrations(migration_key) values ('v71_split_publication');
  end if;
end;
$$;

alter table public.notes add column if not exists contributor_title text;
alter table public.riwaq_posts add column if not exists contributor_title text;
alter table public.riwaq_notifications add column if not exists contributor_title text;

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
     ('materials','notes','timetable','exams','assignments','events','resources','announcements') THEN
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

CREATE OR REPLACE FUNCTION public.riwaq51_visibility_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
 oldj jsonb := to_jsonb(OLD); newj jsonb := to_jsonb(NEW);
 perm text; old_perm text; vis text; univ uuid; dept uuid; stage uuid; shift_val text; group_val text;
 old_univ uuid; old_dept uuid; old_stage uuid; old_shift text; old_group text;
 old_visible boolean; new_visible boolean; operation text;
BEGIN
 -- Supabase SQL Editor / server admin migration has no end-user JWT. A normal
 -- anonymous request has the anon JWT role, so it does NOT bypass checks.
 IF auth.uid() IS NULL AND coalesce(auth.role(),'') = ''
    AND current_user NOT IN ('authenticated','anon') THEN
   RETURN NEW;
 END IF;
 IF auth.role()='service_role' OR public.riwaq_is_owner() THEN RETURN NEW; END IF;
 IF TG_TABLE_NAME='subjects' THEN perm='materials'; vis='is_visible';
 ELSIF TG_TABLE_NAME='notes' THEN perm='notes'; vis='is_visible';
 ELSIF TG_TABLE_NAME='schedule_events' THEN
   perm=CASE NEW.event_type WHEN 'assignment' THEN 'assignments'
     WHEN 'exam' THEN 'exams' ELSE 'timetable' END;vis='is_visible';
 ELSIF TG_TABLE_NAME='riwaq_posts' THEN
   perm=public.riwaq_post_permission(NEW.kind);vis='published';
 ELSIF TG_TABLE_NAME='riwaq_notifications' THEN perm='announcements';vis='published';
 ELSE RAISE EXCEPTION 'Unsupported visibility table'; END IF;
 univ=NULLIF(newj->>'university_id','')::uuid;
 dept=COALESCE(NULLIF(newj->>'department_id','')::uuid,NULLIF(newj->>'academic_department_id','')::uuid);
 stage=COALESCE(NULLIF(newj->>'stage_id','')::uuid,NULLIF(newj->>'academic_stage_id','')::uuid);
 shift_val=COALESCE(newj->>'shift',newj->>'study_shift');group_val=newj->>'group_code';
 -- Automated notices from secured schedule/note operations have their own permission checks.
 IF TG_OP='INSERT' AND TG_TABLE_NAME='riwaq_notifications'
    AND current_user NOT IN ('authenticated','anon')
    AND ((newj->>'schedule_change')::boolean OR newj->>'study_note_id' IS NOT NULL) THEN
   RETURN NEW;
 END IF;
 IF TG_OP='INSERT' THEN
   IF (newj->>vis)::boolean IS TRUE AND
      NOT public.riwaq_can_action(perm,'publish',univ,dept,stage,shift_val,group_val) THEN
     RAISE EXCEPTION 'لا تملك صلاحية نشر هذا العنصر.' USING ERRCODE='42501';
   END IF;
   RETURN NEW;
 END IF;
 old_perm := CASE TG_TABLE_NAME
   WHEN 'riwaq_posts' THEN public.riwaq_post_permission(oldj->>'kind')
   WHEN 'schedule_events' THEN CASE oldj->>'event_type' WHEN 'assignment' THEN 'assignments'
       WHEN 'exam' THEN 'exams' ELSE 'timetable' END
   ELSE perm END;
 old_univ := (oldj->>'university_id')::uuid;
 old_dept := coalesce(oldj->>'department_id',oldj->>'academic_department_id')::uuid;
 old_stage := coalesce(oldj->>'stage_id',oldj->>'academic_stage_id')::uuid;
 old_shift := coalesce(oldj->>'shift',oldj->>'study_shift');
 old_group := oldj->>'group_code';

 old_visible := (oldj->>vis)::boolean;
 new_visible := (newj->>vis)::boolean;
 IF new_visible IS DISTINCT FROM old_visible THEN
   operation := CASE WHEN new_visible THEN 'publish' ELSE 'hide' END;
 ELSIF new_visible AND TG_TABLE_NAME IN ('riwaq_posts','riwaq_notifications') THEN
   -- Scheduled content can enter or leave the student view without flipping its flag.
   old_visible := coalesce((oldj->>'publish_at')::timestamptz <= now(),true)
     AND coalesce((oldj->>'expires_at')::timestamptz > now(),true);
   new_visible := coalesce((newj->>'publish_at')::timestamptz <= now(),true)
     AND coalesce((newj->>'expires_at')::timestamptz > now(),true);
   IF new_visible IS DISTINCT FROM old_visible THEN
     operation := CASE WHEN new_visible THEN 'publish' ELSE 'hide' END;
   END IF;
 END IF;
 IF operation IS NOT NULL AND (
     NOT public.riwaq_can_action(old_perm,operation,old_univ,old_dept,old_stage,old_shift,old_group)
     OR NOT public.riwaq_can_action(perm,operation,univ,dept,stage,shift_val,group_val)
   ) THEN
   RAISE EXCEPTION 'لا تملك صلاحية النشر أو الإخفاء لهذا العنصر.' USING ERRCODE='42501';
 END IF;
 IF (newj-vis-'updated_at'-'contributor_title') IS DISTINCT FROM (oldj-vis-'updated_at'-'contributor_title') AND (
     NOT public.riwaq_can_action(old_perm,'update',old_univ,old_dept,old_stage,old_shift,old_group)
     OR NOT public.riwaq_can_action(perm,'update',univ,dept,stage,shift_val,group_val)
   ) THEN
   RAISE EXCEPTION 'لا تملك صلاحية تعديل هذا العنصر.' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END $$;

drop trigger if exists riwaq51_guard_subject_visibility on public.subjects;
create trigger riwaq51_guard_subject_visibility before insert or update on public.subjects
  for each row execute function public.riwaq51_visibility_guard();

drop trigger if exists riwaq51_guard_note_visibility on public.notes;
create trigger riwaq51_guard_note_visibility before insert or update on public.notes
  for each row execute function public.riwaq51_visibility_guard();

drop trigger if exists riwaq51_guard_event_visibility on public.schedule_events;
create trigger riwaq51_guard_event_visibility before insert or update on public.schedule_events
  for each row execute function public.riwaq51_visibility_guard();

drop trigger if exists riwaq51_guard_post_visibility on public.riwaq_posts;
create trigger riwaq51_guard_post_visibility before insert or update on public.riwaq_posts
  for each row execute function public.riwaq51_visibility_guard();

drop trigger if exists riwaq51_guard_notification_visibility on public.riwaq_notifications;
create trigger riwaq51_guard_notification_visibility before insert or update on public.riwaq_notifications
  for each row execute function public.riwaq51_visibility_guard();

-- Only the owner-assigned display title is copied. The browser cannot set it.
create or replace function public.riwaq71_attribution()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  visible_field text := case when TG_TABLE_NAME='notes' then 'is_visible' else 'published' end;
  incoming jsonb := to_jsonb(new);
  previous jsonb := to_jsonb(old);
begin
  if TG_OP='UPDATE' then
    new.contributor_title := old.contributor_title;
    if incoming - visible_field - 'updated_at' - 'contributor_title'
       = previous - visible_field - 'updated_at' - 'contributor_title'
       and not ((incoming->>visible_field)::boolean is true and
                (previous->>visible_field)::boolean is not true) then
      return new;
    end if;
  else
    new.contributor_title := null;
  end if;
  if auth.uid() is not null then
    select nullif(btrim(p.job_title),'') into new.contributor_title
      from public.profiles p where p.id=auth.uid();
  end if;
  return new;
end;
$$;
revoke all on function public.riwaq71_attribution() from public,anon,authenticated;

drop trigger if exists riwaq99_attribution on public.notes;
create trigger riwaq99_attribution before insert or update on public.notes
  for each row execute function public.riwaq71_attribution();

drop trigger if exists riwaq99_attribution on public.riwaq_posts;
create trigger riwaq99_attribution before insert or update on public.riwaq_posts
  for each row execute function public.riwaq71_attribution();

drop trigger if exists riwaq99_attribution on public.riwaq_notifications;
create trigger riwaq99_attribution before insert or update on public.riwaq_notifications
  for each row execute function public.riwaq71_attribution();

DROP POLICY IF EXISTS riwaq46_delegate_subject_update ON public.subjects;
CREATE POLICY riwaq46_delegate_subject_update ON public.subjects FOR UPDATE TO authenticated
 USING(public.riwaq_can_action('materials','update',university_id,academic_department_id,academic_stage_id,study_shift,group_code)
   OR public.riwaq_can_action('materials','hide',university_id,academic_department_id,academic_stage_id,study_shift,group_code)
   OR public.riwaq_can_action('materials','publish',university_id,academic_department_id,academic_stage_id,study_shift,group_code))
 WITH CHECK(public.riwaq_can_action('materials','update',university_id,academic_department_id,academic_stage_id,study_shift,group_code)
   OR public.riwaq_can_action('materials','hide',university_id,academic_department_id,academic_stage_id,study_shift,group_code)
   OR public.riwaq_can_action('materials','publish',university_id,academic_department_id,academic_stage_id,study_shift,group_code));

DROP POLICY IF EXISTS riwaq46_delegate_notes_update ON public.notes;
CREATE POLICY riwaq46_delegate_notes_update ON public.notes FOR UPDATE TO authenticated
 USING(public.riwaq_can_action('notes','update',university_id,academic_department_id,academic_stage_id,study_shift,group_code)
   OR public.riwaq_can_action('notes','hide',university_id,academic_department_id,academic_stage_id,study_shift,group_code)
   OR public.riwaq_can_action('notes','publish',university_id,academic_department_id,academic_stage_id,study_shift,group_code))
 WITH CHECK(public.riwaq_can_action('notes','update',university_id,academic_department_id,academic_stage_id,study_shift,group_code)
   OR public.riwaq_can_action('notes','hide',university_id,academic_department_id,academic_stage_id,study_shift,group_code)
   OR public.riwaq_can_action('notes','publish',university_id,academic_department_id,academic_stage_id,study_shift,group_code));

DROP POLICY IF EXISTS riwaq46_delegate_event_update ON public.schedule_events;
CREATE POLICY riwaq46_delegate_event_update ON public.schedule_events FOR UPDATE TO authenticated
 USING(public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'update',university_id,academic_department_id,academic_stage_id,study_shift,group_code)
   OR public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'hide',university_id,academic_department_id,academic_stage_id,study_shift,group_code)
   OR public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'publish',university_id,academic_department_id,academic_stage_id,study_shift,group_code))
 WITH CHECK(public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'update',university_id,academic_department_id,academic_stage_id,study_shift,group_code)
   OR public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'hide',university_id,academic_department_id,academic_stage_id,study_shift,group_code)
   OR public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'publish',university_id,academic_department_id,academic_stage_id,study_shift,group_code));

DROP POLICY IF EXISTS riwaq46_posts_modify ON public.riwaq_posts;
CREATE POLICY riwaq46_posts_modify ON public.riwaq_posts FOR UPDATE TO authenticated
 USING(public.riwaq_can_action(public.riwaq_post_permission(kind),'update',university_id,department_id,stage_id,shift,group_code)
   OR public.riwaq_can_action(public.riwaq_post_permission(kind),'hide',university_id,department_id,stage_id,shift,group_code)
   OR public.riwaq_can_action(public.riwaq_post_permission(kind),'publish',university_id,department_id,stage_id,shift,group_code))
 WITH CHECK(public.riwaq_can_action(public.riwaq_post_permission(kind),'update',university_id,department_id,stage_id,shift,group_code)
   OR public.riwaq_can_action(public.riwaq_post_permission(kind),'hide',university_id,department_id,stage_id,shift,group_code)
   OR public.riwaq_can_action(public.riwaq_post_permission(kind),'publish',university_id,department_id,stage_id,shift,group_code));

DROP POLICY IF EXISTS riwaq50_notifications_update ON public.riwaq_notifications;
CREATE POLICY riwaq50_notifications_update ON public.riwaq_notifications FOR UPDATE TO authenticated
 USING(public.riwaq_can_action('announcements','update',university_id,department_id,stage_id,shift,group_code)
   OR public.riwaq_can_action('announcements','hide',university_id,department_id,stage_id,shift,group_code)
   OR public.riwaq_can_action('announcements','publish',university_id,department_id,stage_id,shift,group_code))
 WITH CHECK(public.riwaq_can_action('announcements','update',university_id,department_id,stage_id,shift,group_code)
   OR public.riwaq_can_action('announcements','hide',university_id,department_id,stage_id,shift,group_code)
   OR public.riwaq_can_action('announcements','publish',university_id,department_id,stage_id,shift,group_code));

DROP POLICY IF EXISTS riwaq52_subjects_update_guard ON public.subjects;
CREATE POLICY riwaq52_subjects_update_guard ON public.subjects AS RESTRICTIVE FOR UPDATE TO authenticated
 USING(public.riwaq_can_action('materials','update',university_id,academic_department_id,academic_stage_id,study_shift,group_code)
   OR public.riwaq_can_action('materials','hide',university_id,academic_department_id,academic_stage_id,study_shift,group_code)
   OR public.riwaq_can_action('materials','publish',university_id,academic_department_id,academic_stage_id,study_shift,group_code))
 WITH CHECK(public.riwaq_can_action('materials','update',university_id,academic_department_id,academic_stage_id,study_shift,group_code)
   OR public.riwaq_can_action('materials','hide',university_id,academic_department_id,academic_stage_id,study_shift,group_code)
   OR public.riwaq_can_action('materials','publish',university_id,academic_department_id,academic_stage_id,study_shift,group_code));

DROP POLICY IF EXISTS riwaq52_notes_update_guard ON public.notes;
CREATE POLICY riwaq52_notes_update_guard ON public.notes AS RESTRICTIVE FOR UPDATE TO authenticated
 USING(public.riwaq_can_action('notes','update',university_id,academic_department_id,academic_stage_id,study_shift,group_code)
   OR public.riwaq_can_action('notes','hide',university_id,academic_department_id,academic_stage_id,study_shift,group_code)
   OR public.riwaq_can_action('notes','publish',university_id,academic_department_id,academic_stage_id,study_shift,group_code))
 WITH CHECK(public.riwaq_can_action('notes','update',university_id,academic_department_id,academic_stage_id,study_shift,group_code)
   OR public.riwaq_can_action('notes','hide',university_id,academic_department_id,academic_stage_id,study_shift,group_code)
   OR public.riwaq_can_action('notes','publish',university_id,academic_department_id,academic_stage_id,study_shift,group_code));

DROP POLICY IF EXISTS riwaq52_events_update_guard ON public.schedule_events;
CREATE POLICY riwaq52_events_update_guard ON public.schedule_events AS RESTRICTIVE FOR UPDATE TO authenticated
 USING(public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'update',university_id,academic_department_id,academic_stage_id,study_shift,group_code)
   OR public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'hide',university_id,academic_department_id,academic_stage_id,study_shift,group_code)
   OR public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'publish',university_id,academic_department_id,academic_stage_id,study_shift,group_code))
 WITH CHECK(public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'update',university_id,academic_department_id,academic_stage_id,study_shift,group_code)
   OR public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'hide',university_id,academic_department_id,academic_stage_id,study_shift,group_code)
   OR public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'publish',university_id,academic_department_id,academic_stage_id,study_shift,group_code));

DROP POLICY IF EXISTS riwaq52_notifications_update_guard ON public.riwaq_notifications;
CREATE POLICY riwaq52_notifications_update_guard ON public.riwaq_notifications AS RESTRICTIVE FOR UPDATE TO authenticated
 USING(public.riwaq_can_action('announcements','update',university_id,department_id,stage_id,shift,group_code)
   OR public.riwaq_can_action('announcements','hide',university_id,department_id,stage_id,shift,group_code)
   OR public.riwaq_can_action('announcements','publish',university_id,department_id,stage_id,shift,group_code))
 WITH CHECK(public.riwaq_can_action('announcements','update',university_id,department_id,stage_id,shift,group_code)
   OR public.riwaq_can_action('announcements','hide',university_id,department_id,stage_id,shift,group_code)
   OR public.riwaq_can_action('announcements','publish',university_id,department_id,stage_id,shift,group_code));

drop policy if exists riwaq68_weekly_publish_insert on public.weekly_schedule_slots;
create policy riwaq68_weekly_publish_insert on public.weekly_schedule_slots as restrictive for insert
to authenticated with check (public.riwaq_can_action('timetable','publish',
  university_id,academic_department_id,academic_stage_id,study_shift,group_code));

drop policy if exists riwaq68_weekly_publish_update on public.weekly_schedule_slots;
create policy riwaq68_weekly_publish_update on public.weekly_schedule_slots as restrictive for update
to authenticated using (public.riwaq_can_action('timetable','publish',
  university_id,academic_department_id,academic_stage_id,study_shift,group_code))
with check (public.riwaq_can_action('timetable','publish',
  university_id,academic_department_id,academic_stage_id,study_shift,group_code));

drop policy if exists riwaq68_weekly_publish_delete on public.weekly_schedule_slots;
create policy riwaq68_weekly_publish_delete on public.weekly_schedule_slots as restrictive for delete
to authenticated using (public.riwaq_can_action('timetable','publish',
  university_id,academic_department_id,academic_stage_id,study_shift,group_code));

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
      when p_action in ('publish','hide') then
        public.riwaq_can_action('timetable',p_action,d.university_id,d.id,s.id,g.shift,g.code)
      else false end
    )
  );
$$;

-- Only this operation changes weekly visibility. It never edits the timetable fields.
create or replace function public.riwaq_set_weekly_visibility_v71(p_group uuid,p_visible boolean)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  changed integer;
  prior jsonb;
begin
  if p_visible is null or not public.riwaq_group_access_v68(p_group,case when p_visible then 'publish' else 'hide' end) then
    raise exception 'لا تملك صلاحية تغيير ظهور جدول هذه المجموعة.' using errcode='42501';
  end if;
  lock table public.weekly_schedule_slots in share row exclusive mode;
  select jsonb_agg(to_jsonb(w) order by w.day_of_week,w.slot_order) into prior
    from public.weekly_schedule_slots w where w.academic_group_id=p_group;
  update public.weekly_schedule_slots set is_visible=p_visible,updated_at=now()
    where academic_group_id=p_group and is_visible is distinct from p_visible;
  get diagnostics changed = row_count;
  if changed>0 then
    insert into public.riwaq_weekly_versions(group_id,slots) values(p_group,prior);
  end if;
  return changed;
end;
$$;
revoke all on function public.riwaq_set_weekly_visibility_v71(uuid,boolean) from public,anon;
grant execute on function public.riwaq_set_weekly_visibility_v71(uuid,boolean) to authenticated;

-- Prevent updates outside the scoped weekly RPC from changing visibility with edit permission.
create or replace function public.riwaq71_weekly_visibility_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated','anon')
     and new.is_visible is distinct from old.is_visible
     and not public.riwaq_can_action('timetable',case when new.is_visible then 'publish' else 'hide' end,
       old.university_id,old.academic_department_id,old.academic_stage_id,old.study_shift,old.group_code) then
    raise exception 'لا تملك صلاحية تغيير ظهور هذه الفترة.' using errcode='42501';
  end if;
  return new;
end;
$$;
drop trigger if exists riwaq71_weekly_visibility on public.weekly_schedule_slots;
create trigger riwaq71_weekly_visibility before update on public.weekly_schedule_slots
  for each row execute function public.riwaq71_weekly_visibility_guard();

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
     or (p_publish and not public.riwaq_can_action('notes','publish',s.university_id,s.academic_department_id,s.academic_stage_id,s.study_shift,s.group_code)) then
    raise exception 'لا تملك صلاحية إضافة الملازم أو نشرها لهذا النطاق.' using errcode='42501';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 12
    or p_root !~ '^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?$'
    or p_publish is null or p_offline is null then
    raise exception 'اختر من ملزمة واحدة إلى ١٢ ملزمة.';
  end if;
  if p_offline and (
    not public.riwaq_can_action('campus_file','create',s.university_id,s.academic_department_id,s.academic_stage_id,s.study_shift,s.group_code)
    or (p_publish and not public.riwaq_can_action('campus_file','publish',s.university_id,s.academic_department_id,s.academic_stage_id,s.study_shift,s.group_code))
  ) then raise exception 'تحتاج صلاحية إعداد حفظ الملفات دون إنترنت لهذا النطاق.' using errcode='42501';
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

notify pgrst, 'reload schema';
commit;
