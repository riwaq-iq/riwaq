-- Riwaq v58. Apply after v57. Existing university IDs and other historical data are retained.
BEGIN;
SET LOCAL lock_timeout = '15s';

-- Derive missing fields only when the saved stage identifies the department.
UPDATE public.subjects sub
SET academic_department_id = stage.department_id,
    university_id = coalesce(sub.university_id, dep.university_id)
FROM public.academic_stages stage
JOIN public.academic_departments dep ON dep.id = stage.department_id
WHERE sub.academic_stage_id = stage.id
  AND (sub.academic_department_id IS NULL OR sub.academic_department_id = stage.department_id)
  AND (sub.academic_department_id IS NULL OR (sub.university_id IS NULL AND dep.university_id IS NOT NULL));

-- The v34 migration already identified this historical path. Restrict recovery to
-- rows that predate that migration and are still entirely unassigned.
WITH legacy AS (
 SELECT dep.id AS department_id, stage.id AS stage_id, dep.university_id, m.applied_at
 FROM public.academic_departments dep
 JOIN public.academic_stages stage ON stage.department_id = dep.id
 JOIN public.riwaq_universities u ON u.id = dep.university_id
 CROSS JOIN public.riwaq_schema_migrations m
 WHERE u.name = 'جامعة الشيخ الطوسي'
   AND dep.name IN ('هندسة الأمن السيبراني','هندسة الامن السيبراني')
   AND stage.name IN ('الثانية','المرحلة الثانية') AND m.migration_key = 'legacy_scope_verified_v34'
 ORDER BY dep.id, stage.id LIMIT 1
)
UPDATE public.subjects sub
SET academic_department_id = l.department_id, academic_stage_id = l.stage_id,
    university_id = l.university_id, study_shift = 'morning'
FROM legacy l
WHERE sub.created_at <= l.applied_at AND sub.academic_department_id IS NULL
  AND sub.academic_stage_id IS NULL AND sub.study_shift IS NULL AND sub.university_id IS NULL;

-- Calculate a synthetic audience from an existing academic path. This does not
-- return an account, session, private profile or unpublished content.
CREATE OR REPLACE FUNCTION public.riwaq_preview_publications_v58(
 p_department uuid, p_stage uuid, p_shift text, p_group uuid
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
 school uuid;
 group_code_value text;
BEGIN
 IF NOT public.riwaq_is_owner() THEN
   RAISE EXCEPTION 'المعاينة للمالك فقط.' USING ERRCODE = '42501';
 END IF;
 IF p_department IS NOT NULL THEN
   SELECT d.university_id INTO STRICT school FROM public.academic_departments d
   JOIN public.academic_stages s ON s.department_id = d.id
   WHERE d.id = p_department AND s.id = p_stage AND p_shift IN ('morning','evening');
   IF p_group IS NOT NULL THEN
     SELECT g.code INTO STRICT group_code_value FROM public.academic_groups g
     WHERE g.id = p_group AND g.stage_id = p_stage AND g.shift = p_shift;
   END IF;
 ELSIF p_stage IS NOT NULL OR p_shift IS NOT NULL OR p_group IS NOT NULL THEN
   RAISE EXCEPTION 'اختر مسارًا صالحًا للمعاينة.';
 END IF;
 RETURN (
   WITH rows AS (
     SELECT 'posts' AS section, to_jsonb(p) - 'created_by' AS item,
       p.university_id,p.department_id,p.stage_id,p.shift,p.group_code,p.room_id,p.pinned,p.created_at
     FROM public.riwaq_posts p
     WHERE p.subject_id IS NULL AND p.published
       AND (p.publish_at IS NULL OR p.publish_at <= now()) AND (p.expires_at IS NULL OR p.expires_at > now())
     UNION ALL
     SELECT 'notifications', to_jsonb(n) - 'created_by',
       n.university_id,n.department_id,n.stage_id,n.shift,n.group_code,n.room_id,false,n.created_at
     FROM public.riwaq_notifications n WHERE n.published
       AND (n.publish_at IS NULL OR n.publish_at <= now()) AND (n.expires_at IS NULL OR n.expires_at > now())
     UNION ALL
     SELECT 'overlays', to_jsonb(o),
       o.university_id,o.department_id,o.stage_id,o.shift,o.group_code,o.room_id,false,o.created_at
     FROM public.riwaq_overlays o WHERE o.active
       AND (o.starts_on IS NULL OR o.starts_on <= CURRENT_DATE) AND (o.ends_on IS NULL OR o.ends_on >= CURRENT_DATE)
   ), filtered AS (
     SELECT *, row_number() OVER (PARTITION BY section ORDER BY pinned DESC,created_at DESC) AS position
     FROM rows r WHERE (r.university_id IS NULL OR r.university_id = school)
       AND (r.department_id IS NULL OR r.department_id = p_department)
       AND (r.stage_id IS NULL OR r.stage_id = p_stage)
       AND (r.shift IS NULL OR r.shift = p_shift)
       AND (r.group_code IS NULL OR r.group_code = group_code_value)
       AND (r.room_id IS NULL OR EXISTS (
         SELECT 1 FROM public.weekly_schedule_slots w
         JOIN public.riwaq_rooms room ON room.id = w.room_id AND room.active
         WHERE w.academic_group_id = p_group AND w.room_id = r.room_id
           AND w.is_visible AND w.slot_type = 'lecture'
       ))
   ), sections AS (
     SELECT section, jsonb_agg(item ORDER BY position) AS items
     FROM filtered WHERE position <= 100 GROUP BY section
   )
   SELECT coalesce(jsonb_object_agg(section,items),'{}'::jsonb) FROM sections
 );
END;
$$;
REVOKE ALL ON FUNCTION public.riwaq_preview_publications_v58(uuid,uuid,text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.riwaq_preview_publications_v58(uuid,uuid,text,uuid) TO authenticated;

CREATE TABLE IF NOT EXISTS public.riwaq_weekly_drafts (
 group_id uuid PRIMARY KEY REFERENCES public.academic_groups(id) ON DELETE CASCADE,
 slots jsonb NOT NULL CHECK (jsonb_typeof(slots) = 'array' AND jsonb_array_length(slots) <= 840),
 expected jsonb NOT NULL CHECK (jsonb_typeof(expected) = 'array' AND jsonb_array_length(expected) <= 840),
 saved_at timestamptz NOT NULL DEFAULT now(),
 revision uuid NOT NULL DEFAULT gen_random_uuid()
);
ALTER TABLE public.riwaq_weekly_drafts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS riwaq58_weekly_draft_owner ON public.riwaq_weekly_drafts;
CREATE POLICY riwaq58_weekly_draft_owner ON public.riwaq_weekly_drafts FOR ALL TO authenticated
USING (public.riwaq_is_owner()) WITH CHECK (public.riwaq_is_owner());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.riwaq_weekly_drafts TO authenticated;

CREATE TABLE IF NOT EXISTS public.riwaq_weekly_versions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 group_id uuid NOT NULL REFERENCES public.academic_groups(id) ON DELETE CASCADE,
 slots jsonb NOT NULL,
 saved_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS riwaq58_weekly_history ON public.riwaq_weekly_versions(group_id,saved_at DESC);
ALTER TABLE public.riwaq_weekly_versions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS riwaq58_weekly_version_owner ON public.riwaq_weekly_versions;
CREATE POLICY riwaq58_weekly_version_owner ON public.riwaq_weekly_versions FOR SELECT TO authenticated
USING (public.riwaq_is_owner());
GRANT SELECT ON public.riwaq_weekly_versions TO authenticated;

CREATE OR REPLACE FUNCTION public.riwaq_publish_weekly_v58(
 p_group uuid, p_rows jsonb, p_expected jsonb, p_draft_revision uuid DEFAULT NULL
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
 prior jsonb;
 changed integer;
BEGIN
 LOCK TABLE public.weekly_schedule_slots IN SHARE ROW EXCLUSIVE MODE;
 IF p_draft_revision IS NOT NULL THEN
   IF NOT public.riwaq_is_owner() THEN RAISE EXCEPTION 'المسودات للمالك فقط.' USING ERRCODE = '42501'; END IF;
   PERFORM 1 FROM public.riwaq_weekly_drafts WHERE group_id = p_group AND revision = p_draft_revision FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'تغيّرت المسودة. افتحها من جديد.' USING ERRCODE = '40001'; END IF;
 END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(w) ORDER BY w.day_of_week,w.slot_order),'[]'::jsonb)
 INTO prior FROM public.weekly_schedule_slots w WHERE w.academic_group_id = p_group;
 changed := public.riwaq_save_weekly_v56(p_group,p_rows,p_expected);
 IF changed > 0 THEN
   INSERT INTO public.riwaq_weekly_versions(group_id,slots) VALUES(p_group,prior);
 END IF;
 IF p_draft_revision IS NOT NULL THEN
   DELETE FROM public.riwaq_weekly_drafts WHERE group_id = p_group AND revision = p_draft_revision;
 END IF;
 RETURN changed;
END;
$$;
REVOKE ALL ON FUNCTION public.riwaq_publish_weekly_v58(uuid,jsonb,jsonb,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.riwaq_publish_weekly_v58(uuid,jsonb,jsonb,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.riwaq_restore_weekly_v58(p_version uuid,p_expected jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
 history public.riwaq_weekly_versions;
 restored jsonb;
 prior jsonb;
 changed integer;
 metadata_changes integer;
BEGIN
 IF NOT public.riwaq_is_owner() THEN
   RAISE EXCEPTION 'الاستعادة للمالك فقط.' USING ERRCODE = '42501';
 END IF;
 LOCK TABLE public.weekly_schedule_slots IN SHARE ROW EXCLUSIVE MODE;
 SELECT * INTO STRICT history FROM public.riwaq_weekly_versions WHERE id = p_version;
 SELECT coalesce(jsonb_agg(to_jsonb(w) ORDER BY w.day_of_week,w.slot_order),'[]'::jsonb)
 INTO prior FROM public.weekly_schedule_slots w WHERE w.academic_group_id = history.group_id;
 SELECT coalesce(jsonb_agg(item || jsonb_build_object('id',w.id)),'[]'::jsonb)
 INTO restored FROM jsonb_array_elements(history.slots) item
 LEFT JOIN public.weekly_schedule_slots w ON w.academic_group_id = history.group_id
   AND w.id = (item->>'id')::uuid;
 changed := public.riwaq_publish_weekly_v58(history.group_id,restored,p_expected);
 UPDATE public.weekly_schedule_slots w SET
   is_visible = (item->>'is_visible')::boolean, notes = coalesce(item->>'notes','')
 FROM jsonb_array_elements(history.slots) item
 WHERE w.academic_group_id = history.group_id
   AND w.day_of_week = (item->>'day_of_week')::integer AND w.slot_order = (item->>'slot_order')::integer
   AND (w.is_visible,w.notes) IS DISTINCT FROM ((item->>'is_visible')::boolean,coalesce(item->>'notes',''));
 GET DIAGNOSTICS metadata_changes = ROW_COUNT;
 IF changed = 0 AND metadata_changes > 0 THEN
   INSERT INTO public.riwaq_weekly_versions(group_id,slots) VALUES(history.group_id,prior);
 END IF;
 RETURN changed + metadata_changes;
END;
$$;
REVOKE ALL ON FUNCTION public.riwaq_restore_weekly_v58(uuid,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.riwaq_restore_weekly_v58(uuid,jsonb) TO authenticated;

-- Feedback is a campus-wide inbox. Delegates can read or resolve entries,
-- while authorship, message content and attachment references stay immutable.
CREATE OR REPLACE FUNCTION public.riwaq_feedback_access_v58(p_edit boolean)
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$
 SELECT public.riwaq_can_action('reports','update')
    OR (NOT p_edit AND public.riwaq_can_action('reports','view'));
$$;
REVOKE ALL ON FUNCTION public.riwaq_feedback_access_v58(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.riwaq_feedback_access_v58(boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.riwaq_feedback_status_only_v58()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
 IF (SELECT auth.uid()) IS NOT NULL AND NOT public.riwaq_is_owner()
    AND (to_jsonb(OLD) - 'resolved') IS DISTINCT FROM (to_jsonb(NEW) - 'resolved') THEN
   RAISE EXCEPTION 'يمكن للمشرف تعديل حالة البلاغ فقط.' USING ERRCODE = '42501';
 END IF;
 RETURN NEW;
END;
$$;

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['reports','student_suggestions'] LOOP
   EXECUTE format('DROP POLICY IF EXISTS riwaq58_feedback_read ON public.%I',t);
   EXECUTE format('CREATE POLICY riwaq58_feedback_read ON public.%I FOR SELECT TO authenticated USING (public.riwaq_feedback_access_v58(false))',t);
   EXECUTE format('DROP POLICY IF EXISTS riwaq58_feedback_update ON public.%I',t);
   EXECUTE format('CREATE POLICY riwaq58_feedback_update ON public.%I FOR UPDATE TO authenticated USING (public.riwaq_feedback_access_v58(true)) WITH CHECK (public.riwaq_feedback_access_v58(true))',t);
   EXECUTE format('DROP TRIGGER IF EXISTS riwaq58_feedback_status_only ON public.%I',t);
   EXECUTE format('CREATE TRIGGER riwaq58_feedback_status_only BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.riwaq_feedback_status_only_v58()',t);
 END LOOP;
END;
$$;
DROP POLICY IF EXISTS riwaq58_feedback_attachment ON storage.objects;
CREATE POLICY riwaq58_feedback_attachment ON storage.objects FOR SELECT TO authenticated USING (
 bucket_id = 'riwaq-feedback-private' AND public.riwaq_feedback_access_v58(false)
 AND EXISTS (SELECT 1 FROM public.student_suggestions s WHERE s.screenshot_path = storage.objects.name)
);

COMMIT;
