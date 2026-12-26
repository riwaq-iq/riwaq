-- Optional migration for v45. Requires v43 owner/university migration first.
-- Backup and test in staging before production. Does not delete data.
BEGIN;
ALTER TABLE public.riwaq_universities ADD COLUMN IF NOT EXISTS image_url text;
ALTER TABLE public.riwaq_universities ADD COLUMN IF NOT EXISTS icon_url text;
ALTER TABLE public.riwaq_universities DROP CONSTRAINT IF EXISTS riwaq_univ_image_https_v45;
ALTER TABLE public.riwaq_universities ADD CONSTRAINT riwaq_univ_image_https_v45 CHECK (image_url IS NULL OR image_url ~ '^https://');
ALTER TABLE public.riwaq_universities DROP CONSTRAINT IF EXISTS riwaq_univ_icon_https_v45;
ALTER TABLE public.riwaq_universities ADD CONSTRAINT riwaq_univ_icon_https_v45 CHECK (icon_url IS NULL OR icon_url ~ '^https://');
COMMIT;
