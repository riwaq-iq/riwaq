-- RIWAQ v52 PATCH. Run ONLY after full backup on a STAGING copy of v51.
-- Designed to be re-runnable; new objects/columns only. Existing live RLS policies are NOT silently dropped.
BEGIN;

-- Notification categories for in-site and mobile delivery.
ALTER TABLE public.riwaq_notifications ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'announcement';
-- User preferences are private to the account; public published notices remain independent of Push.
CREATE TABLE IF NOT EXISTS public.riwaq_notification_preferences (
 user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 kinds text[] NOT NULL DEFAULT ARRAY['announcement','exam_alert','assignment','event','old_exam','resource']::text[],
 updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT riwaq52_kinds_length CHECK (cardinality(kinds)<=10)
);
ALTER TABLE public.riwaq_notification_preferences ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS riwaq52_prefs_select ON public.riwaq_notification_preferences;
CREATE POLICY riwaq52_prefs_select ON public.riwaq_notification_preferences
 FOR SELECT TO authenticated USING(user_id=(SELECT auth.uid()));
DROP POLICY IF EXISTS riwaq52_prefs_insert ON public.riwaq_notification_preferences;
CREATE POLICY riwaq52_prefs_insert ON public.riwaq_notification_preferences
 FOR INSERT TO authenticated WITH CHECK(user_id=(SELECT auth.uid()));
DROP POLICY IF EXISTS riwaq52_prefs_update ON public.riwaq_notification_preferences;
CREATE POLICY riwaq52_prefs_update ON public.riwaq_notification_preferences
 FOR UPDATE TO authenticated USING(user_id=(SELECT auth.uid())) WITH CHECK(user_id=(SELECT auth.uid()));
GRANT SELECT,INSERT,UPDATE ON public.riwaq_notification_preferences TO authenticated;
REVOKE ALL ON public.riwaq_notification_preferences FROM anon;

-- Preserve an existing Web Push subscription when updating device kinds or academic scope.
ALTER TABLE public.riwaq_push_subscriptions ADD COLUMN IF NOT EXISTS notify_kinds text[]
 NOT NULL DEFAULT ARRAY['announcement','exam_alert','assignment','event','old_exam','resource']::text[];
DROP POLICY IF EXISTS riwaq52_push_self_update ON public.riwaq_push_subscriptions;
CREATE POLICY riwaq52_push_self_update ON public.riwaq_push_subscriptions
 FOR UPDATE TO authenticated USING(user_id=(SELECT auth.uid())) WITH CHECK(user_id=(SELECT auth.uid()));
GRANT UPDATE ON public.riwaq_push_subscriptions TO authenticated;

-- Atomic weekly timetable replacement: delete and insert occur in ONE transaction;
-- when an INSERT overlaps another group's room booking, the entire transaction rolls back.
CREATE OR REPLACE FUNCTION public.riwaq_replace_weekly_v52(p_group uuid,p_rows jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_department uuid; v_stage uuid; v_university uuid; v_shift text; v_code text;
  v_count integer; v_changed integer;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
  IF p_rows IS NULL OR jsonb_typeof(p_rows)<>'array' OR jsonb_array_length(p_rows)>120 THEN
    RAISE EXCEPTION 'Expected an array of 0 to 120 weekly slots';
  END IF;
  SELECT g.stage_id,g.shift,g.code,s.department_id,d.university_id
    INTO v_stage,v_shift,v_code,v_department,v_university
    FROM public.academic_groups g JOIN public.academic_stages s ON s.id=g.stage_id
    JOIN public.academic_departments d ON d.id=s.department_id
    WHERE g.id=p_group AND g.active=true;
  IF v_stage IS NULL THEN RAISE EXCEPTION 'Unknown or inactive academic group'; END IF;
  IF NOT public.riwaq_is_owner() AND NOT (
      public.riwaq_can_action('timetable','create',v_university,v_department,v_stage,v_shift,v_code)
      AND public.riwaq_can_action('timetable','delete',v_university,v_department,v_stage,v_shift,v_code)) THEN
    RAISE EXCEPTION 'Both create and delete timetable permissions are required for full replacement' USING ERRCODE='42501';
  END IF;
  -- lock group to serialize concurrent replacements
  PERFORM pg_advisory_xact_lock(hashtext('riwaq52weekly:'||p_group::text));
  IF EXISTS (
    SELECT 1 FROM jsonb_to_recordset(p_rows) AS r(
      academic_group_id uuid, group_code text, academic_department_id uuid,
      academic_stage_id uuid, university_id uuid, study_shift text,
      day_of_week integer, slot_type text, start_time time, end_time time)
    WHERE r.academic_group_id IS DISTINCT FROM p_group
       OR r.group_code IS DISTINCT FROM v_code
       OR r.academic_stage_id IS DISTINCT FROM v_stage
       OR r.academic_department_id IS DISTINCT FROM v_department
       OR r.study_shift IS DISTINCT FROM v_shift
       OR r.day_of_week NOT BETWEEN 0 AND 6
       OR r.slot_type NOT IN ('lecture','break','off')
  ) THEN RAISE EXCEPTION 'Weekly slots have a mismatched academic scope or invalid values'; END IF;
  -- Trigger riwaq_guard_weekly_slot still checks real overlaps in the replacement.
  DELETE FROM public.weekly_schedule_slots WHERE academic_group_id=p_group;
  INSERT INTO public.weekly_schedule_slots
   (academic_group_id, group_code, academic_department_id, academic_stage_id, university_id, study_shift,
    day_of_week,slot_order,slot_type,title,subject_id,doctor_name,start_time,end_time,room,location,card_color,is_visible)
  SELECT p_group,v_code,v_department,v_stage,v_university,v_shift,
    r.day_of_week,r.slot_order,r.slot_type,r.title,r.subject_id,r.doctor_name,
    r.start_time,r.end_time,r.room,r.location,r.card_color,COALESCE(r.is_visible,true)
  FROM jsonb_to_recordset(p_rows) AS r(
    day_of_week integer,slot_order integer,slot_type text,title text,subject_id uuid,
    doctor_name text,start_time time,end_time time,room text,location text,card_color text,is_visible boolean);
  GET DIAGNOSTICS v_changed = ROW_COUNT;
  RETURN v_changed;
END;
$function$;
REVOKE ALL ON FUNCTION public.riwaq_replace_weekly_v52(uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.riwaq_replace_weekly_v52(uuid,jsonb) TO authenticated;

-- The following is intentionally an audit view, NOT an auto-destructive policy rewrite.
-- Restrictive AND policies must be reviewed table by table: old permissive policies could otherwise broaden access.

-- Deny overbroad writes even if legacy PERMISSIVE policies would otherwise allow them.
-- PostgreSQL combines permissive policies using OR, restrictive policies using AND.
-- Restrictive write gates preserve current public SELECT behavior.
DROP POLICY IF EXISTS riwaq52_subjects_insert_guard ON public.subjects;
CREATE POLICY riwaq52_subjects_insert_guard ON public.subjects AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK(public.riwaq_can_action('materials','create',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq52_subjects_update_guard ON public.subjects;
CREATE POLICY riwaq52_subjects_update_guard ON public.subjects AS RESTRICTIVE FOR UPDATE TO authenticated
 USING(public.riwaq_can_action('materials','update',university_id,academic_department_id,academic_stage_id,study_shift,group_code) OR public.riwaq_can_action('materials','hide',university_id,academic_department_id,academic_stage_id,study_shift,group_code))
 WITH CHECK(public.riwaq_can_action('materials','update',university_id,academic_department_id,academic_stage_id,study_shift,group_code) OR public.riwaq_can_action('materials','hide',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq52_subjects_delete_guard ON public.subjects;
CREATE POLICY riwaq52_subjects_delete_guard ON public.subjects AS RESTRICTIVE FOR DELETE TO authenticated
 USING(public.riwaq_can_action('materials','delete',university_id,academic_department_id,academic_stage_id,study_shift,group_code));

DROP POLICY IF EXISTS riwaq52_notes_insert_guard ON public.notes;
CREATE POLICY riwaq52_notes_insert_guard ON public.notes AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK(public.riwaq_can_action('notes','create',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq52_notes_update_guard ON public.notes;
CREATE POLICY riwaq52_notes_update_guard ON public.notes AS RESTRICTIVE FOR UPDATE TO authenticated
 USING(public.riwaq_can_action('notes','update',university_id,academic_department_id,academic_stage_id,study_shift,group_code) OR public.riwaq_can_action('notes','hide',university_id,academic_department_id,academic_stage_id,study_shift,group_code))
 WITH CHECK(public.riwaq_can_action('notes','update',university_id,academic_department_id,academic_stage_id,study_shift,group_code) OR public.riwaq_can_action('notes','hide',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq52_notes_delete_guard ON public.notes;
CREATE POLICY riwaq52_notes_delete_guard ON public.notes AS RESTRICTIVE FOR DELETE TO authenticated
 USING(public.riwaq_can_action('notes','delete',university_id,academic_department_id,academic_stage_id,study_shift,group_code));

DROP POLICY IF EXISTS riwaq52_weekly_insert_guard ON public.weekly_schedule_slots;
CREATE POLICY riwaq52_weekly_insert_guard ON public.weekly_schedule_slots AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK(public.riwaq_can_action('timetable','create',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq52_weekly_update_guard ON public.weekly_schedule_slots;
CREATE POLICY riwaq52_weekly_update_guard ON public.weekly_schedule_slots AS RESTRICTIVE FOR UPDATE TO authenticated
 USING(public.riwaq_can_action('timetable','update',university_id,academic_department_id,academic_stage_id,study_shift,group_code))
 WITH CHECK(public.riwaq_can_action('timetable','update',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq52_weekly_delete_guard ON public.weekly_schedule_slots;
CREATE POLICY riwaq52_weekly_delete_guard ON public.weekly_schedule_slots AS RESTRICTIVE FOR DELETE TO authenticated
 USING(public.riwaq_can_action('timetable','delete',university_id,academic_department_id,academic_stage_id,study_shift,group_code));

DROP POLICY IF EXISTS riwaq52_events_insert_guard ON public.schedule_events;
CREATE POLICY riwaq52_events_insert_guard ON public.schedule_events AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK(public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'create',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq52_events_update_guard ON public.schedule_events;
CREATE POLICY riwaq52_events_update_guard ON public.schedule_events AS RESTRICTIVE FOR UPDATE TO authenticated
 USING(public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'update',university_id,academic_department_id,academic_stage_id,study_shift,group_code) OR public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'hide',university_id,academic_department_id,academic_stage_id,study_shift,group_code))
 WITH CHECK(public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'update',university_id,academic_department_id,academic_stage_id,study_shift,group_code) OR public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'hide',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq52_events_delete_guard ON public.schedule_events;
CREATE POLICY riwaq52_events_delete_guard ON public.schedule_events AS RESTRICTIVE FOR DELETE TO authenticated
 USING(public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'delete',university_id,academic_department_id,academic_stage_id,study_shift,group_code));

DROP POLICY IF EXISTS riwaq52_notifications_insert_guard ON public.riwaq_notifications;
CREATE POLICY riwaq52_notifications_insert_guard ON public.riwaq_notifications AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK(public.riwaq_can_action('announcements','create',university_id,department_id,stage_id,shift,group_code));
DROP POLICY IF EXISTS riwaq52_notifications_update_guard ON public.riwaq_notifications;
CREATE POLICY riwaq52_notifications_update_guard ON public.riwaq_notifications AS RESTRICTIVE FOR UPDATE TO authenticated
 USING(public.riwaq_can_action('announcements','update',university_id,department_id,stage_id,shift,group_code) OR public.riwaq_can_action('announcements','hide',university_id,department_id,stage_id,shift,group_code))
 WITH CHECK(public.riwaq_can_action('announcements','update',university_id,department_id,stage_id,shift,group_code) OR public.riwaq_can_action('announcements','hide',university_id,department_id,stage_id,shift,group_code));
DROP POLICY IF EXISTS riwaq52_notifications_delete_guard ON public.riwaq_notifications;
CREATE POLICY riwaq52_notifications_delete_guard ON public.riwaq_notifications AS RESTRICTIVE FOR DELETE TO authenticated
 USING(public.riwaq_can_action('announcements','delete',university_id,department_id,stage_id,shift,group_code));

COMMIT;
