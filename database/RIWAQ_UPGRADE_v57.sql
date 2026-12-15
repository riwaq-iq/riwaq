-- Riwaq v57. Apply over the v56 schema.
BEGIN;
SET LOCAL lock_timeout = '15s';

ALTER TABLE public.riwaq_overlays ADD COLUMN IF NOT EXISTS university_id uuid REFERENCES public.riwaq_universities(id);
ALTER TABLE public.riwaq_overlays ADD COLUMN IF NOT EXISTS department_id uuid REFERENCES public.academic_departments(id);
ALTER TABLE public.riwaq_overlays ADD COLUMN IF NOT EXISTS stage_id uuid REFERENCES public.academic_stages(id);
ALTER TABLE public.riwaq_overlays ADD COLUMN IF NOT EXISTS shift text CHECK (shift IN ('morning','evening'));
ALTER TABLE public.riwaq_overlays ADD COLUMN IF NOT EXISTS group_code text;
ALTER TABLE public.riwaq_overlays ADD COLUMN IF NOT EXISTS room_id uuid REFERENCES public.riwaq_rooms(id) ON DELETE RESTRICT;
ALTER TABLE public.riwaq_posts ADD COLUMN IF NOT EXISTS room_id uuid REFERENCES public.riwaq_rooms(id) ON DELETE RESTRICT;
ALTER TABLE public.riwaq_notifications ADD COLUMN IF NOT EXISTS room_id uuid REFERENCES public.riwaq_rooms(id) ON DELETE RESTRICT;
ALTER TABLE public.riwaq_posts ADD COLUMN IF NOT EXISTS subject_id uuid REFERENCES public.subjects(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS riwaq57_posts_subject ON public.riwaq_posts(subject_id) WHERE subject_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS riwaq57_visible_room_groups ON public.weekly_schedule_slots(room_id,academic_group_id)
WHERE room_id IS NOT NULL AND is_visible AND slot_type = 'lecture';

ALTER TABLE public.riwaq_delegations DROP CONSTRAINT IF EXISTS riwaq_delegations_permission_check;
ALTER TABLE public.riwaq_delegations ADD CONSTRAINT riwaq_delegations_permission_check CHECK (
 permission IN ('events','resources','announcements','assignments','exams','timetable','rooms','materials','notes','review','reports')
);
-- Preserve access from the old combined permission once. Subsequent edits are independent.
WITH migration AS (
 INSERT INTO public.riwaq_schema_migrations(migration_key) VALUES ('v57_resources_grants')
 ON CONFLICT DO NOTHING RETURNING migration_key
)
INSERT INTO public.riwaq_delegations(user_id,permission,university_id,department_id,stage_id,shift,group_code,
 enabled,can_view,can_create,can_update,can_hide,can_delete)
SELECT d.user_id,'resources',d.university_id,d.department_id,d.stage_id,d.shift,d.group_code,
 d.enabled,d.can_view,d.can_create,d.can_update,d.can_hide,d.can_delete
FROM public.riwaq_delegations d CROSS JOIN migration WHERE d.permission = 'events';

CREATE OR REPLACE FUNCTION public.riwaq_post_permission(p_kind text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
 SELECT CASE p_kind WHEN 'event' THEN 'events' WHEN 'resource' THEN 'resources' WHEN 'old_exam' THEN 'resources'
   WHEN 'exam_alert' THEN 'exams' ELSE 'announcements' END;
$$;

CREATE OR REPLACE FUNCTION public.riwaq_can_read_room_v57(p_room uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
 SELECT p_room IS NULL OR EXISTS (
   SELECT 1 FROM public.profiles p
   JOIN public.weekly_schedule_slots w ON w.academic_group_id = p.academic_group_id
   JOIN public.riwaq_rooms r ON r.id = p_room AND r.active
   WHERE p.id = (SELECT auth.uid()) AND w.room_id = p_room AND w.is_visible AND w.slot_type = 'lecture'
 );
$$;
REVOKE ALL ON FUNCTION public.riwaq_can_read_room_v57(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.riwaq_can_read_room_v57(uuid) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.riwaq_validate_publication_v57()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
 target_room record;
 target_subject record;
BEGIN
 IF TG_TABLE_NAME = 'riwaq_posts' THEN
   IF NEW.subject_id IS NOT NULL THEN
     IF NEW.kind NOT IN ('resource','old_exam') OR NEW.room_id IS NOT NULL THEN
       RAISE EXCEPTION 'Only subject resources or past papers can be linked to a subject.';
     END IF;
     SELECT university_id, academic_department_id, academic_stage_id, study_shift, group_code
     INTO STRICT target_subject FROM public.subjects WHERE id = NEW.subject_id;
     NEW.university_id := target_subject.university_id;
     NEW.department_id := target_subject.academic_department_id;
     NEW.stage_id := target_subject.academic_stage_id;
     NEW.shift := target_subject.study_shift;
     NEW.group_code := target_subject.group_code;
   ELSIF NEW.kind IN ('resource','old_exam') THEN
     IF TG_OP = 'INSERT' THEN RAISE EXCEPTION 'Choose a subject before adding resources or past papers.'; END IF;
     IF OLD.subject_id IS NOT NULL OR OLD.kind NOT IN ('resource','old_exam') THEN
       RAISE EXCEPTION 'Keep the resource linked to a subject.';
     END IF;
   END IF;
 END IF;
 IF NEW.room_id IS NOT NULL THEN
   SELECT university_id, department_id, active INTO STRICT target_room
   FROM public.riwaq_rooms WHERE id = NEW.room_id;
   IF NOT target_room.active THEN
     IF TG_OP = 'INSERT' THEN RAISE EXCEPTION 'Choose an active room.'; END IF;
     IF OLD.room_id IS DISTINCT FROM NEW.room_id THEN RAISE EXCEPTION 'Choose an active room.'; END IF;
   END IF;
   IF target_room.department_id IS NOT NULL AND NEW.department_id IS NOT NULL
      AND target_room.department_id <> NEW.department_id THEN
     RAISE EXCEPTION 'The selected room is in a different department.';
   END IF;
   IF target_room.university_id IS NOT NULL AND NEW.university_id IS NOT NULL
      AND target_room.university_id <> NEW.university_id THEN
     RAISE EXCEPTION 'The selected room is in a different university.';
   END IF;
   NEW.university_id := coalesce(target_room.university_id, NEW.university_id);
   NEW.department_id := coalesce(target_room.department_id, NEW.department_id);
 END IF;
 RETURN NEW;
END;
$$;

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['riwaq_overlays','riwaq_posts','riwaq_notifications'] LOOP
   EXECUTE format('DROP TRIGGER IF EXISTS riwaq00_publication_scope_v57 ON public.%I', t);
   EXECUTE format('CREATE TRIGGER riwaq00_publication_scope_v57 BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.riwaq_validate_publication_v57()', t);
 END LOOP;
END;
$$;

DROP POLICY IF EXISTS riwaq57_overlays_scope ON public.riwaq_overlays;
CREATE POLICY riwaq57_overlays_scope ON public.riwaq_overlays AS RESTRICTIVE
FOR SELECT TO authenticated USING (
 (public.riwaq_v56_can_read_notice(university_id,department_id,stage_id,shift,group_code)
    AND public.riwaq_can_read_room_v57(room_id))
 OR public.riwaq_is_owner()
);
DROP POLICY IF EXISTS riwaq57_overlays_guest ON public.riwaq_overlays;
CREATE POLICY riwaq57_overlays_guest ON public.riwaq_overlays AS RESTRICTIVE
FOR SELECT TO anon USING (
 university_id IS NULL AND department_id IS NULL AND stage_id IS NULL
 AND shift IS NULL AND group_code IS NULL AND room_id IS NULL
);

DROP POLICY IF EXISTS riwaq57_posts_scope ON public.riwaq_posts;
CREATE POLICY riwaq57_posts_scope ON public.riwaq_posts AS RESTRICTIVE
FOR SELECT TO anon, authenticated USING (
 (subject_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.subjects s WHERE s.id = riwaq_posts.subject_id AND s.is_visible))
 OR (subject_id IS NULL AND public.riwaq_v56_can_read_notice(university_id,department_id,stage_id,shift,group_code)
    AND public.riwaq_can_read_room_v57(room_id))
 OR CASE WHEN (SELECT auth.uid()) IS NOT NULL
    THEN public.riwaq_can(public.riwaq_post_permission(kind),university_id,department_id,stage_id,shift,group_code)
    ELSE false END
);

DROP POLICY IF EXISTS riwaq57_notifications_room ON public.riwaq_notifications;
CREATE POLICY riwaq57_notifications_room ON public.riwaq_notifications AS RESTRICTIVE
FOR SELECT TO anon, authenticated USING (
 public.riwaq_can_read_room_v57(room_id)
 OR CASE WHEN (SELECT auth.uid()) IS NOT NULL
    THEN public.riwaq_can('announcements',university_id,department_id,stage_id,shift,group_code)
    ELSE false END
);

CREATE OR REPLACE FUNCTION public.riwaq_guard_job_title_v57()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
 IF (SELECT auth.uid()) IS NOT NULL AND NOT public.riwaq_is_owner() THEN
   IF TG_OP = 'INSERT' THEN
     IF coalesce(NEW.job_title, '') <> '' THEN RAISE EXCEPTION 'Only the owner can assign a title.' USING ERRCODE = '42501'; END IF;
   ELSIF NEW.job_title IS DISTINCT FROM OLD.job_title THEN
     RAISE EXCEPTION 'Only the owner can assign a title.' USING ERRCODE = '42501';
   END IF;
 END IF;
 RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS riwaq57_guard_job_title ON public.profiles;
CREATE TRIGGER riwaq57_guard_job_title BEFORE INSERT OR UPDATE OF job_title ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.riwaq_guard_job_title_v57();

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
 r.can_delete := coalesce(r.can_delete, false);
 IF r.user_id IS NULL OR r.user_id = auth.uid() THEN RAISE EXCEPTION 'Choose a different account.'; END IF;
 IF NOT (coalesce(r.can_view,false) OR coalesce(r.can_create,false) OR coalesce(r.can_update,false)
     OR coalesce(r.can_hide,false) OR coalesce(r.can_delete,false)) THEN RAISE EXCEPTION 'Choose at least one permission.'; END IF;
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
     enabled,can_view,can_create,can_update,can_hide,can_delete)
   VALUES(r.user_id,r.permission,r.university_id,r.department_id,r.stage_id,r.shift,r.group_code,
     r.enabled,r.can_view,r.can_create,r.can_update,r.can_hide,r.can_delete) RETURNING id INTO saved;
 ELSE
   UPDATE public.riwaq_delegations SET permission=r.permission, university_id=r.university_id,
     department_id=r.department_id, stage_id=r.stage_id, shift=r.shift, group_code=r.group_code,
     enabled=r.enabled, can_view=r.can_view, can_create=r.can_create, can_update=r.can_update,
     can_hide=r.can_hide, can_delete=r.can_delete WHERE id=p_id AND user_id=r.user_id RETURNING id INTO saved;
 END IF;
 IF saved IS NULL THEN RAISE EXCEPTION 'This delegation no longer belongs to the selected account.'; END IF;
 UPDATE public.profiles SET job_title = btrim(coalesce(p_title,'')) WHERE id = r.user_id;
 RETURN saved;
END;
$$;
REVOKE ALL ON FUNCTION public.riwaq_save_delegation_v57(uuid,jsonb,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.riwaq_save_delegation_v57(uuid,jsonb,text) TO authenticated;

-- Existing stored public URLs are decoded to paths by the client before requesting a signed URL.
UPDATE storage.buckets SET public = false WHERE id = 'riwaq-avatars';
DROP POLICY IF EXISTS "Riwaq avatar public read" ON storage.objects;
DROP POLICY IF EXISTS riwaq57_avatar_private_read ON storage.objects;
CREATE POLICY riwaq57_avatar_private_read ON storage.objects FOR SELECT TO authenticated USING (
 bucket_id = 'riwaq-avatars' AND ((storage.foldername(name))[1] = (SELECT auth.uid())::text OR public.riwaq_is_owner())
);
DROP POLICY IF EXISTS riwaq57_avatar_read_guard ON storage.objects;
CREATE POLICY riwaq57_avatar_read_guard ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated USING (
 bucket_id <> 'riwaq-avatars' OR (storage.foldername(name))[1] = (SELECT auth.uid())::text OR public.riwaq_is_owner()
);
DROP POLICY IF EXISTS riwaq57_avatar_guest_guard ON storage.objects;
CREATE POLICY riwaq57_avatar_guest_guard ON storage.objects AS RESTRICTIVE FOR SELECT TO anon USING (
 bucket_id <> 'riwaq-avatars'
);

CREATE OR REPLACE FUNCTION public.riwaq_push_recipients_v57(
 p_kind text, p_university uuid, p_department uuid, p_stage uuid, p_shift text, p_group text, p_room uuid
) RETURNS TABLE(id uuid, endpoint text, p256dh text, auth_key text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
 SELECT picked.id, picked.endpoint, picked.p256dh, picked.auth_key
 FROM public.riwaq_push_recipients_v56(p_kind,p_university,p_department,p_stage,p_shift,p_group) picked
 JOIN public.riwaq_push_subscriptions sub ON sub.id = picked.id
 JOIN public.profiles p ON p.id = sub.user_id
 WHERE p_room IS NULL OR EXISTS (
   SELECT 1 FROM public.weekly_schedule_slots w
   JOIN public.riwaq_rooms r ON r.id = p_room AND r.active
   WHERE w.room_id = p_room AND w.academic_group_id = p.academic_group_id
     AND w.is_visible AND w.slot_type = 'lecture'
 )
 ORDER BY picked.id;
$$;
REVOKE ALL ON FUNCTION public.riwaq_push_recipients_v57(text,uuid,uuid,uuid,text,text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.riwaq_push_recipients_v57(text,uuid,uuid,uuid,text,text,uuid) TO service_role;

COMMIT;
