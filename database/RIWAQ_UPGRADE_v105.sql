-- رِواق v105: محرر أعياد الميلاد والاحتفالات + سياسات آمنة
-- نفّذ هذا الملف مرة واحدة بعد أخذ نسخة احتياطية من قاعدة البيانات.

CREATE TABLE IF NOT EXISTS public.riwaq_celebrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trigger_type text NOT NULL CHECK (trigger_type IN ('birthday','seasonal')),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 140),
  body text NOT NULL DEFAULT '' CHECK (char_length(body) <= 2000),
  effect text NOT NULL DEFAULT 'confetti' CHECK (effect IN ('confetti','balloons','stars','fireworks','none')),
  custom_html text NOT NULL DEFAULT '' CHECK (char_length(custom_html) <= 12000),
  media_url text,
  video_url text,
  link_url text,
  link_label text NOT NULL DEFAULT 'عرض التفاصيل',
  starts_at timestamptz,
  ends_at timestamptz,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT riwaq_celebrations_dates_check CHECK (
    (trigger_type = 'birthday' AND starts_at IS NULL AND ends_at IS NULL)
    OR
    (trigger_type = 'seasonal' AND starts_at IS NOT NULL AND ends_at IS NOT NULL AND ends_at > starts_at)
  )
);

CREATE INDEX IF NOT EXISTS riwaq_celebrations_live_idx
  ON public.riwaq_celebrations (trigger_type, active, starts_at, ends_at);

ALTER TABLE public.riwaq_celebrations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS riwaq_celebrations_owner_all ON public.riwaq_celebrations;
CREATE POLICY riwaq_celebrations_owner_all
  ON public.riwaq_celebrations
  FOR ALL TO authenticated
  USING (public.riwaq_is_owner())
  WITH CHECK (public.riwaq_is_owner());

DROP POLICY IF EXISTS riwaq_celebrations_student_read ON public.riwaq_celebrations;
CREATE POLICY riwaq_celebrations_student_read
  ON public.riwaq_celebrations
  FOR SELECT TO authenticated
  USING (active = true);

GRANT SELECT ON public.riwaq_celebrations TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.riwaq_celebrations TO authenticated;

COMMENT ON TABLE public.riwaq_celebrations IS
  'قوالب تهنئة عيد الميلاد والاحتفالات الموسمية في رِواق؛ التحرير لمالك الموقع فقط.';

-- حماية الترقية عند إعادة تشغيل الملف بعد إنشاء الجدول مسبقاً.
ALTER TABLE public.riwaq_celebrations
  ADD COLUMN IF NOT EXISTS custom_html text NOT NULL DEFAULT '';
