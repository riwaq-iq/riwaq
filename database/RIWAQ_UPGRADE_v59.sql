-- Riwaq v59. Apply after v58. Existing permissions and academic scopes are retained.
BEGIN;
SET LOCAL lock_timeout = '15s';

CREATE OR REPLACE FUNCTION public.riwaq_save_delegations_v59(
    p_user uuid, p_rules jsonb, p_title text DEFAULT NULL, p_previous_title text DEFAULT NULL
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    item record;
    current_title text;
    original public.riwaq_delegations;
    proposed public.riwaq_delegations;
    count_saved integer := 0;
BEGIN
    IF NOT public.riwaq_is_owner() THEN
        RAISE EXCEPTION 'إدارة الصلاحيات متاحة للمالك فقط.' USING ERRCODE = '42501';
    END IF;
    IF p_user IS NULL OR EXISTS (SELECT 1 FROM public.riwaq_site_owner WHERE user_id = p_user) THEN
        RAISE EXCEPTION 'اختر حسابًا غير حساب المالك.';
    END IF;
    IF p_rules IS NULL OR jsonb_typeof(p_rules) <> 'array' THEN
        RAISE EXCEPTION 'بيانات الصلاحيات غير صالحة.';
    END IF;
    IF jsonb_array_length(p_rules) NOT BETWEEN 1 AND 12 THEN
        RAISE EXCEPTION 'اختر قسمًا إداريًا واحدًا على الأقل.';
    END IF;
    IF EXISTS (
        SELECT 1 FROM jsonb_to_recordset(p_rules) AS r(rule jsonb)
        GROUP BY rule->>'permission' HAVING count(*) > 1
    ) THEN
        RAISE EXCEPTION 'أُدرج القسم الإداري نفسه أكثر من مرة.';
    END IF;

    -- Use the same lock order as the existing single-grant and demotion operations.
    LOCK TABLE public.riwaq_delegations IN SHARE ROW EXCLUSIVE MODE;
    SELECT job_title INTO current_title FROM public.profiles WHERE id = p_user FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'الحساب غير موجود.'; END IF;
    IF p_title IS NOT NULL AND current_title IS DISTINCT FROM p_previous_title THEN
        RAISE EXCEPTION 'تغيّرت تسمية المشرف. افتح النموذج مرة أخرى.' USING ERRCODE = '40001';
    END IF;

    FOR item IN SELECT * FROM jsonb_to_recordset(p_rules) AS r(id uuid, expected jsonb, rule jsonb) LOOP
        proposed := jsonb_populate_record(NULL::public.riwaq_delegations, item.rule);
        IF item.id IS NOT NULL THEN
            SELECT * INTO original FROM public.riwaq_delegations d WHERE d.id = item.id AND d.user_id = p_user;
            IF NOT FOUND OR (to_jsonb(original) - 'created_at') IS DISTINCT FROM (item.expected - 'created_at') THEN
                RAISE EXCEPTION 'تغيّرت الصلاحيات. حدّث الصفحة ثم أعد التعديل.' USING ERRCODE = '40001';
            END IF;
            IF proposed.permission IS DISTINCT FROM original.permission THEN
                RAISE EXCEPTION 'القسم الإداري لا يطابق الصلاحية الأصلية.';
            END IF;
        END IF;

        IF (item.id IS NULL OR
            ROW(proposed.university_id,proposed.department_id,proposed.stage_id,proposed.shift,proposed.group_code)
            IS DISTINCT FROM
            ROW(original.university_id,original.department_id,original.stage_id,original.shift,original.group_code)
        ) AND EXISTS (
            SELECT 1 FROM public.riwaq_delegations d
            WHERE d.user_id = p_user AND d.permission = proposed.permission
            AND d.id IS DISTINCT FROM item.id
            AND d.university_id IS NOT DISTINCT FROM proposed.university_id
            AND d.department_id IS NOT DISTINCT FROM proposed.department_id
            AND d.stage_id IS NOT DISTINCT FROM proposed.stage_id
            AND d.shift IS NOT DISTINCT FROM proposed.shift
            AND d.group_code IS NOT DISTINCT FROM proposed.group_code
        ) THEN
            RAISE EXCEPTION 'توجد صلاحية محفوظة لهذا القسم الإداري في هذا النطاق. افتح تعديل الصلاحيات الحالية.';
        END IF;

        PERFORM public.riwaq_save_delegation_v57(
            item.id, item.rule || jsonb_build_object('user_id',p_user), coalesce(p_title,current_title)
        );
        count_saved := count_saved + 1;
    END LOOP;
    RETURN count_saved;
END;
$$;
REVOKE ALL ON FUNCTION public.riwaq_save_delegations_v59(uuid,jsonb,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.riwaq_save_delegations_v59(uuid,jsonb,text,text) TO authenticated;

COMMIT;
