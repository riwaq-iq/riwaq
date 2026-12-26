-- رِواق v108: ترقية تكميلية متوافقة مع قواعد v105-v107
-- آمنة لإعادة التنفيذ؛ لا تحذف بيانات الجداول أو الاحتفالات.
BEGIN;

-- تأمين وجود جدول الاحتفالات حتى لو لم تكن ترقية v105 قد طُبقت سابقاً.
CREATE TABLE IF NOT EXISTS public.riwaq_celebrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trigger_type text NOT NULL,
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  effect text NOT NULL DEFAULT 'confetti',
  custom_html text NOT NULL DEFAULT '',
  media_url text, video_url text, link_url text,
  link_label text NOT NULL DEFAULT 'عرض التفاصيل',
  starts_at timestamptz, ends_at timestamptz,
  active boolean NOT NULL DEFAULT true,
  audience text NOT NULL DEFAULT 'all',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.riwaq_celebrations
  ADD COLUMN IF NOT EXISTS custom_html text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS audience text NOT NULL DEFAULT 'all',
  ADD COLUMN IF NOT EXISTS media_url text,
  ADD COLUMN IF NOT EXISTS video_url text,
  ADD COLUMN IF NOT EXISTS link_url text,
  ADD COLUMN IF NOT EXISTS link_label text NOT NULL DEFAULT 'عرض التفاصيل',
  ADD COLUMN IF NOT EXISTS starts_at timestamptz,
  ADD COLUMN IF NOT EXISTS ends_at timestamptz,
  ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.riwaq_celebrations DROP CONSTRAINT IF EXISTS riwaq_celebrations_audience_check;
ALTER TABLE public.riwaq_celebrations ADD CONSTRAINT riwaq_celebrations_audience_check CHECK (audience IN ('all','students'));
ALTER TABLE public.riwaq_celebrations DROP CONSTRAINT IF EXISTS riwaq_celebrations_trigger_type_check;
ALTER TABLE public.riwaq_celebrations ADD CONSTRAINT riwaq_celebrations_trigger_type_check CHECK (trigger_type IN ('birthday','seasonal'));
ALTER TABLE public.riwaq_celebrations DROP CONSTRAINT IF EXISTS riwaq_celebrations_effect_check;
ALTER TABLE public.riwaq_celebrations ADD CONSTRAINT riwaq_celebrations_effect_check CHECK (effect IN ('confetti','balloons','stars','fireworks','none'));
ALTER TABLE public.riwaq_celebrations DROP CONSTRAINT IF EXISTS riwaq_celebrations_dates_check;
ALTER TABLE public.riwaq_celebrations ADD CONSTRAINT riwaq_celebrations_dates_check CHECK ((trigger_type='birthday' AND starts_at IS NULL AND ends_at IS NULL) OR (trigger_type='seasonal' AND starts_at IS NOT NULL AND ends_at IS NOT NULL AND ends_at>starts_at));
CREATE INDEX IF NOT EXISTS riwaq_celebrations_live_idx ON public.riwaq_celebrations(trigger_type,active,starts_at,ends_at);
ALTER TABLE public.riwaq_celebrations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS riwaq_celebrations_owner_all ON public.riwaq_celebrations;
CREATE POLICY riwaq_celebrations_owner_all ON public.riwaq_celebrations FOR ALL TO authenticated USING (public.riwaq_is_owner()) WITH CHECK (public.riwaq_is_owner());
DROP POLICY IF EXISTS riwaq_celebrations_student_read ON public.riwaq_celebrations;
CREATE POLICY riwaq_celebrations_student_read ON public.riwaq_celebrations FOR SELECT TO authenticated USING (active=true);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.riwaq_celebrations TO authenticated;

-- تأمين أعمدة تصنيف الامتحانات والكويزات دون إعادة إنشاء schedule_events.
ALTER TABLE public.schedule_events
  ADD COLUMN IF NOT EXISTS exam_plan_id uuid,
  ADD COLUMN IF NOT EXISTS exam_plan_type text NOT NULL DEFAULT 'general',
  ADD COLUMN IF NOT EXISTS exam_kind text NOT NULL DEFAULT 'exam';
ALTER TABLE public.schedule_events DROP CONSTRAINT IF EXISTS riwaq_v102_exam_plan_type_check;
ALTER TABLE public.schedule_events ADD CONSTRAINT riwaq_v102_exam_plan_type_check CHECK (exam_plan_type IN ('general','practical','theoretical','midterm','quiz','daily','other'));
ALTER TABLE public.schedule_events DROP CONSTRAINT IF EXISTS schedule_events_exam_kind_check;
ALTER TABLE public.schedule_events ADD CONSTRAINT schedule_events_exam_kind_check CHECK (exam_kind IN ('exam','quiz','off'));
UPDATE public.schedule_events SET exam_kind=CASE WHEN title='OFF' THEN 'off' WHEN exam_plan_type='quiz' THEN 'quiz' ELSE COALESCE(exam_kind,'exam') END WHERE event_type='exam';
CREATE INDEX IF NOT EXISTS riwaq_v102_exam_plan_type_idx ON public.schedule_events(exam_plan_type,exam_plan_id) WHERE event_type='exam';
CREATE INDEX IF NOT EXISTS riwaq107_exam_kind_idx ON public.schedule_events(exam_kind,event_at) WHERE event_type='exam';

COMMIT;
