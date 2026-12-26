-- رِواق v102: إصلاح lookup اسم المستخدم وتصنيف جداول الامتحانات.
-- ترقية تكميلية آمنة؛ لا تحذف بيانات ولا تعيد تنفيذ ترقيات v97-v101.
BEGIN;

-- لا نعتمد على نسخة البريد المخزنة في profiles؛ نقرأ البريد الموثق من auth.users.
CREATE OR REPLACE FUNCTION public.riwaq_auth_email_for_username(p_username text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT u.email::text
  FROM public.profiles p
  JOIN auth.users u ON u.id = p.id
  WHERE lower(btrim(coalesce(p.username, ''))) = lower(btrim(coalesce(p_username, '')))
    AND coalesce(u.email, '') <> ''
    AND coalesce(u.is_anonymous, false) = false
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.riwaq_auth_email_for_username(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.riwaq_auth_email_for_username(text) TO service_role;

-- تصنيف اختياري للتمييز بين العملي والنظري والميد والكويز والجداول العامة.
ALTER TABLE public.schedule_events
  ADD COLUMN IF NOT EXISTS exam_plan_type text NOT NULL DEFAULT 'general';

DO $$ BEGIN
  ALTER TABLE public.schedule_events
    ADD CONSTRAINT riwaq_v102_exam_plan_type_check
    CHECK (exam_plan_type IN ('general','practical','theoretical','midterm','quiz','daily','other'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS riwaq_v102_exam_plan_type_idx
  ON public.schedule_events(exam_plan_type, exam_plan_id)
  WHERE event_type = 'exam';

COMMIT;
