-- Riwaq v43 OPTIONAL — test on a copy and backup first.
-- Private report images. Only signed-in users can upload to their own user-id folder.
-- Only the uploader and an admin can read them; anon submissions remain text-only.
BEGIN;
DO $$ BEGIN
  IF to_regclass('public.student_suggestions') IS NULL OR to_regprocedure('public.is_admin()') IS NULL THEN
    RAISE EXCEPTION 'Riwaq student_suggestions and is_admin must exist first';
  END IF;
END $$;
ALTER TABLE public.student_suggestions ADD COLUMN IF NOT EXISTS screenshot_path text;
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES('riwaq-feedback-private','riwaq-feedback-private',false,3145728,ARRAY['image/png','image/jpeg','image/webp'])
ON CONFLICT(id) DO UPDATE SET public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
DROP POLICY IF EXISTS riwaq_feedback_user_upload_v43 ON storage.objects;
CREATE POLICY riwaq_feedback_user_upload_v43 ON storage.objects FOR INSERT TO authenticated
WITH CHECK(bucket_id='riwaq-feedback-private' AND (storage.foldername(name))[1]=auth.uid()::text);
DROP POLICY IF EXISTS riwaq_feedback_owner_read_v43 ON storage.objects;
CREATE POLICY riwaq_feedback_owner_read_v43 ON storage.objects FOR SELECT TO authenticated
USING(bucket_id='riwaq-feedback-private' AND ((storage.foldername(name))[1]=auth.uid()::text OR public.is_admin()));
DROP POLICY IF EXISTS riwaq_feedback_owner_delete_v43 ON storage.objects;
CREATE POLICY riwaq_feedback_owner_delete_v43 ON storage.objects FOR DELETE TO authenticated
USING(bucket_id='riwaq-feedback-private' AND ((storage.foldername(name))[1]=auth.uid()::text OR public.is_admin()));
COMMIT;
