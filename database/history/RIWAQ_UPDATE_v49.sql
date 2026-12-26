-- رِواق v49: تحديث تراكمي آمن. بعد نسخة احتياطية، وبعد تثبيت v48.
-- لا يحذف بيانات؛ IF NOT EXISTS يتعامل مع العمود الموجود.
BEGIN;
ALTER TABLE IF EXISTS public.riwaq_posts ADD COLUMN IF NOT EXISTS button_shape text NOT NULL DEFAULT 'rounded';
-- Existing rows retain default and are readable by older clients.
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS username text;
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS job_title text NOT NULL DEFAULT '';
CREATE UNIQUE INDEX IF NOT EXISTS riwaq_v49_unique_username ON public.profiles (lower(username)) WHERE username IS NOT NULL;
COMMIT;
