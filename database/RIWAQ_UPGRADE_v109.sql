-- رِواق v109: جداول امتحانات مستقلة قابلة للإنشاء الفارغ + تخصيص الاحتفالات.
-- ترقية تراكمية؛ لا تحذف أحداث الامتحانات أو قوالب الاحتفالات الموجودة.
BEGIN;

-- تأمين بنية جدول المناسبات حتى لو لم تكن ترقية v105 مطبقة سابقاً.
CREATE TABLE IF NOT EXISTS public.riwaq_celebrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trigger_type text NOT NULL DEFAULT 'birthday',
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
ALTER TABLE public.riwaq_celebrations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS riwaq_celebrations_owner_all ON public.riwaq_celebrations;
CREATE POLICY riwaq_celebrations_owner_all ON public.riwaq_celebrations FOR ALL TO authenticated
USING (public.riwaq_is_owner()) WITH CHECK (public.riwaq_is_owner());
DROP POLICY IF EXISTS riwaq_celebrations_student_read ON public.riwaq_celebrations;
CREATE POLICY riwaq_celebrations_student_read ON public.riwaq_celebrations FOR SELECT TO authenticated USING (active=true);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.riwaq_celebrations TO authenticated;

-- تأمين أعمدة الأحداث التي يقرأها تطبيق الطالب.
ALTER TABLE public.schedule_events
  ADD COLUMN IF NOT EXISTS exam_plan_id uuid,
  ADD COLUMN IF NOT EXISTS exam_plan_type text NOT NULL DEFAULT 'general',
  ADD COLUMN IF NOT EXISTS exam_kind text NOT NULL DEFAULT 'exam';
ALTER TABLE public.schedule_events DROP CONSTRAINT IF EXISTS riwaq_v102_exam_plan_type_check;
ALTER TABLE public.schedule_events ADD CONSTRAINT riwaq_v102_exam_plan_type_check CHECK (exam_plan_type IN ('general','practical','theoretical','midterm','quiz','daily','other'));
ALTER TABLE public.schedule_events DROP CONSTRAINT IF EXISTS schedule_events_exam_kind_check;
ALTER TABLE public.schedule_events ADD CONSTRAINT schedule_events_exam_kind_check CHECK (exam_kind IN ('exam','quiz','off'));
CREATE INDEX IF NOT EXISTS riwaq_exam_events_plan_idx ON public.schedule_events(exam_plan_id,event_at) WHERE event_type='exam';

CREATE TABLE IF NOT EXISTS public.riwaq_exam_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL DEFAULT '',
  plan_type text NOT NULL DEFAULT 'general',
  course_id smallint REFERENCES public.courses(id) ON DELETE SET NULL,
  group_mode text NOT NULL DEFAULT 'all',
  group_codes text[] NOT NULL DEFAULT ARRAY[]::text[],
  university_id uuid,
  academic_department_id uuid,
  academic_stage_id uuid,
  study_shift text,
  status text NOT NULL DEFAULT 'draft',
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT riwaq_exam_plans_type_check CHECK (plan_type IN ('general','theoretical','practical','midterm','quiz','daily','other')),
  CONSTRAINT riwaq_exam_plans_group_mode_check CHECK (group_mode IN ('all','selected')),
  CONSTRAINT riwaq_exam_plans_status_check CHECK (status IN ('draft','published')),
  CONSTRAINT riwaq_exam_plans_title_length CHECK (char_length(title) <= 100)
);

ALTER TABLE public.riwaq_exam_plans ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS riwaq_exam_plans_read ON public.riwaq_exam_plans;
CREATE POLICY riwaq_exam_plans_read ON public.riwaq_exam_plans FOR SELECT TO authenticated
USING (public.riwaq_can('exams', university_id, academic_department_id, academic_stage_id, study_shift, NULL));
DROP POLICY IF EXISTS riwaq_exam_plans_insert ON public.riwaq_exam_plans;
CREATE POLICY riwaq_exam_plans_insert ON public.riwaq_exam_plans FOR INSERT TO authenticated
WITH CHECK (public.riwaq_can_action('exams','create', university_id, academic_department_id, academic_stage_id, study_shift, NULL));
DROP POLICY IF EXISTS riwaq_exam_plans_update ON public.riwaq_exam_plans;
CREATE POLICY riwaq_exam_plans_update ON public.riwaq_exam_plans FOR UPDATE TO authenticated
USING (public.riwaq_can_action('exams','update', university_id, academic_department_id, academic_stage_id, study_shift, NULL))
WITH CHECK (public.riwaq_can_action('exams','update', university_id, academic_department_id, academic_stage_id, study_shift, NULL));
DROP POLICY IF EXISTS riwaq_exam_plans_delete ON public.riwaq_exam_plans;
CREATE POLICY riwaq_exam_plans_delete ON public.riwaq_exam_plans FOR DELETE TO authenticated
USING (public.riwaq_can_action('exams','delete', university_id, academic_department_id, academic_stage_id, study_shift, NULL));
GRANT SELECT, INSERT, UPDATE, DELETE ON public.riwaq_exam_plans TO authenticated;
CREATE INDEX IF NOT EXISTS riwaq_exam_plans_scope_idx ON public.riwaq_exam_plans(university_id, academic_department_id, academic_stage_id, study_shift, created_at DESC);

-- ترحيل رؤوس الجداول القديمة من أحداثها؛ تبقى المواعيد الأصلية كما هي.
INSERT INTO public.riwaq_exam_plans
  (id,title,plan_type,group_mode,group_codes,university_id,academic_department_id,academic_stage_id,study_shift,status,created_at,updated_at)
SELECT DISTINCT ON (e.exam_plan_id)
  e.exam_plan_id,
  COALESCE(NULLIF(e.title,''), 'جدول امتحانات'),
  COALESCE(e.exam_plan_type,'general'),
  'all', ARRAY[]::text[],
  e.university_id,e.academic_department_id,e.academic_stage_id,e.study_shift,
  CASE WHEN bool_or(e.is_visible) OVER (PARTITION BY e.exam_plan_id) THEN 'published' ELSE 'draft' END,
  e.created_at, now()
FROM public.schedule_events e
WHERE e.event_type='exam' AND e.exam_plan_id IS NOT NULL
ORDER BY e.exam_plan_id,e.created_at
ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.riwaq_celebrations
  ADD COLUMN IF NOT EXISTS target_user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS target_username text,
  ADD COLUMN IF NOT EXISTS display_frequency text NOT NULL DEFAULT 'once_daily';
ALTER TABLE public.riwaq_celebrations DROP CONSTRAINT IF EXISTS riwaq_celebrations_frequency_check;
ALTER TABLE public.riwaq_celebrations ADD CONSTRAINT riwaq_celebrations_frequency_check
  CHECK (display_frequency IN ('once_daily','all_day','every_visit'));
CREATE INDEX IF NOT EXISTS riwaq_celebrations_target_idx ON public.riwaq_celebrations(target_user_id,active);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.riwaq_celebrations TO authenticated;

COMMIT;
