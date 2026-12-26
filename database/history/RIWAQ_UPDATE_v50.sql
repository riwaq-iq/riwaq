-- RIWAQ v50: in-site notifications (idempotent non-destructive migration).
-- Requires RIWAQ_ALL_IN_ONE_v49.sql already applied. Backup before production use.
BEGIN;
CREATE TABLE IF NOT EXISTS public.riwaq_notifications (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 2 AND 150),
 body text NOT NULL DEFAULT '' CHECK (char_length(body)<=5000),
 image_url text CHECK (image_url IS NULL OR image_url ~ '^https://'),
 file_url text CHECK (file_url IS NULL OR file_url ~ '^https://'),
 link_url text CHECK (link_url IS NULL OR link_url ~ '^https://'),
 link_label text NOT NULL DEFAULT 'فتح الرابط',
 university_id uuid REFERENCES public.riwaq_universities(id) ON DELETE RESTRICT,
 department_id uuid REFERENCES public.academic_departments(id) ON DELETE RESTRICT,
 stage_id uuid REFERENCES public.academic_stages(id) ON DELETE RESTRICT,
 shift text CHECK (shift IS NULL OR shift IN ('morning','evening')),
 group_code text CHECK (group_code IS NULL OR group_code ~ '^[A-Z0-9_-]{1,15}$'),
 published boolean NOT NULL DEFAULT false,
 publish_at timestamptz,
 expires_at timestamptz,
 created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK (expires_at IS NULL OR publish_at IS NULL OR expires_at > publish_at)
);
CREATE INDEX IF NOT EXISTS riwaq_notifications_visible_idx ON public.riwaq_notifications(published,publish_at,created_at DESC);
ALTER TABLE public.riwaq_notifications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS riwaq50_notifications_read ON public.riwaq_notifications;
CREATE POLICY riwaq50_notifications_read ON public.riwaq_notifications FOR SELECT TO anon,authenticated
USING ((published AND (publish_at IS NULL OR publish_at<=now()) AND (expires_at IS NULL OR expires_at>now()))
 OR (auth.uid() IS NOT NULL AND public.riwaq_can('announcements',university_id,department_id,stage_id,shift,group_code)));
DROP POLICY IF EXISTS riwaq50_notifications_create ON public.riwaq_notifications;
CREATE POLICY riwaq50_notifications_create ON public.riwaq_notifications FOR INSERT TO authenticated
WITH CHECK (created_by=auth.uid() AND public.riwaq_can_action('announcements','create',university_id,department_id,stage_id,shift,group_code));
DROP POLICY IF EXISTS riwaq50_notifications_update ON public.riwaq_notifications;
CREATE POLICY riwaq50_notifications_update ON public.riwaq_notifications FOR UPDATE TO authenticated
USING (public.riwaq_can_action('announcements','update',university_id,department_id,stage_id,shift,group_code))
WITH CHECK (public.riwaq_can_action('announcements','update',university_id,department_id,stage_id,shift,group_code));
DROP POLICY IF EXISTS riwaq50_notifications_delete ON public.riwaq_notifications;
CREATE POLICY riwaq50_notifications_delete ON public.riwaq_notifications FOR DELETE TO authenticated
USING (public.riwaq_can_action('announcements','delete',university_id,department_id,stage_id,shift,group_code));
GRANT SELECT ON public.riwaq_notifications TO anon,authenticated;
GRANT INSERT,UPDATE,DELETE ON public.riwaq_notifications TO authenticated;
COMMIT;
