-- Riwaq v46 — OPTIONAL EXTENSIONS. Apply ONCE on staging after a verified backup.
-- Requires v43 OWNER schema; does not delete student records / notes / classes.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
-- Each department belongs to one university. Existing legacy departments are assigned to Sheikh Al-Tusi.
ALTER TABLE public.academic_departments ADD COLUMN IF NOT EXISTS university_id uuid REFERENCES public.riwaq_universities(id) ON DELETE RESTRICT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS university_id uuid REFERENCES public.riwaq_universities(id) ON DELETE SET NULL;
UPDATE public.academic_departments SET university_id=(SELECT id FROM public.riwaq_universities WHERE name='جامعة الشيخ الطوسي' LIMIT 1) WHERE university_id IS NULL;
-- Default new departments to the primary institution for older admin forms; new UI can override.
CREATE OR REPLACE FUNCTION public.riwaq_default_department_university() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
 IF NEW.university_id IS NULL THEN SELECT id INTO NEW.university_id FROM public.riwaq_universities WHERE name='جامعة الشيخ الطوسي' LIMIT 1; END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS riwaq46_default_department_university ON public.academic_departments;
CREATE TRIGGER riwaq46_default_department_university BEFORE INSERT ON public.academic_departments FOR EACH ROW EXECUTE FUNCTION public.riwaq_default_department_university();
-- Permission assignments never change profiles.role; owner is the only grantor.
CREATE TABLE IF NOT EXISTS public.riwaq_delegations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 permission text NOT NULL CHECK(permission IN ('events','announcements','assignments','exams','timetable','rooms','materials','notes','review','reports')),
 university_id uuid REFERENCES public.riwaq_universities(id) ON DELETE RESTRICT,
 department_id uuid REFERENCES public.academic_departments(id) ON DELETE RESTRICT,
 stage_id uuid REFERENCES public.academic_stages(id) ON DELETE RESTRICT,
 shift text CHECK(shift IS NULL OR shift IN ('morning','evening')),
 group_code text CHECK(group_code IS NULL OR group_code ~ '^[A-Z0-9_-]{1,15}$'),
 enabled boolean NOT NULL DEFAULT true,
 can_create boolean NOT NULL DEFAULT true, can_update boolean NOT NULL DEFAULT true, can_delete boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(user_id,permission,university_id,department_id,stage_id,shift,group_code)
);
CREATE INDEX IF NOT EXISTS riwaq_delegate_user_idx ON public.riwaq_delegations(user_id,permission) WHERE enabled;
CREATE OR REPLACE FUNCTION public.riwaq_can(p_permission text,p_university uuid DEFAULT NULL,p_department uuid DEFAULT NULL,p_stage uuid DEFAULT NULL,p_shift text DEFAULT NULL,p_group text DEFAULT NULL)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT public.riwaq_is_owner() OR EXISTS(
 SELECT 1 FROM public.riwaq_delegations d WHERE d.user_id=(SELECT auth.uid()) AND d.enabled AND d.permission=p_permission
 AND (d.university_id IS NULL OR d.university_id=p_university)
 AND (d.department_id IS NULL OR d.department_id=p_department)
 AND (d.stage_id IS NULL OR d.stage_id=p_stage)
 AND (d.shift IS NULL OR d.shift=p_shift)
 AND (d.group_code IS NULL OR d.group_code=p_group));
$$;
CREATE OR REPLACE FUNCTION public.riwaq_can_action(p_permission text,p_action text,p_university uuid DEFAULT NULL,p_department uuid DEFAULT NULL,p_stage uuid DEFAULT NULL,p_shift text DEFAULT NULL,p_group text DEFAULT NULL)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT public.riwaq_is_owner() OR EXISTS(
 SELECT 1 FROM public.riwaq_delegations d
 WHERE d.user_id=(SELECT auth.uid()) AND d.enabled AND d.permission=p_permission
 AND (CASE p_action WHEN 'create' THEN d.can_create WHEN 'update' THEN d.can_update WHEN 'delete' THEN d.can_delete ELSE false END)
 AND (d.university_id IS NULL OR d.university_id=p_university)
 AND (d.department_id IS NULL OR d.department_id=p_department)
 AND (d.stage_id IS NULL OR d.stage_id=p_stage)
 AND (d.shift IS NULL OR d.shift=p_shift)
 AND (d.group_code IS NULL OR d.group_code=p_group));
$$;
REVOKE ALL ON FUNCTION public.riwaq_can_action(text,text,uuid,uuid,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.riwaq_can_action(text,text,uuid,uuid,uuid,text,text) TO authenticated;
REVOKE ALL ON FUNCTION public.riwaq_can(text,uuid,uuid,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.riwaq_can(text,uuid,uuid,uuid,text,text) TO anon,authenticated;
ALTER TABLE public.riwaq_delegations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS riwaq46_owner_delegations ON public.riwaq_delegations;
CREATE POLICY riwaq46_owner_delegations ON public.riwaq_delegations FOR ALL TO authenticated USING(public.riwaq_is_owner()) WITH CHECK(public.riwaq_is_owner());
DROP POLICY IF EXISTS riwaq46_self_delegations ON public.riwaq_delegations;
CREATE POLICY riwaq46_self_delegations ON public.riwaq_delegations FOR SELECT TO authenticated USING(user_id=auth.uid());
GRANT SELECT,INSERT,UPDATE,DELETE ON public.riwaq_delegations TO authenticated;
-- Separate content storage; no unreviewed grants to existing academic tables.
CREATE TABLE IF NOT EXISTS public.riwaq_posts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 kind text NOT NULL CHECK(kind IN ('event','announcement','old_exam','resource','exam_alert')),
 title text NOT NULL CHECK(length(trim(title)) BETWEEN 2 AND 180),
 body text NOT NULL DEFAULT '',
 link_url text CHECK(link_url IS NULL OR link_url ~ '^https://'),
 link_label text NOT NULL DEFAULT 'عرض التفاصيل',
 link_icon text NOT NULL DEFAULT '↗',
 button_style text NOT NULL DEFAULT 'primary' CHECK(button_style IN ('primary','secondary','outline')),
 image_url text CHECK(image_url IS NULL OR image_url ~ '^https://'),
 file_url text CHECK(file_url IS NULL OR file_url ~ '^https://'),
 university_id uuid REFERENCES public.riwaq_universities(id) ON DELETE RESTRICT,
 department_id uuid REFERENCES public.academic_departments(id) ON DELETE RESTRICT,
 stage_id uuid REFERENCES public.academic_stages(id) ON DELETE RESTRICT,
 shift text CHECK(shift IS NULL OR shift IN ('morning','evening')),
 group_code text CHECK(group_code IS NULL OR group_code ~ '^[A-Z0-9_-]{1,15}$'),
 publish_at timestamptz, expires_at timestamptz,
 pinned boolean NOT NULL DEFAULT false,
 published boolean NOT NULL DEFAULT false,
 created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK (expires_at IS NULL OR publish_at IS NULL OR expires_at>publish_at)
);
CREATE INDEX IF NOT EXISTS riwaq_posts_live_idx ON public.riwaq_posts(kind, published, publish_at);
CREATE OR REPLACE FUNCTION public.riwaq_post_permission(p_kind text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
 SELECT CASE WHEN p_kind IN ('event','old_exam','resource') THEN 'events' WHEN p_kind='exam_alert' THEN 'exams' ELSE 'announcements' END;
$$;
-- security definer function ONLY for scope lookup. All user-visible records are controlled with RLS.
ALTER TABLE public.riwaq_posts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS riwaq46_posts_read ON public.riwaq_posts;
CREATE POLICY riwaq46_posts_read ON public.riwaq_posts FOR SELECT TO anon,authenticated
 USING (published AND (publish_at IS NULL OR publish_at<=now()) AND (expires_at IS NULL OR expires_at>now())
 OR (auth.uid() IS NOT NULL AND public.riwaq_can(public.riwaq_post_permission(kind),university_id,department_id,stage_id,shift,group_code)));
DROP POLICY IF EXISTS riwaq46_posts_create ON public.riwaq_posts;
CREATE POLICY riwaq46_posts_create ON public.riwaq_posts FOR INSERT TO authenticated
 WITH CHECK (created_by=auth.uid() AND public.riwaq_can_action(public.riwaq_post_permission(kind),'create',university_id,department_id,stage_id,shift,group_code));
DROP POLICY IF EXISTS riwaq46_posts_modify ON public.riwaq_posts;
CREATE POLICY riwaq46_posts_modify ON public.riwaq_posts FOR UPDATE TO authenticated
 USING (public.riwaq_can_action(public.riwaq_post_permission(kind),'update',university_id,department_id,stage_id,shift,group_code))
 WITH CHECK (public.riwaq_can_action(public.riwaq_post_permission(kind),'update',university_id,department_id,stage_id,shift,group_code));
DROP POLICY IF EXISTS riwaq46_posts_delete ON public.riwaq_posts;
CREATE POLICY riwaq46_posts_delete ON public.riwaq_posts FOR DELETE TO authenticated
 USING(public.riwaq_can_action(public.riwaq_post_permission(kind),'delete',university_id,department_id,stage_id,shift,group_code));
GRANT SELECT ON public.riwaq_posts TO anon,authenticated;
GRANT INSERT,UPDATE,DELETE ON public.riwaq_posts TO authenticated;
-- Optional subject/note cover URLs; RLS for existing tables stays intact.
ALTER TABLE public.subjects ADD COLUMN IF NOT EXISTS cover_url text;
ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS cover_url text;
-- Non-sensitive metadata for rooms: only owner or scoped 'rooms' delegation may change.
CREATE TABLE IF NOT EXISTS public.riwaq_rooms (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL,
 university_id uuid REFERENCES public.riwaq_universities(id) ON DELETE RESTRICT,
 department_id uuid REFERENCES public.academic_departments(id) ON DELETE RESTRICT,
 capacity integer CHECK(capacity IS NULL OR capacity>0),
 notes text NOT NULL DEFAULT '', active boolean NOT NULL DEFAULT true);
ALTER TABLE public.riwaq_rooms ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS riwaq46_rooms_read ON public.riwaq_rooms;
CREATE POLICY riwaq46_rooms_read ON public.riwaq_rooms FOR SELECT TO anon,authenticated USING(active);
DROP POLICY IF EXISTS riwaq46_rooms_owner_read ON public.riwaq_rooms;
CREATE POLICY riwaq46_rooms_owner_read ON public.riwaq_rooms FOR SELECT TO authenticated USING(public.riwaq_is_owner());
DROP POLICY IF EXISTS riwaq46_rooms_insert ON public.riwaq_rooms;
CREATE POLICY riwaq46_rooms_insert ON public.riwaq_rooms FOR INSERT TO authenticated WITH CHECK(public.riwaq_can_action('rooms','create',university_id,department_id));
DROP POLICY IF EXISTS riwaq46_rooms_update ON public.riwaq_rooms;
CREATE POLICY riwaq46_rooms_update ON public.riwaq_rooms FOR UPDATE TO authenticated USING(public.riwaq_can_action('rooms','update',university_id,department_id)) WITH CHECK(public.riwaq_can_action('rooms','update',university_id,department_id));
DROP POLICY IF EXISTS riwaq46_rooms_delete ON public.riwaq_rooms;
CREATE POLICY riwaq46_rooms_delete ON public.riwaq_rooms FOR DELETE TO authenticated USING(public.riwaq_can_action('rooms','delete',university_id,department_id));
GRANT SELECT ON public.riwaq_rooms TO anon,authenticated;
GRANT INSERT,UPDATE,DELETE ON public.riwaq_rooms TO authenticated;
-- Ratings/requests: no arbitrary writing as another user.
CREATE TABLE IF NOT EXISTS public.riwaq_note_feedback (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 note_id uuid NOT NULL REFERENCES public.notes(id) ON DELETE CASCADE,
 user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
 stars smallint CHECK(stars IS NULL OR stars BETWEEN 1 AND 5),
 message text NOT NULL DEFAULT '', kind text NOT NULL DEFAULT 'rating' CHECK(kind IN ('rating','missing_request')),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(note_id,user_id,kind)
);
ALTER TABLE public.riwaq_note_feedback ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS riwaq46_note_feedback_self ON public.riwaq_note_feedback;
CREATE POLICY riwaq46_note_feedback_self ON public.riwaq_note_feedback FOR ALL TO authenticated USING(user_id=auth.uid() OR public.riwaq_is_owner()) WITH CHECK(user_id=auth.uid());
GRANT SELECT,INSERT,UPDATE,DELETE ON public.riwaq_note_feedback TO authenticated;
-- Storage: public announcements/events only. Never upload reports or private student photos here.
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types) VALUES('riwaq-public-media','riwaq-public-media',true,10485760,ARRAY['image/png','image/jpeg','image/webp','application/pdf']) ON CONFLICT(id) DO NOTHING;
DROP POLICY IF EXISTS riwaq46_public_media_read ON storage.objects;
CREATE POLICY riwaq46_public_media_read ON storage.objects FOR SELECT TO anon,authenticated USING(bucket_id='riwaq-public-media');
DROP POLICY IF EXISTS riwaq46_public_media_owner_upload ON storage.objects;
CREATE POLICY riwaq46_public_media_owner_upload ON storage.objects FOR INSERT TO authenticated WITH CHECK(bucket_id='riwaq-public-media' AND public.riwaq_is_owner());
DROP POLICY IF EXISTS riwaq46_public_media_owner_delete ON storage.objects;
CREATE POLICY riwaq46_public_media_owner_delete ON storage.objects FOR DELETE TO authenticated USING(bucket_id='riwaq-public-media' AND public.riwaq_is_owner());

-- Delegated modifications of EXISTING academic tables. The older admin policies remain intact.
-- Do not permit delegated profile/role updates, account deletion, site settings or university changes.
ALTER TABLE public.subjects ADD COLUMN IF NOT EXISTS university_id uuid;
ALTER TABLE public.subjects ADD COLUMN IF NOT EXISTS academic_department_id uuid;
ALTER TABLE public.subjects ADD COLUMN IF NOT EXISTS academic_stage_id uuid;
ALTER TABLE public.subjects ADD COLUMN IF NOT EXISTS study_shift text;
ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS university_id uuid;
ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS academic_department_id uuid;
ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS academic_stage_id uuid;
ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS study_shift text;
ALTER TABLE public.schedule_events ADD COLUMN IF NOT EXISTS university_id uuid;
ALTER TABLE public.schedule_events ADD COLUMN IF NOT EXISTS academic_department_id uuid;
ALTER TABLE public.schedule_events ADD COLUMN IF NOT EXISTS academic_stage_id uuid;
ALTER TABLE public.schedule_events ADD COLUMN IF NOT EXISTS study_shift text;
ALTER TABLE public.weekly_schedule_slots ADD COLUMN IF NOT EXISTS university_id uuid;
ALTER TABLE public.weekly_schedule_slots ADD COLUMN IF NOT EXISTS academic_department_id uuid;
ALTER TABLE public.weekly_schedule_slots ADD COLUMN IF NOT EXISTS academic_stage_id uuid;
ALTER TABLE public.weekly_schedule_slots ADD COLUMN IF NOT EXISTS study_shift text;
-- Populate university IDs of legacy academic records only when their department is known.
-- Existing unscoped global records stay global rather than being assigned arbitrarily.
UPDATE public.subjects s SET university_id=d.university_id FROM public.academic_departments d
 WHERE s.academic_department_id=d.id AND s.university_id IS NULL AND d.university_id IS NOT NULL;
UPDATE public.notes n SET university_id=d.university_id FROM public.academic_departments d
 WHERE n.academic_department_id=d.id AND n.university_id IS NULL AND d.university_id IS NOT NULL;
UPDATE public.schedule_events e SET university_id=d.university_id FROM public.academic_departments d
 WHERE e.academic_department_id=d.id AND e.university_id IS NULL AND d.university_id IS NOT NULL;
UPDATE public.weekly_schedule_slots w SET university_id=d.university_id FROM public.academic_departments d
 WHERE w.academic_department_id=d.id AND w.university_id IS NULL AND d.university_id IS NOT NULL;
DROP POLICY IF EXISTS riwaq46_delegate_subject_insert ON public.subjects;
CREATE POLICY riwaq46_delegate_subject_insert ON public.subjects FOR INSERT TO authenticated WITH CHECK(public.riwaq_can_action('materials','create',university_id,academic_department_id,academic_stage_id,study_shift,NULL));
DROP POLICY IF EXISTS riwaq46_delegate_subject_update ON public.subjects;
CREATE POLICY riwaq46_delegate_subject_update ON public.subjects FOR UPDATE TO authenticated USING(public.riwaq_can_action('materials','update',university_id,academic_department_id,academic_stage_id,study_shift,NULL)) WITH CHECK(public.riwaq_can_action('materials','update',university_id,academic_department_id,academic_stage_id,study_shift,NULL));
DROP POLICY IF EXISTS riwaq46_delegate_subject_delete ON public.subjects;
CREATE POLICY riwaq46_delegate_subject_delete ON public.subjects FOR DELETE TO authenticated USING(public.riwaq_can_action('materials','delete',university_id,academic_department_id,academic_stage_id,study_shift,NULL));
DROP POLICY IF EXISTS riwaq46_delegate_notes_insert ON public.notes;
CREATE POLICY riwaq46_delegate_notes_insert ON public.notes FOR INSERT TO authenticated WITH CHECK(public.riwaq_can_action('notes','create',university_id,academic_department_id,academic_stage_id,study_shift,NULL));
DROP POLICY IF EXISTS riwaq46_delegate_notes_update ON public.notes;
CREATE POLICY riwaq46_delegate_notes_update ON public.notes FOR UPDATE TO authenticated USING(public.riwaq_can_action('notes','update',university_id,academic_department_id,academic_stage_id,study_shift,NULL)) WITH CHECK(public.riwaq_can_action('notes','update',university_id,academic_department_id,academic_stage_id,study_shift,NULL));
DROP POLICY IF EXISTS riwaq46_delegate_notes_delete ON public.notes;
CREATE POLICY riwaq46_delegate_notes_delete ON public.notes FOR DELETE TO authenticated USING(public.riwaq_can_action('notes','delete',university_id,academic_department_id,academic_stage_id,study_shift,NULL));
DROP POLICY IF EXISTS riwaq46_delegate_weekly_insert ON public.weekly_schedule_slots;
CREATE POLICY riwaq46_delegate_weekly_insert ON public.weekly_schedule_slots FOR INSERT TO authenticated WITH CHECK(public.riwaq_can_action('timetable','create',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq46_delegate_weekly_update ON public.weekly_schedule_slots;
CREATE POLICY riwaq46_delegate_weekly_update ON public.weekly_schedule_slots FOR UPDATE TO authenticated USING(public.riwaq_can_action('timetable','update',university_id,academic_department_id,academic_stage_id,study_shift,group_code)) WITH CHECK(public.riwaq_can_action('timetable','update',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq46_delegate_weekly_delete ON public.weekly_schedule_slots;
CREATE POLICY riwaq46_delegate_weekly_delete ON public.weekly_schedule_slots FOR DELETE TO authenticated USING(public.riwaq_can_action('timetable','delete',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq46_delegate_event_insert ON public.schedule_events;
CREATE POLICY riwaq46_delegate_event_insert ON public.schedule_events FOR INSERT TO authenticated WITH CHECK(public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'create',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq46_delegate_event_update ON public.schedule_events;
CREATE POLICY riwaq46_delegate_event_update ON public.schedule_events FOR UPDATE TO authenticated USING(public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'update',university_id,academic_department_id,academic_stage_id,study_shift,group_code)) WITH CHECK(public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'update',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq46_delegate_event_delete ON public.schedule_events;
CREATE POLICY riwaq46_delegate_event_delete ON public.schedule_events FOR DELETE TO authenticated USING(public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'delete',university_id,academic_department_id,academic_stage_id,study_shift,group_code));


-- Weekly classroom conflict check: day, time, group/room; OFF/breaks may have no times.
CREATE OR REPLACE FUNCTION public.riwaq_guard_weekly_slot() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 IF NEW.slot_type<>'lecture' THEN
   NEW.start_time=NULL;NEW.end_time=NULL;RETURN NEW;
 END IF;
 IF NEW.start_time IS NULL OR NEW.end_time IS NULL OR NEW.end_time<=NEW.start_time THEN
   RAISE EXCEPTION 'A lecture needs start and end times, with end after start';
 END IF;
 -- Serialize competing bookings for same room/day.
 IF NULLIF(trim(COALESCE(NEW.location,'')),'') IS NOT NULL THEN
   PERFORM pg_advisory_xact_lock(hashtext('riwaqroom:'||NEW.day_of_week||':'||lower(trim(NEW.location))||':'||coalesce(NEW.university_id::text,'')));
 END IF;
 PERFORM pg_advisory_xact_lock(hashtext('riwaqgroup:'||NEW.day_of_week||':'||NEW.group_code||':'||coalesce(NEW.academic_stage_id::text,'')||':'||coalesce(NEW.study_shift,'')));
 IF EXISTS(SELECT 1 FROM public.weekly_schedule_slots a
   WHERE a.id IS DISTINCT FROM NEW.id AND a.slot_type='lecture' AND a.day_of_week=NEW.day_of_week
   AND a.start_time<NEW.end_time AND NEW.start_time<a.end_time
   AND ((a.group_code=NEW.group_code AND a.academic_stage_id IS NOT DISTINCT FROM NEW.academic_stage_id
         AND a.academic_department_id IS NOT DISTINCT FROM NEW.academic_department_id
         AND a.study_shift IS NOT DISTINCT FROM NEW.study_shift)
       OR (NULLIF(trim(COALESCE(NEW.location,'')),'') IS NOT NULL AND lower(trim(a.location))=lower(trim(NEW.location))
         AND a.university_id IS NOT DISTINCT FROM NEW.university_id AND a.study_shift IS NOT DISTINCT FROM NEW.study_shift)))
 THEN RAISE EXCEPTION 'Overlapping lecture or room booking detected for this time';
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS riwaq46_weekly_no_overlap ON public.weekly_schedule_slots;
CREATE TRIGGER riwaq46_weekly_no_overlap BEFORE INSERT OR UPDATE ON public.weekly_schedule_slots
FOR EACH ROW EXECUTE FUNCTION public.riwaq_guard_weekly_slot();
-- Additional read policies let authorized assistants see draft records in THEIR own scope.
DROP POLICY IF EXISTS riwaq46_delegate_subject_read ON public.subjects;
CREATE POLICY riwaq46_delegate_subject_read ON public.subjects FOR SELECT TO authenticated USING(public.riwaq_can('materials',university_id,academic_department_id,academic_stage_id,study_shift,NULL));
DROP POLICY IF EXISTS riwaq46_delegate_notes_read ON public.notes;
CREATE POLICY riwaq46_delegate_notes_read ON public.notes FOR SELECT TO authenticated USING(public.riwaq_can('notes',university_id,academic_department_id,academic_stage_id,study_shift,NULL));
DROP POLICY IF EXISTS riwaq46_delegate_weekly_read ON public.weekly_schedule_slots;
CREATE POLICY riwaq46_delegate_weekly_read ON public.weekly_schedule_slots FOR SELECT TO authenticated USING(public.riwaq_can('timetable',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq46_delegate_events_read ON public.schedule_events;
CREATE POLICY riwaq46_delegate_events_read ON public.schedule_events FOR SELECT TO authenticated USING(public.riwaq_can(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,university_id,academic_department_id,academic_stage_id,study_shift,group_code));
-- Prevent accidental cascade deletion of a subject that still has notes.
CREATE OR REPLACE FUNCTION public.riwaq_protect_subject_notes() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.notes n WHERE n.subject_id=OLD.id) THEN
  RAISE EXCEPTION 'This subject has notes; move or delete them explicitly before deleting the subject.';
 END IF;
 RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS riwaq46_protect_subject_notes ON public.subjects;
CREATE TRIGGER riwaq46_protect_subject_notes BEFORE DELETE ON public.subjects FOR EACH ROW EXECUTE FUNCTION public.riwaq_protect_subject_notes();
-- Owner-only user selector, avoids depending on the legacy profiles RLS to list students.
CREATE OR REPLACE FUNCTION public.riwaq_owner_user_list()
RETURNS TABLE(id uuid, display_name text, email text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 IF NOT public.riwaq_is_owner() THEN RAISE EXCEPTION 'Owner only'; END IF;
 RETURN QUERY SELECT p.id,p.display_name,p.email FROM public.profiles p ORDER BY p.created_at DESC LIMIT 2000;
END $$;
REVOKE ALL ON FUNCTION public.riwaq_owner_user_list() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.riwaq_owner_user_list() TO authenticated;



-- Optional Web Push subscriptions. Delivery requires deploying the separate Edge Function and VAPID secrets.
CREATE TABLE IF NOT EXISTS public.riwaq_push_subscriptions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
 endpoint text NOT NULL UNIQUE,
 p256dh text NOT NULL, auth_key text NOT NULL,
 department_id uuid, stage_id uuid, shift text CHECK(shift IS NULL OR shift IN ('morning','evening')),
 group_code text, created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.riwaq_push_subscriptions ADD COLUMN IF NOT EXISTS notify_kinds text[] NOT NULL DEFAULT ARRAY['event','announcement','exam_alert','old_exam','resource'];
ALTER TABLE public.riwaq_push_subscriptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS riwaq46_push_owner ON public.riwaq_push_subscriptions;
CREATE POLICY riwaq46_push_owner ON public.riwaq_push_subscriptions FOR SELECT TO authenticated USING(public.riwaq_is_owner());
DROP POLICY IF EXISTS riwaq46_push_self_select ON public.riwaq_push_subscriptions;
CREATE POLICY riwaq46_push_self_select ON public.riwaq_push_subscriptions FOR SELECT TO authenticated USING(user_id=auth.uid());
DROP POLICY IF EXISTS riwaq46_push_self_add ON public.riwaq_push_subscriptions;
CREATE POLICY riwaq46_push_self_add ON public.riwaq_push_subscriptions FOR INSERT TO authenticated WITH CHECK(user_id=auth.uid());
DROP POLICY IF EXISTS riwaq46_push_self_remove ON public.riwaq_push_subscriptions;
CREATE POLICY riwaq46_push_self_remove ON public.riwaq_push_subscriptions FOR DELETE TO authenticated USING(user_id=auth.uid());
GRANT SELECT,INSERT,DELETE ON public.riwaq_push_subscriptions TO authenticated;

-- Safe, reversible student stage promotion (only matching destination groups are moved).
CREATE TABLE IF NOT EXISTS public.riwaq_promotion_batches (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), from_stage_id uuid NOT NULL REFERENCES public.academic_stages(id),
 to_stage_id uuid NOT NULL REFERENCES public.academic_stages(id), created_by uuid DEFAULT auth.uid(),
 created_at timestamptz DEFAULT now(), undone_at timestamptz
);
CREATE TABLE IF NOT EXISTS public.riwaq_promotion_items (
 batch_id uuid NOT NULL REFERENCES public.riwaq_promotion_batches(id) ON DELETE RESTRICT,
 student_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 old_group_id uuid, new_group_id uuid, old_stage_id uuid NOT NULL, new_stage_id uuid NOT NULL,
 PRIMARY KEY(batch_id,student_id)
);
ALTER TABLE public.riwaq_promotion_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.riwaq_promotion_items ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS riwaq46_promotion_batches_owner ON public.riwaq_promotion_batches;
CREATE POLICY riwaq46_promotion_batches_owner ON public.riwaq_promotion_batches FOR SELECT TO authenticated USING(public.riwaq_is_owner());
DROP POLICY IF EXISTS riwaq46_promotion_items_owner ON public.riwaq_promotion_items;
CREATE POLICY riwaq46_promotion_items_owner ON public.riwaq_promotion_items FOR SELECT TO authenticated USING(public.riwaq_is_owner());
GRANT SELECT ON public.riwaq_promotion_batches,public.riwaq_promotion_items TO authenticated;
CREATE OR REPLACE FUNCTION public.riwaq_promote_stage(p_from uuid,p_to uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE src uuid;dest uuid;batch uuid;n integer;
BEGIN
 IF NOT public.riwaq_is_owner() THEN RAISE EXCEPTION 'Owner only'; END IF;
 IF p_from=p_to THEN RAISE EXCEPTION 'Choose a different destination stage'; END IF;
 SELECT department_id INTO src FROM public.academic_stages WHERE id=p_from AND active;
 SELECT department_id INTO dest FROM public.academic_stages WHERE id=p_to AND active;
 IF src IS NULL OR src IS DISTINCT FROM dest THEN RAISE EXCEPTION 'Stages must be active and in the same department'; END IF;
 INSERT INTO public.riwaq_promotion_batches(from_stage_id,to_stage_id) VALUES(p_from,p_to) RETURNING id INTO batch;
 INSERT INTO public.riwaq_promotion_items(batch_id,student_id,old_group_id,new_group_id,old_stage_id,new_stage_id)
 SELECT batch,p.id,p.academic_group_id,nextg.id,p_from,p_to FROM public.profiles p
 JOIN public.academic_groups g ON g.id=p.academic_group_id
 JOIN public.academic_groups nextg ON nextg.stage_id=p_to AND nextg.shift=g.shift AND nextg.code=g.code AND nextg.active=true
 WHERE p.academic_stage_id=p_from AND p.role='student';
 GET DIAGNOSTICS n=ROW_COUNT;
 UPDATE public.profiles p SET academic_stage_id=i.new_stage_id,academic_group_id=i.new_group_id,updated_at=now()
 FROM public.riwaq_promotion_items i WHERE i.batch_id=batch AND p.id=i.student_id;
 RETURN jsonb_build_object('batch_id',batch,'promoted',n,'note','Students lacking matching destination groups were not moved');
END $$;
CREATE OR REPLACE FUNCTION public.riwaq_undo_promotion(p_batch uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE expected integer;updated integer;
BEGIN
 IF NOT public.riwaq_is_owner() THEN RAISE EXCEPTION 'Owner only'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.riwaq_promotion_batches WHERE id=p_batch AND undone_at IS NULL) THEN RAISE EXCEPTION 'Batch not found or already undone'; END IF;
 SELECT count(*) INTO expected FROM public.riwaq_promotion_items WHERE batch_id=p_batch;
 UPDATE public.profiles p SET academic_stage_id=i.old_stage_id,academic_group_id=i.old_group_id,updated_at=now()
 FROM public.riwaq_promotion_items i WHERE i.batch_id=p_batch AND p.id=i.student_id AND p.academic_stage_id=i.new_stage_id AND p.academic_group_id=i.new_group_id;
 GET DIAGNOSTICS updated=ROW_COUNT;
 IF updated<>expected THEN RAISE EXCEPTION 'Some students changed stages after promotion. No rollback committed.'; END IF;
 UPDATE public.riwaq_promotion_batches SET undone_at=now() WHERE id=p_batch;
 RETURN updated;
END $$;
REVOKE ALL ON FUNCTION public.riwaq_promote_stage(uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.riwaq_undo_promotion(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.riwaq_promote_stage(uuid,uuid),public.riwaq_undo_promotion(uuid) TO authenticated;
-- Owner-only, append-only audit log. Log trigger runs with elevated privileges; clients cannot insert/update/delete.
CREATE TABLE IF NOT EXISTS public.riwaq_audit_entries (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor_id uuid, table_name text NOT NULL, operation text NOT NULL,
 record_id text, before_value jsonb, after_value jsonb,
 happened_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.riwaq_audit_entries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS riwaq46_audit_owner_select ON public.riwaq_audit_entries;
CREATE POLICY riwaq46_audit_owner_select ON public.riwaq_audit_entries FOR SELECT TO authenticated USING(public.riwaq_is_owner());
GRANT SELECT ON public.riwaq_audit_entries TO authenticated;
REVOKE INSERT,UPDATE,DELETE ON public.riwaq_audit_entries FROM anon,authenticated;
CREATE OR REPLACE FUNCTION public.riwaq_log_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE oldrow jsonb;newrow jsonb; identifier text;
BEGIN
 IF TG_OP <> 'INSERT' THEN oldrow=to_jsonb(OLD); END IF;
 IF TG_OP <> 'DELETE' THEN newrow=to_jsonb(NEW); END IF;
 identifier=COALESCE(newrow->>'id',oldrow->>'id','');
 INSERT INTO public.riwaq_audit_entries(actor_id,table_name,operation,record_id,before_value,after_value)
 VALUES(auth.uid(),TG_TABLE_NAME,TG_OP,identifier,oldrow,newrow);
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
DO $$ DECLARE t text; BEGIN
 FOR t IN SELECT unnest(ARRAY['riwaq_posts','riwaq_rooms','riwaq_delegations','subjects','notes','schedule_events','weekly_schedule_slots','riwaq_universities']) LOOP
  EXECUTE format('DROP TRIGGER IF EXISTS riwaq46_audit_trigger ON public.%I',t);
  EXECUTE format('CREATE TRIGGER riwaq46_audit_trigger AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.riwaq_log_change()',t);
 END LOOP;
END $$;
-- Protect the first institution by ID even if the owner renames it.
CREATE TABLE IF NOT EXISTS public.riwaq_primary_university_guard(id uuid PRIMARY KEY REFERENCES public.riwaq_universities(id) ON DELETE RESTRICT);
INSERT INTO public.riwaq_primary_university_guard(id) SELECT id FROM public.riwaq_universities WHERE name='جامعة الشيخ الطوسي' ON CONFLICT DO NOTHING;
ALTER TABLE public.riwaq_primary_university_guard ENABLE ROW LEVEL SECURITY;
-- Owner only deletion of UNREFERENCED universities via FK RESTRICT; primary institution protected.
DROP POLICY IF EXISTS riwaq46_universities_owner_delete ON public.riwaq_universities;
CREATE POLICY riwaq46_universities_owner_delete ON public.riwaq_universities FOR DELETE TO authenticated USING(public.riwaq_is_owner());
GRANT DELETE ON public.riwaq_universities TO authenticated;
COMMIT;
-- NOTE: this script intentionally leaves the existing public/owner content rules untouched.
