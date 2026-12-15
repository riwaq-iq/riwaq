-- Riwaq v51 hardening (requires existing v50 schema).
-- NON-DESTRUCTIVE: does not delete users, notes, materials, or delegations.
-- Test on a restored staging database before running in production.
BEGIN;
DO $$ BEGIN
  IF to_regclass('public.riwaq_delegations') IS NULL THEN
    RAISE EXCEPTION 'Please install the v50 schema first. Missing riwaq_delegations.';
  END IF;
END $$;

-- There must be exactly one site owner. If the old database has two,
-- STOP instead of silently removing either account. The admin must resolve it.
CREATE UNIQUE INDEX IF NOT EXISTS riwaq51_single_owner
 ON public.riwaq_site_owner ((true));

-- Legacy is_admin() used profiles.role='admin' and could grant legacy
-- RLS privileges beyond the single registered owner. Restrict it to owner.
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT public.riwaq_is_owner(); $$;
REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;

-- PostgreSQL 15+: previous UNIQUE(column, nullable_scope...) did NOT catch
-- duplicates when one or more scope fields were NULL.
-- If duplicates already exist, this index will intentionally FAIL and rollback
-- rather than silently deleting or merging existing permissions.
CREATE UNIQUE INDEX IF NOT EXISTS riwaq51_delegation_unique_scope
 ON public.riwaq_delegations
 (user_id, permission, university_id, department_id, stage_id, shift, group_code)
 NULLS NOT DISTINCT;

-- Prevent accidentally creating a group-wide delegation on every university
-- simply because the owner omitted a department/shift while selecting Group A.
-- All broad (unrestricted) delegations are still possible if the group is NULL,
-- but the owner must explicitly choose that.
CREATE OR REPLACE FUNCTION public.riwaq51_validate_delegation_scope()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.group_code IS NOT NULL AND
     (NEW.university_id IS NULL OR NEW.department_id IS NULL OR
      NEW.stage_id IS NULL OR NEW.shift IS NULL) THEN
    RAISE EXCEPTION 'Group grants need university, department, stage and shift.';
  END IF;
  IF NEW.stage_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.academic_stages s
      WHERE s.id = NEW.stage_id AND
      (NEW.department_id IS NULL OR s.department_id = NEW.department_id)
    ) THEN
      RAISE EXCEPTION 'Selected stage does not belong to selected department.';
    END IF;
  END IF;
  IF NEW.department_id IS NOT NULL AND NEW.university_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.academic_departments d
      WHERE d.id = NEW.department_id AND d.university_id = NEW.university_id
    ) THEN
      RAISE EXCEPTION 'Selected department does not belong to selected university.';
    END IF;
  END IF;
  IF NEW.group_code IS NOT NULL AND NEW.stage_id IS NOT NULL AND NEW.shift IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.academic_groups g
      WHERE g.stage_id = NEW.stage_id AND g.shift = NEW.shift
        AND g.code = NEW.group_code
    ) THEN
      RAISE EXCEPTION 'Selected academic group does not exist for stage and shift.';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS riwaq51_delegation_scope ON public.riwaq_delegations;
CREATE TRIGGER riwaq51_delegation_scope BEFORE INSERT OR UPDATE
 ON public.riwaq_delegations FOR EACH ROW
 EXECUTE FUNCTION public.riwaq51_validate_delegation_scope();

-- Fine-grained view/hide grants, independent from edit/delete.
ALTER TABLE public.riwaq_delegations ADD COLUMN IF NOT EXISTS can_view boolean NOT NULL DEFAULT true;
ALTER TABLE public.riwaq_delegations ADD COLUMN IF NOT EXISTS can_hide boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.riwaq_can_action(
 p_permission text, p_action text, p_university uuid DEFAULT NULL,
 p_department uuid DEFAULT NULL, p_stage uuid DEFAULT NULL,
 p_shift text DEFAULT NULL, p_group text DEFAULT NULL
) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT public.riwaq_is_owner() OR EXISTS(
 SELECT 1 FROM public.riwaq_delegations d
 WHERE d.user_id=(SELECT auth.uid()) AND d.enabled AND d.permission=p_permission
 AND (CASE p_action WHEN 'view' THEN d.can_view WHEN 'create' THEN d.can_create
  WHEN 'update' THEN d.can_update WHEN 'hide' THEN d.can_hide
  WHEN 'delete' THEN d.can_delete ELSE false END)
 AND (d.university_id IS NULL OR d.university_id=p_university)
 AND (d.department_id IS NULL OR d.department_id=p_department)
 AND (d.stage_id IS NULL OR d.stage_id=p_stage)
 AND (d.shift IS NULL OR d.shift=p_shift)
 AND (d.group_code IS NULL OR d.group_code=p_group));
$$;
REVOKE ALL ON FUNCTION public.riwaq_can_action(text,text,uuid,uuid,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.riwaq_can_action(text,text,uuid,uuid,uuid,text,text) TO authenticated;

-- Viewing does not require editing. A delegated user may view, add or delete
-- without receiving the other operations. Existing permissions still work.
CREATE OR REPLACE FUNCTION public.riwaq_can(
 p_permission text, p_university uuid DEFAULT NULL,
 p_department uuid DEFAULT NULL, p_stage uuid DEFAULT NULL,
 p_shift text DEFAULT NULL, p_group text DEFAULT NULL
) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT public.riwaq_is_owner() OR EXISTS(
 SELECT 1 FROM public.riwaq_delegations d
 WHERE d.user_id=(SELECT auth.uid()) AND d.enabled AND d.permission=p_permission
 AND (d.can_view OR d.can_create OR d.can_update OR d.can_hide OR d.can_delete)
 AND (d.university_id IS NULL OR d.university_id=p_university)
 AND (d.department_id IS NULL OR d.department_id=p_department)
 AND (d.stage_id IS NULL OR d.stage_id=p_stage)
 AND (d.shift IS NULL OR d.shift=p_shift)
 AND (d.group_code IS NULL OR d.group_code=p_group));
$$;
REVOKE ALL ON FUNCTION public.riwaq_can(text,uuid,uuid,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.riwaq_can(text,uuid,uuid,uuid,text,text) TO authenticated;

-- When the account has only 'hide' but not 'update', PostgreSQL must
-- never allow altering title, file URL, text or scope via the same UPDATE.
-- Even a user with update rights must have the separate hide right to
-- change published / is_visible flags. This guard runs server-side.
CREATE OR REPLACE FUNCTION public.riwaq51_visibility_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
 oldj jsonb := to_jsonb(OLD); newj jsonb := to_jsonb(NEW);
 perm text; vis text; univ uuid; dept uuid; stage uuid; shift_val text; group_val text;
BEGIN
 -- Supabase SQL Editor / server admin migration has no end-user JWT. A normal
 -- anonymous request has the anon JWT role, so it does NOT bypass checks.
 IF auth.uid() IS NULL AND NULLIF(current_setting('request.jwt.claim.role',true),'') IS NULL THEN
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
 IF (newj->vis) IS DISTINCT FROM (oldj->vis) THEN
   IF NOT public.riwaq_can_action(perm,'hide',univ,dept,stage,shift_val,group_val) THEN
     RAISE EXCEPTION 'Visibility permission is not granted.' USING ERRCODE='42501';
   END IF;
 END IF;
 IF (newj-vis-'updated_at') IS DISTINCT FROM (oldj-vis-'updated_at') THEN
   IF NOT public.riwaq_can_action(perm,'update',univ,dept,stage,shift_val,group_val) THEN
     RAISE EXCEPTION 'Editing content is not granted.' USING ERRCODE='42501';
   END IF;
 END IF;
 RETURN NEW;
END $$;

-- Remove/add only our named triggers; preserve all existing content.
DROP TRIGGER IF EXISTS riwaq51_guard_subject_visibility ON public.subjects;
CREATE TRIGGER riwaq51_guard_subject_visibility BEFORE UPDATE ON public.subjects
 FOR EACH ROW EXECUTE FUNCTION public.riwaq51_visibility_guard();
DROP TRIGGER IF EXISTS riwaq51_guard_note_visibility ON public.notes;
CREATE TRIGGER riwaq51_guard_note_visibility BEFORE UPDATE ON public.notes
 FOR EACH ROW EXECUTE FUNCTION public.riwaq51_visibility_guard();
DROP TRIGGER IF EXISTS riwaq51_guard_event_visibility ON public.schedule_events;
CREATE TRIGGER riwaq51_guard_event_visibility BEFORE UPDATE ON public.schedule_events
 FOR EACH ROW EXECUTE FUNCTION public.riwaq51_visibility_guard();
DROP TRIGGER IF EXISTS riwaq51_guard_post_visibility ON public.riwaq_posts;
CREATE TRIGGER riwaq51_guard_post_visibility BEFORE UPDATE ON public.riwaq_posts
 FOR EACH ROW EXECUTE FUNCTION public.riwaq51_visibility_guard();
DROP TRIGGER IF EXISTS riwaq51_guard_notification_visibility ON public.riwaq_notifications;
CREATE TRIGGER riwaq51_guard_notification_visibility BEFORE UPDATE ON public.riwaq_notifications
 FOR EACH ROW EXECUTE FUNCTION public.riwaq51_visibility_guard();

-- RLS: a visibility-only grant may UPDATE, but the trigger above permits ONLY
-- the visibility field. SQL UPDATE may also require an applicable SELECT policy.
DROP POLICY IF EXISTS riwaq46_delegate_subject_update ON public.subjects;
CREATE POLICY riwaq46_delegate_subject_update ON public.subjects FOR UPDATE TO authenticated
 USING(public.riwaq_can_action('materials','update',university_id,academic_department_id,academic_stage_id,study_shift,NULL)
   OR public.riwaq_can_action('materials','hide',university_id,academic_department_id,academic_stage_id,study_shift,NULL))
 WITH CHECK(public.riwaq_can_action('materials','update',university_id,academic_department_id,academic_stage_id,study_shift,NULL)
   OR public.riwaq_can_action('materials','hide',university_id,academic_department_id,academic_stage_id,study_shift,NULL));
DROP POLICY IF EXISTS riwaq46_delegate_notes_update ON public.notes;
CREATE POLICY riwaq46_delegate_notes_update ON public.notes FOR UPDATE TO authenticated
 USING(public.riwaq_can_action('notes','update',university_id,academic_department_id,academic_stage_id,study_shift,NULL)
   OR public.riwaq_can_action('notes','hide',university_id,academic_department_id,academic_stage_id,study_shift,NULL))
 WITH CHECK(public.riwaq_can_action('notes','update',university_id,academic_department_id,academic_stage_id,study_shift,NULL)
   OR public.riwaq_can_action('notes','hide',university_id,academic_department_id,academic_stage_id,study_shift,NULL));
DROP POLICY IF EXISTS riwaq46_delegate_event_update ON public.schedule_events;
CREATE POLICY riwaq46_delegate_event_update ON public.schedule_events FOR UPDATE TO authenticated
 USING(public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'update',university_id,academic_department_id,academic_stage_id,study_shift,group_code)
 OR public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'hide',university_id,academic_department_id,academic_stage_id,study_shift,group_code))
 WITH CHECK(public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'update',university_id,academic_department_id,academic_stage_id,study_shift,group_code)
 OR public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'hide',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq46_posts_modify ON public.riwaq_posts;
CREATE POLICY riwaq46_posts_modify ON public.riwaq_posts FOR UPDATE TO authenticated
 USING(public.riwaq_can_action(public.riwaq_post_permission(kind),'update',university_id,department_id,stage_id,shift,group_code)
 OR public.riwaq_can_action(public.riwaq_post_permission(kind),'hide',university_id,department_id,stage_id,shift,group_code))
 WITH CHECK(public.riwaq_can_action(public.riwaq_post_permission(kind),'update',university_id,department_id,stage_id,shift,group_code)
 OR public.riwaq_can_action(public.riwaq_post_permission(kind),'hide',university_id,department_id,stage_id,shift,group_code));
DROP POLICY IF EXISTS riwaq50_notifications_update ON public.riwaq_notifications;
CREATE POLICY riwaq50_notifications_update ON public.riwaq_notifications FOR UPDATE TO authenticated
 USING(public.riwaq_can_action('announcements','update',university_id,department_id,stage_id,shift,group_code)
 OR public.riwaq_can_action('announcements','hide',university_id,department_id,stage_id,shift,group_code))
 WITH CHECK(public.riwaq_can_action('announcements','update',university_id,department_id,stage_id,shift,group_code)
 OR public.riwaq_can_action('announcements','hide',university_id,department_id,stage_id,shift,group_code));


-- Optional group scoping for academic content; existing NULL group stays public
-- to all groups in the selected department/stage/shift.
ALTER TABLE public.subjects ADD COLUMN IF NOT EXISTS group_code text
 CHECK(group_code IS NULL OR group_code ~ '^[A-Z0-9_-]{1,15}$');
ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS group_code text
 CHECK(group_code IS NULL OR group_code ~ '^[A-Z0-9_-]{1,15}$');

-- Reapply delegated rules with group_code in their scope. Existing owner rules
-- are not removed. Only these named policies are refreshed.
DROP POLICY IF EXISTS riwaq46_delegate_subject_insert ON public.subjects;
CREATE POLICY riwaq46_delegate_subject_insert ON public.subjects FOR INSERT TO authenticated
 WITH CHECK(public.riwaq_can_action('materials','create',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq46_delegate_subject_update ON public.subjects;
CREATE POLICY riwaq46_delegate_subject_update ON public.subjects FOR UPDATE TO authenticated
 USING(public.riwaq_can_action('materials','update',university_id,academic_department_id,academic_stage_id,study_shift,group_code)
 OR public.riwaq_can_action('materials','hide',university_id,academic_department_id,academic_stage_id,study_shift,group_code))
 WITH CHECK(public.riwaq_can_action('materials','update',university_id,academic_department_id,academic_stage_id,study_shift,group_code)
 OR public.riwaq_can_action('materials','hide',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq46_delegate_subject_delete ON public.subjects;
CREATE POLICY riwaq46_delegate_subject_delete ON public.subjects FOR DELETE TO authenticated
 USING(public.riwaq_can_action('materials','delete',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq46_delegate_subject_read ON public.subjects;
CREATE POLICY riwaq46_delegate_subject_read ON public.subjects FOR SELECT TO authenticated
 USING(public.riwaq_can('materials',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq46_delegate_notes_insert ON public.notes;
CREATE POLICY riwaq46_delegate_notes_insert ON public.notes FOR INSERT TO authenticated
 WITH CHECK(public.riwaq_can_action('notes','create',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq46_delegate_notes_update ON public.notes;
CREATE POLICY riwaq46_delegate_notes_update ON public.notes FOR UPDATE TO authenticated
 USING(public.riwaq_can_action('notes','update',university_id,academic_department_id,academic_stage_id,study_shift,group_code)
 OR public.riwaq_can_action('notes','hide',university_id,academic_department_id,academic_stage_id,study_shift,group_code))
 WITH CHECK(public.riwaq_can_action('notes','update',university_id,academic_department_id,academic_stage_id,study_shift,group_code)
 OR public.riwaq_can_action('notes','hide',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq46_delegate_notes_delete ON public.notes;
CREATE POLICY riwaq46_delegate_notes_delete ON public.notes FOR DELETE TO authenticated
 USING(public.riwaq_can_action('notes','delete',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq46_delegate_notes_read ON public.notes;
CREATE POLICY riwaq46_delegate_notes_read ON public.notes FOR SELECT TO authenticated
 USING(public.riwaq_can('notes',university_id,academic_department_id,academic_stage_id,study_shift,group_code));

COMMIT;
