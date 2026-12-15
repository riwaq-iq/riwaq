-- Riwaq v72. Apply after RIWAQ_UPGRADE_v71.sql.
begin;

-- A per-account, server-side marker. Only the authenticated account can claim its scene.
create table if not exists public.riwaq_welcome_seen (
  user_id uuid primary key references auth.users(id) on delete cascade,
  seen_at timestamptz not null default now()
);
alter table public.riwaq_welcome_seen enable row level security;
revoke all on table public.riwaq_welcome_seen from public, anon, authenticated;
do $$
begin
  if not exists (select 1 from public.riwaq_schema_migrations where migration_key='v72_first_welcome') then
    insert into public.riwaq_welcome_seen(user_id)
      select id from public.profiles on conflict do nothing;
    insert into public.riwaq_schema_migrations(migration_key) values ('v72_first_welcome');
  end if;
end;
$$;

create or replace function public.riwaq_first_welcome_v72(p_claim boolean default false)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null then
    raise exception 'يلزم تسجيل الدخول.' using errcode='42501';
  end if;
  if not exists (
    select 1 from public.profiles p where p.id = actor
      and p.academic_department_id is not null and p.academic_stage_id is not null
      and p.academic_group_id is not null and p.study_shift in ('morning','evening')
  ) then
    return false;
  end if;
  if not p_claim then
    return not exists (select 1 from public.riwaq_welcome_seen where user_id=actor);
  end if;
  insert into public.riwaq_welcome_seen(user_id) values (actor) on conflict do nothing;
  return found;
end;
$$;
revoke all on function public.riwaq_first_welcome_v72(boolean) from public, anon;
grant execute on function public.riwaq_first_welcome_v72(boolean) to authenticated;

alter table public.riwaq_delegations drop constraint if exists riwaq_delegations_permission_check;
alter table public.riwaq_delegations add constraint riwaq_delegations_permission_check check (
  permission in ('notices', 'past_papers', 'timetable', 'rooms', 'exams', 'assignments', 'materials', 'notes', 'resources', 'study_moderation', 'services', 'events', 'announcements', 'review', 'reports', 'campus_hours', 'campus_lecture', 'campus_makeup', 'campus_lab', 'campus_room', 'campus_exam', 'campus_assignment', 'campus_chapter', 'campus_file', 'campus_paper', 'campus_quiz', 'campus_term', 'campus_resource', 'campus_archive', 'campus_qa', 'campus_summary', 'campus_session', 'campus_service', 'campus_deadline', 'campus_quality', 'campus_missing', 'campus_term_request')
);

-- Previously combined grants keep their effective access on the first upgrade only.
with migration as (
  insert into public.riwaq_schema_migrations(migration_key)
    values ('v72_separate_publication_tools') on conflict do nothing returning migration_key
)
insert into public.riwaq_delegations(
  user_id,permission,university_id,department_id,stage_id,shift,group_code,enabled,
  can_view,can_create,can_update,can_hide,can_delete,can_publish,expires_at
)
select d.user_id,m.target,d.university_id,d.department_id,d.stage_id,d.shift,d.group_code,d.enabled,
  d.can_view,d.can_create,d.can_update,d.can_hide,d.can_delete,d.can_publish,d.expires_at
from public.riwaq_delegations d cross join migration
join (values ('announcements','notices'),('resources','past_papers')) as m(source,target)
  on d.permission=m.source;

create or replace function public.riwaq_notice_permission_v72(p_kind text)
returns text language sql immutable set search_path = '' as $$
  select case when p_kind='announcement' then 'announcements' else 'notices' end;
$$;
revoke all on function public.riwaq_notice_permission_v72(text) from public;
grant execute on function public.riwaq_notice_permission_v72(text) to anon,authenticated;

CREATE OR REPLACE FUNCTION public.riwaq_post_permission(p_kind text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
 SELECT CASE p_kind WHEN 'event' THEN 'events' WHEN 'resource' THEN 'resources' WHEN 'old_exam' THEN 'past_papers'
   WHEN 'exam_alert' THEN 'exams' ELSE 'announcements' END;
$$;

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
     ('materials','notes','timetable','exams','assignments','events','resources','announcements','notices','past_papers') THEN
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
 ELSIF TG_TABLE_NAME='riwaq_notifications' THEN perm=public.riwaq_notice_permission_v72(NEW.kind);vis='published';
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
   WHEN 'riwaq_notifications' THEN public.riwaq_notice_permission_v72(oldj->>'kind')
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

DROP POLICY IF EXISTS riwaq50_notifications_read ON public.riwaq_notifications;
CREATE POLICY riwaq50_notifications_read ON public.riwaq_notifications FOR SELECT TO anon,authenticated
USING ((published AND (publish_at IS NULL OR publish_at<=now()) AND (expires_at IS NULL OR expires_at>now()))
 OR (auth.uid() IS NOT NULL AND public.riwaq_can(public.riwaq_notice_permission_v72(kind),university_id,department_id,stage_id,shift,group_code)));

DROP POLICY IF EXISTS riwaq50_notifications_create ON public.riwaq_notifications;
CREATE POLICY riwaq50_notifications_create ON public.riwaq_notifications FOR INSERT TO authenticated
WITH CHECK (created_by=auth.uid() AND public.riwaq_can_action(public.riwaq_notice_permission_v72(kind),'create',university_id,department_id,stage_id,shift,group_code));

DROP POLICY IF EXISTS riwaq50_notifications_update ON public.riwaq_notifications;
CREATE POLICY riwaq50_notifications_update ON public.riwaq_notifications FOR UPDATE TO authenticated
 USING(public.riwaq_can_action(public.riwaq_notice_permission_v72(kind),'update',university_id,department_id,stage_id,shift,group_code)
   OR public.riwaq_can_action(public.riwaq_notice_permission_v72(kind),'hide',university_id,department_id,stage_id,shift,group_code)
   OR public.riwaq_can_action(public.riwaq_notice_permission_v72(kind),'publish',university_id,department_id,stage_id,shift,group_code))
 WITH CHECK(public.riwaq_can_action(public.riwaq_notice_permission_v72(kind),'update',university_id,department_id,stage_id,shift,group_code)
   OR public.riwaq_can_action(public.riwaq_notice_permission_v72(kind),'hide',university_id,department_id,stage_id,shift,group_code)
   OR public.riwaq_can_action(public.riwaq_notice_permission_v72(kind),'publish',university_id,department_id,stage_id,shift,group_code));

DROP POLICY IF EXISTS riwaq50_notifications_delete ON public.riwaq_notifications;
CREATE POLICY riwaq50_notifications_delete ON public.riwaq_notifications FOR DELETE TO authenticated
USING (public.riwaq_can_action(public.riwaq_notice_permission_v72(kind),'delete',university_id,department_id,stage_id,shift,group_code));

DROP POLICY IF EXISTS riwaq52_notifications_insert_guard ON public.riwaq_notifications;
CREATE POLICY riwaq52_notifications_insert_guard ON public.riwaq_notifications AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK(public.riwaq_can_action(public.riwaq_notice_permission_v72(kind),'create',university_id,department_id,stage_id,shift,group_code));

DROP POLICY IF EXISTS riwaq52_notifications_update_guard ON public.riwaq_notifications;
CREATE POLICY riwaq52_notifications_update_guard ON public.riwaq_notifications AS RESTRICTIVE FOR UPDATE TO authenticated
 USING(public.riwaq_can_action(public.riwaq_notice_permission_v72(kind),'update',university_id,department_id,stage_id,shift,group_code)
   OR public.riwaq_can_action(public.riwaq_notice_permission_v72(kind),'hide',university_id,department_id,stage_id,shift,group_code)
   OR public.riwaq_can_action(public.riwaq_notice_permission_v72(kind),'publish',university_id,department_id,stage_id,shift,group_code))
 WITH CHECK(public.riwaq_can_action(public.riwaq_notice_permission_v72(kind),'update',university_id,department_id,stage_id,shift,group_code)
   OR public.riwaq_can_action(public.riwaq_notice_permission_v72(kind),'hide',university_id,department_id,stage_id,shift,group_code)
   OR public.riwaq_can_action(public.riwaq_notice_permission_v72(kind),'publish',university_id,department_id,stage_id,shift,group_code));

DROP POLICY IF EXISTS riwaq52_notifications_delete_guard ON public.riwaq_notifications;
CREATE POLICY riwaq52_notifications_delete_guard ON public.riwaq_notifications AS RESTRICTIVE FOR DELETE TO authenticated
 USING(public.riwaq_can_action(public.riwaq_notice_permission_v72(kind),'delete',university_id,department_id,stage_id,shift,group_code));

DROP POLICY IF EXISTS riwaq56_notifications_read_guard ON public.riwaq_notifications;
CREATE POLICY riwaq56_notifications_read_guard ON public.riwaq_notifications AS RESTRICTIVE
FOR SELECT TO anon, authenticated USING (
    (published AND (publish_at IS NULL OR publish_at <= now())
        AND (expires_at IS NULL OR expires_at > now())
        AND public.riwaq_v56_can_read_notice(university_id, department_id, stage_id, shift, group_code))
    OR CASE WHEN (SELECT auth.uid()) IS NOT NULL
        THEN public.riwaq_can(public.riwaq_notice_permission_v72(kind), university_id, department_id, stage_id, shift, group_code)
        ELSE false END
);

DROP POLICY IF EXISTS riwaq57_notifications_room ON public.riwaq_notifications;
CREATE POLICY riwaq57_notifications_room ON public.riwaq_notifications AS RESTRICTIVE
FOR SELECT TO anon, authenticated USING (
 public.riwaq_can_read_room_v57(room_id)
 OR CASE WHEN (SELECT auth.uid()) IS NOT NULL
    THEN public.riwaq_can(public.riwaq_notice_permission_v72(kind),university_id,department_id,stage_id,shift,group_code)
    ELSE false END
);

CREATE OR REPLACE FUNCTION public.riwaq_poll_v60(p_source text, p_id uuid, p_choice integer DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    account uuid := auth.uid();
    item record;
    selected integer;
    counts bigint[];
    vote_count bigint;
    percentages jsonb;
    result jsonb;
    is_owner boolean;
    eligible boolean;
BEGIN
    IF account IS NULL THEN RAISE EXCEPTION 'سجّل الدخول للتصويت.' USING ERRCODE = '42501'; END IF;
    is_owner := public.riwaq_is_owner();
    IF p_source = 'notification' THEN
        SELECT * INTO item FROM public.riwaq_notifications WHERE id = p_id FOR SHARE;
    ELSIF p_source = 'event' THEN
        SELECT * INTO item FROM public.riwaq_posts WHERE id = p_id AND kind = 'event' FOR SHARE;
    ELSE RAISE EXCEPTION 'نوع الاستفتاء غير صالح.' USING ERRCODE = '22023'; END IF;
    IF NOT FOUND OR item.poll_question IS NULL THEN
        RAISE EXCEPTION 'الاستفتاء غير متاح.' USING ERRCODE = '42501';
    END IF;

    eligible := item.published AND (item.publish_at IS NULL OR item.publish_at <= now())
        AND (item.expires_at IS NULL OR item.expires_at > now())
        AND public.riwaq_v56_can_read_notice(item.university_id,item.department_id,item.stage_id,item.shift,item.group_code)
        AND public.riwaq_can_read_room_v57(item.room_id);
    IF NOT eligible AND (NOT is_owner OR p_choice IS NOT NULL) THEN
        RAISE EXCEPTION 'الاستفتاء مغلق أو خارج نطاق حسابك.' USING ERRCODE = '42501';
    END IF;

    IF p_choice IS NOT NULL THEN
        IF p_choice NOT BETWEEN 1 AND cardinality(item.poll_options) THEN
            RAISE EXCEPTION 'اختر إجابة من القائمة.' USING ERRCODE = '22023';
        END IF;
        IF p_source = 'notification' THEN
            INSERT INTO public.riwaq_poll_votes(notification_id,voter,choice) VALUES(p_id,account,p_choice)
            ON CONFLICT (notification_id,voter) WHERE notification_id IS NOT NULL DO NOTHING;
        ELSE
            INSERT INTO public.riwaq_poll_votes(event_id,voter,choice) VALUES(p_id,account,p_choice)
            ON CONFLICT (event_id,voter) WHERE event_id IS NOT NULL DO NOTHING;
        END IF;
    END IF;

    SELECT v.choice INTO selected FROM public.riwaq_poll_votes v WHERE v.voter = account
      AND ((p_source = 'notification' AND v.notification_id = p_id) OR (p_source = 'event' AND v.event_id = p_id));
    IF selected IS NULL AND NOT is_owner THEN
        RETURN jsonb_build_object('voted',false,'percentages',NULL);
    END IF;

    SELECT array_agg(coalesce(tally.total,0) ORDER BY opts.choice),
           coalesce(sum(tally.total),0)
      INTO counts,vote_count
      FROM generate_subscripts(item.poll_options,1) AS opts(choice)
      LEFT JOIN (
          SELECT v.choice,count(*) AS total FROM public.riwaq_poll_votes v
          WHERE (p_source = 'notification' AND v.notification_id = p_id)
             OR (p_source = 'event' AND v.event_id = p_id)
          GROUP BY v.choice
      ) AS tally USING (choice);
    SELECT jsonb_agg(
        coalesce(round(100.0 * count / nullif(vote_count,0),1),0)
        ORDER BY position
    ) INTO percentages FROM unnest(counts) WITH ORDINALITY AS options(count,position);

    result := jsonb_build_object('voted',selected IS NOT NULL,'percentages',percentages,'selected_choice',selected);
    IF is_owner THEN
        result := result || jsonb_build_object('totals',counts,'vote_count',vote_count);
    END IF;
    RETURN result;
END;
$$;

notify pgrst, 'reload schema';
commit;
