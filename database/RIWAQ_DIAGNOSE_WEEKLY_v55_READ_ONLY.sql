-- Riwaq v55 READ-ONLY diagnostic. No INSERT / UPDATE / DELETE / DROP.
-- Run on a test copy (or inspect results as owner). Do not publish results with personal data.

-- 1. Count weekly timetable rows per original group and academic scope.
SELECT
  coalesce(w.group_code, '(empty)') AS group_code,
  w.academic_group_id,
  w.academic_department_id,
  w.academic_stage_id,
  w.study_shift,
  count(*) AS number_of_slots,
  count(*) FILTER (WHERE w.is_visible = true) AS visible_slots,
  min(w.updated_at) AS oldest_update,
  max(w.updated_at) AS newest_update
FROM public.weekly_schedule_slots AS w
GROUP BY w.group_code, w.academic_group_id, w.academic_department_id,
         w.academic_stage_id, w.study_shift
ORDER BY group_code, w.academic_department_id, w.academic_stage_id, w.study_shift;

-- 2. Show the scope in which the academic groups themselves are registered.
SELECT g.code AS group_code, g.id AS group_id, g.active AS group_active,
       g.shift, g.stage_id, s.name AS stage_name,
       s.department_id, d.name AS department_name
FROM public.academic_groups g
LEFT JOIN public.academic_stages s ON s.id = g.stage_id
LEFT JOIN public.academic_departments d ON d.id = s.department_id
ORDER BY d.name, s.name, g.shift, g.code;

-- 3. Detect rows whose academic identifiers are missing or inconsistent.
SELECT w.id, w.group_code, w.academic_group_id, w.academic_department_id,
       w.academic_stage_id, w.study_shift, w.day_of_week, w.slot_order,
       CASE
         WHEN w.academic_group_id IS NULL THEN 'Missing academic_group_id'
         WHEN g.id IS NULL THEN 'Unknown academic_group_id'
         WHEN w.academic_department_id IS NULL OR w.academic_stage_id IS NULL
              OR w.study_shift IS NULL THEN 'Missing scope fields'
         WHEN g.stage_id IS DISTINCT FROM w.academic_stage_id THEN 'Stage mismatch'
         WHEN g.shift IS DISTINCT FROM w.study_shift THEN 'Shift mismatch'
         WHEN g.code IS DISTINCT FROM w.group_code THEN 'Group code mismatch'
         WHEN s.department_id IS DISTINCT FROM w.academic_department_id
              THEN 'Department mismatch'
         ELSE 'OK'
       END AS diagnostic
FROM public.weekly_schedule_slots w
LEFT JOIN public.academic_groups g ON g.id=w.academic_group_id
LEFT JOIN public.academic_stages s ON s.id=g.stage_id
WHERE w.academic_group_id IS NULL OR g.id IS NULL
   OR w.academic_department_id IS NULL OR w.academic_stage_id IS NULL
   OR w.study_shift IS NULL OR g.stage_id IS DISTINCT FROM w.academic_stage_id
   OR g.shift IS DISTINCT FROM w.study_shift
   OR g.code IS DISTINCT FROM w.group_code
   OR s.department_id IS DISTINCT FROM w.academic_department_id
ORDER BY w.group_code, w.day_of_week, w.slot_order;

-- 4. RLS policy listing for sensitive tables; manual review required.
SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname='public'
AND tablename IN ('weekly_schedule_slots','subjects','notes','courses',
                  'riwaq_delegations','riwaq_notifications','riwaq_posts',
                  'riwaq_overlays','profiles')
ORDER BY tablename, cmd, policyname;
