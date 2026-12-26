-- رِواق v104: رقم الهاتف الإلزامي في نموذج التواصل. ترقية تراكمية غير مدمرة.
BEGIN;

ALTER TABLE public.riwaq_contact_messages
  ADD COLUMN IF NOT EXISTS phone text;

-- Mark event posts as seasonal / celebratory content without changing existing events.
ALTER TABLE public.riwaq_posts
  ADD COLUMN IF NOT EXISTS is_celebration boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS riwaq104_celebrations_live_idx
  ON public.riwaq_posts(published, publish_at, expires_at)
  WHERE kind = 'event' AND is_celebration = true;

-- الرسائل السابقة تبقى محفوظة؛ لا يمكن استنتاج أرقامها بأثر رجعي.
UPDATE public.riwaq_contact_messages SET phone = '' WHERE phone IS NULL;
ALTER TABLE public.riwaq_contact_messages
  ALTER COLUMN phone SET DEFAULT '',
  ALTER COLUMN phone SET NOT NULL;

ALTER TABLE public.riwaq_contact_messages
  DROP CONSTRAINT IF EXISTS riwaq104_contact_phone_check;
ALTER TABLE public.riwaq_contact_messages
  ADD CONSTRAINT riwaq104_contact_phone_check
  CHECK (phone = '' OR phone ~ '^\+[0-9][0-9[:space:]().-]{7,19}$');


-- Automated, audience-scoped notices for published posts and study-center content.
ALTER TABLE public.riwaq_notifications
  ADD COLUMN IF NOT EXISTS source_post_id uuid REFERENCES public.riwaq_posts(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS study_content_id uuid REFERENCES public.riwaq_study_content(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS subject_notice_id uuid REFERENCES public.subjects(id) ON DELETE CASCADE;
CREATE UNIQUE INDEX IF NOT EXISTS riwaq104_notice_source_post_once
  ON public.riwaq_notifications(source_post_id) WHERE source_post_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS riwaq104_notice_study_content_once
  ON public.riwaq_notifications(study_content_id) WHERE study_content_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS riwaq104_notice_subject_once
  ON public.riwaq_notifications(subject_notice_id) WHERE subject_notice_id IS NOT NULL;


CREATE OR REPLACE FUNCTION public.riwaq_auto_subject_notice_v104()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM public.riwaq_notifications WHERE subject_notice_id = OLD.id;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.is_visible AND NEW.is_visible
     AND row(OLD.name, OLD.description, OLD.university_id, OLD.academic_department_id, OLD.academic_stage_id, OLD.study_shift, OLD.group_code)
         IS NOT DISTINCT FROM
         row(NEW.name, NEW.description, NEW.university_id, NEW.academic_department_id, NEW.academic_stage_id, NEW.study_shift, NEW.group_code) THEN
    RETURN NEW;
  END IF;
  DELETE FROM public.riwaq_notifications WHERE subject_notice_id = NEW.id;
  IF NEW.is_visible THEN
    INSERT INTO public.riwaq_notifications(
      title, body, kind, kind_label, university_id, department_id,
      stage_id, shift, group_code, published, publish_at,
      study_subject_id, subject_notice_id, schedule_change
    ) VALUES (
      'مادة دراسية جديدة: ' || NEW.name, coalesce(NEW.description, ''),
      'notice', 'مادة دراسية', NEW.university_id,
      NEW.academic_department_id, NEW.academic_stage_id,
      NEW.study_shift, NEW.group_code, true, now(), NEW.id, NEW.id, true
    );
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.riwaq_auto_subject_notice_v104() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS riwaq104_auto_subject_notice ON public.subjects;
CREATE TRIGGER riwaq104_auto_subject_notice
AFTER INSERT OR UPDATE OR DELETE ON public.subjects
FOR EACH ROW EXECUTE FUNCTION public.riwaq_auto_subject_notice_v104();

CREATE OR REPLACE FUNCTION public.riwaq_auto_post_notice_v104()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE label text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM public.riwaq_notifications WHERE source_post_id = OLD.id;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.published AND NEW.published
     AND row(OLD.kind, OLD.publish_at, OLD.expires_at, OLD.university_id, OLD.department_id, OLD.stage_id, OLD.shift, OLD.group_code, OLD.subject_id, OLD.is_celebration)
         IS NOT DISTINCT FROM
         row(NEW.kind, NEW.publish_at, NEW.expires_at, NEW.university_id, NEW.department_id, NEW.stage_id, NEW.shift, NEW.group_code, NEW.subject_id, NEW.is_celebration) THEN
    RETURN NEW;
  END IF;
  DELETE FROM public.riwaq_notifications WHERE source_post_id = NEW.id;
  IF NEW.published AND (NEW.expires_at IS NULL OR NEW.expires_at > now()) THEN
    label := CASE
      WHEN coalesce(NEW.is_celebration, false) THEN 'مناسبة وتهنئة'
      WHEN NEW.kind = 'resource' THEN 'مصدر دراسي'
      WHEN NEW.kind = 'old_exam' THEN 'أسئلة سابقة'
      WHEN NEW.kind = 'exam_alert' THEN 'تنبيه امتحان'
      WHEN NEW.kind = 'event' THEN 'حدث'
      ELSE 'إعلان'
    END;
    INSERT INTO public.riwaq_notifications(
      title, body, kind, kind_label, image_url, file_url, link_url, link_label,
      university_id, department_id, stage_id, shift, group_code,
      published, publish_at, expires_at, source_post_id, study_subject_id,
      schedule_change
    ) VALUES (
      NEW.title, NEW.body, 'notice', label, NEW.image_url, NEW.file_url,
      NEW.link_url, NEW.link_label, NEW.university_id, NEW.department_id,
      NEW.stage_id, NEW.shift, NEW.group_code, true,
      coalesce(NEW.publish_at, now()), NEW.expires_at, NEW.id, NEW.subject_id,
      true
    );
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.riwaq_auto_post_notice_v104() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS riwaq104_auto_post_notice ON public.riwaq_posts;
CREATE TRIGGER riwaq104_auto_post_notice
AFTER INSERT OR UPDATE OR DELETE ON public.riwaq_posts
FOR EACH ROW EXECUTE FUNCTION public.riwaq_auto_post_notice_v104();

CREATE OR REPLACE FUNCTION public.riwaq_auto_study_content_notice_v104()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE label text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM public.riwaq_notifications WHERE study_content_id = OLD.id;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.status = 'published' AND NEW.status = 'published'
     AND row(OLD.kind, OLD.university_id, OLD.department_id, OLD.stage_id, OLD.shift, OLD.group_code, OLD.subject_id, OLD.note_id, OLD.starts_at)
         IS NOT DISTINCT FROM
         row(NEW.kind, NEW.university_id, NEW.department_id, NEW.stage_id, NEW.shift, NEW.group_code, NEW.subject_id, NEW.note_id, NEW.starts_at) THEN
    RETURN NEW;
  END IF;
  DELETE FROM public.riwaq_notifications WHERE study_content_id = NEW.id;
  -- Notes already receive their own notification from riwaq_note_notice_v68.
  IF NEW.status = 'published' AND NEW.kind <> 'file' THEN
    label := CASE NEW.kind
      WHEN 'summary' THEN 'ملخص دراسي'
      WHEN 'qa' THEN 'أسئلة وأجوبة'
      WHEN 'quiz' THEN 'اختبار'
      WHEN 'paper' THEN 'أسئلة سابقة'
      WHEN 'term' THEN 'محتوى الفصل'
      WHEN 'session' THEN 'جلسة دراسية'
      WHEN 'chapter' THEN 'محتوى دراسي'
      WHEN 'missing' THEN 'طلب دراسي'
      WHEN 'quality' THEN 'تنبيه دراسي'
      WHEN 'resource' THEN 'مصدر دراسي'
      ELSE 'محتوى دراسي'
    END;
    INSERT INTO public.riwaq_notifications(
      title, body, kind, kind_label, link_url, link_label,
      university_id, department_id, stage_id, shift, group_code,
      published, publish_at, study_subject_id, study_content_id, schedule_change
    ) VALUES (
      NEW.title, NEW.body, 'notice', label, NEW.url, 'فتح المحتوى',
      NEW.university_id, NEW.department_id, NEW.stage_id, NEW.shift,
      NEW.group_code, true, coalesce(NEW.starts_at, now()),
      NEW.subject_id, NEW.id, true
    );
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.riwaq_auto_study_content_notice_v104() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS riwaq104_auto_study_content_notice ON public.riwaq_study_content;
CREATE TRIGGER riwaq104_auto_study_content_notice
AFTER INSERT OR UPDATE OR DELETE ON public.riwaq_study_content
FOR EACH ROW EXECUTE FUNCTION public.riwaq_auto_study_content_notice_v104();

COMMENT ON COLUMN public.riwaq_contact_messages.phone IS
  'رقم هاتف صاحب رسالة التواصل؛ الرسائل القديمة قد تحتوي قيمة فارغة.';

COMMIT;
