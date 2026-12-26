-- رِواق v107: نوع الموعد لكل صف امتحان (امتحان / كويز / إيقاف)
-- نفّذ هذا الملف مرة واحدة بعد أخذ نسخة احتياطية من قاعدة البيانات.
BEGIN;
ALTER TABLE public.schedule_events
  ADD COLUMN IF NOT EXISTS exam_kind text NOT NULL DEFAULT 'exam';
ALTER TABLE public.schedule_events
  DROP CONSTRAINT IF EXISTS schedule_events_exam_kind_check;
ALTER TABLE public.schedule_events
  ADD CONSTRAINT schedule_events_exam_kind_check
  CHECK (exam_kind IN ('exam','quiz','off'));
UPDATE public.schedule_events
SET exam_kind = CASE WHEN title = 'OFF' THEN 'off'
                     WHEN exam_plan_type = 'quiz' THEN 'quiz'
                     ELSE COALESCE(exam_kind,'exam') END
WHERE event_type = 'exam';
CREATE INDEX IF NOT EXISTS riwaq107_exam_kind_idx
  ON public.schedule_events(exam_kind, event_at) WHERE event_type = 'exam';
COMMIT;
