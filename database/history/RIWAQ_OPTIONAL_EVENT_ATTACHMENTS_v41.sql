-- Riwaq v41 — optional. RUN ON A TEST COPY FIRST.
-- Supports public attachments for announcements, notices, assignments and exams.
-- Files are public to anyone with the file URL; do not upload private material.
BEGIN;
DO $$ BEGIN
  IF to_regclass('public.schedule_events') IS NULL OR to_regprocedure('public.is_admin()') IS NULL THEN
    RAISE EXCEPTION 'Missing schedule_events / is_admin; original Riwaq DB setup required';
  END IF;
END $$;
CREATE TABLE IF NOT EXISTS public.event_attachments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 event_id uuid NOT NULL REFERENCES public.schedule_events(id) ON DELETE CASCADE,
 label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 150),
 url text NOT NULL CHECK (char_length(url) <= 2000 AND url ~ '^https://'),
 storage_path text,
 file_type text CHECK (file_type IS NULL OR file_type IN ('image','pdf','link')),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS event_attachments_event_idx ON public.event_attachments(event_id);
ALTER TABLE public.event_attachments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS riwaq_event_attachments_public_read ON public.event_attachments;
CREATE POLICY riwaq_event_attachments_public_read ON public.event_attachments FOR SELECT TO anon,authenticated
USING (EXISTS (SELECT 1 FROM public.schedule_events e WHERE e.id=event_id AND e.is_visible=true));
DROP POLICY IF EXISTS riwaq_event_attachments_admin_read ON public.event_attachments;
CREATE POLICY riwaq_event_attachments_admin_read ON public.event_attachments FOR SELECT TO authenticated USING (public.is_admin());
DROP POLICY IF EXISTS riwaq_event_attachments_admin_insert ON public.event_attachments;
CREATE POLICY riwaq_event_attachments_admin_insert ON public.event_attachments FOR INSERT TO authenticated WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS riwaq_event_attachments_admin_delete ON public.event_attachments;
CREATE POLICY riwaq_event_attachments_admin_delete ON public.event_attachments FOR DELETE TO authenticated USING (public.is_admin());
INSERT INTO storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
 VALUES ('riwaq-event-attachments','riwaq-event-attachments',true,10485760,ARRAY['image/jpeg','image/png','image/webp','application/pdf'])
 ON CONFLICT(id) DO UPDATE SET public=true,file_size_limit=EXCLUDED.file_size_limit,allowed_mime_types=EXCLUDED.allowed_mime_types;
DROP POLICY IF EXISTS riwaq_event_files_public_read ON storage.objects;
CREATE POLICY riwaq_event_files_public_read ON storage.objects FOR SELECT TO anon,authenticated USING (bucket_id='riwaq-event-attachments');
DROP POLICY IF EXISTS riwaq_event_files_admin_upload ON storage.objects;
CREATE POLICY riwaq_event_files_admin_upload ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id='riwaq-event-attachments' AND public.is_admin());
DROP POLICY IF EXISTS riwaq_event_files_admin_delete ON storage.objects;
CREATE POLICY riwaq_event_files_admin_delete ON storage.objects FOR DELETE TO authenticated USING (bucket_id='riwaq-event-attachments' AND public.is_admin());
COMMIT;
