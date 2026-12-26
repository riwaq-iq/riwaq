-- رِواق v110: خصوصية حقيقية للاحتفالات المخصصة على مستوى Supabase RLS.
-- نفّذ هذا الملف مرة واحدة بعد v109. لا يحذف أي مناسبة أو بيانات مستخدمين.
BEGIN;

DO $$
BEGIN
  IF to_regclass('public.riwaq_celebrations') IS NULL THEN
    RAISE EXCEPTION 'جدول riwaq_celebrations غير موجود. نفّذ ترقيات الاحتفالات السابقة حتى v109 أولاً.';
  END IF;
  IF to_regclass('public.profiles') IS NULL THEN
    RAISE EXCEPTION 'جدول profiles غير موجود؛ لا يمكن تطبيق نطاق الجمهور بأمان.';
  END IF;
  IF to_regclass('public.riwaq_delegations') IS NULL OR to_regclass('riwaq_attendance.assignments') IS NULL THEN
    RAISE EXCEPTION 'جداول صلاحيات المشرفين أو التكليفات التدريسية غير موجودة؛ أكمل ترقيات الهيكل والصلاحيات والحضور قبل v110.';
  END IF;
END $$;


-- تحديد الطالب الحقيقي بعيداً عن حسابات التدريسيين والمشرفين الذين قد يبقى role لديهم student.
CREATE OR REPLACE FUNCTION public.riwaq_v110_is_student_viewer()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.profiles AS p
      WHERE p.id = auth.uid() AND p.role = 'student'
    )
    AND NOT public.riwaq_is_owner()
    AND NOT EXISTS (
      SELECT 1 FROM public.riwaq_delegations AS d
      WHERE d.user_id = auth.uid()
        AND d.enabled = true
        AND (d.expires_at IS NULL OR d.expires_at > now())
        AND (d.can_view OR d.can_create OR d.can_update OR d.can_publish OR d.can_hide OR d.can_delete)
    )
    AND NOT EXISTS (
      SELECT 1 FROM riwaq_attendance.assignments AS a
      WHERE a.teacher_id = auth.uid() AND a.active = true
    );
$$;
REVOKE ALL ON FUNCTION public.riwaq_v110_is_student_viewer() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.riwaq_v110_is_student_viewer() TO authenticated;

-- إزالة سياسة القراءة القديمة التي كانت تسمح لأي مستخدم بقراءة كل المناسبات النشطة.
DROP POLICY IF EXISTS riwaq_celebrations_student_read ON public.riwaq_celebrations;
DROP POLICY IF EXISTS riwaq_celebrations_visible_read ON public.riwaq_celebrations;

-- القاعدة:
-- 1) المناسبة ذات target_user_id لا يقرأها إلا الحساب المستهدف.
-- 2) المناسبة العامة audience=all يقرأها كل مستخدم مسجل.
-- 3) audience=students يقرأها حساب الطالب فقط.
-- 4) سياسة المالك riwaq_celebrations_owner_all تبقى كما هي وتسمح للمالك بالإدارة.
CREATE POLICY riwaq_celebrations_visible_read
ON public.riwaq_celebrations
FOR SELECT
TO authenticated
USING (
  active = true
  AND (
    (target_user_id IS NOT NULL AND target_user_id = auth.uid() AND (audience = 'all' OR (audience = 'students' AND public.riwaq_v110_is_student_viewer())))
    OR
    (
      target_user_id IS NULL
      AND (
        audience = 'all'
        OR (
          audience = 'students' AND public.riwaq_v110_is_student_viewer()
        )
      )
    )
  )
);

-- طبقة تقييد إضافية تمنع أي سياسة SELECT قديمة أخرى من توسيع القراءة بالخطأ.
DROP POLICY IF EXISTS riwaq_celebrations_read_guard ON public.riwaq_celebrations;
CREATE POLICY riwaq_celebrations_read_guard
ON public.riwaq_celebrations
AS RESTRICTIVE
FOR SELECT
TO authenticated
USING (
  public.riwaq_is_owner()
  OR (
    active = true
    AND (
      (target_user_id IS NOT NULL AND target_user_id = auth.uid() AND (audience = 'all' OR (audience = 'students' AND public.riwaq_v110_is_student_viewer())))
      OR (
        target_user_id IS NULL
        AND (
          audience = 'all'
          OR (audience = 'students' AND public.riwaq_v110_is_student_viewer())
        )
      )
    )
  )
);

GRANT SELECT ON public.riwaq_celebrations TO authenticated;
COMMENT ON POLICY riwaq_celebrations_visible_read ON public.riwaq_celebrations IS
'v110: يسمح بقراءة المناسبات العامة حسب الجمهور أو المناسبة المخصصة للحساب المستهدف.';
COMMENT ON POLICY riwaq_celebrations_read_guard ON public.riwaq_celebrations IS
'v110: قيد RLS إضافي يمنع السياسات permissive القديمة من تجاوز خصوصية المناسبات المخصصة.';

COMMIT;
