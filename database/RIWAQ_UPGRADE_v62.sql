-- Riwaq v62. The owner can see the names behind each poll option.
BEGIN;
SET LOCAL lock_timeout = '15s';

CREATE OR REPLACE FUNCTION public.riwaq_poll_voters_v62(
    p_source text, p_id uuid, p_choice integer, p_after bigint DEFAULT 0
)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    options text[];
    page jsonb;
BEGIN
    IF auth.uid() IS NULL OR NOT public.riwaq_is_owner() THEN
        RAISE EXCEPTION 'عرض أسماء المصوّتين متاح لمالك رِواق فقط.' USING ERRCODE = '42501';
    END IF;

    IF p_source = 'notification' THEN
        SELECT n.poll_options INTO options FROM public.riwaq_notifications n WHERE n.id = p_id;
    ELSIF p_source = 'event' THEN
        SELECT p.poll_options INTO options FROM public.riwaq_posts p
        WHERE p.id = p_id AND p.kind = 'event';
    ELSE
        RAISE EXCEPTION 'نوع الاستفتاء غير صالح.' USING ERRCODE = '22023';
    END IF;

    IF options IS NULL OR p_choice IS NULL OR p_choice NOT BETWEEN 1 AND cardinality(options)
        OR p_after IS NULL OR p_after < 0 THEN
        RAISE EXCEPTION 'خيار الاستفتاء أو صفحة النتائج غير صالحة.' USING ERRCODE = '22023';
    END IF;

    WITH matches AS (
        SELECT v.id, v.voter
        FROM public.riwaq_poll_votes v
        WHERE v.id > p_after AND v.choice = p_choice
          AND ((p_source = 'notification' AND v.notification_id = p_id)
               OR (p_source = 'event' AND v.event_id = p_id))
        ORDER BY v.id
        LIMIT 51
    ), visible AS (
        SELECT m.id, coalesce(
            nullif(btrim(p.display_name), ''),
            nullif(btrim(u.raw_user_meta_data ->> 'display_name'), ''),
            'طالب بلا اسم'
        ) AS display_name
        FROM (SELECT * FROM matches ORDER BY id LIMIT 50) m
        LEFT JOIN public.profiles p ON p.id = m.voter
        LEFT JOIN auth.users u ON u.id = m.voter
    )
    SELECT jsonb_build_object(
        'names', coalesce(jsonb_agg(display_name ORDER BY id), '[]'::jsonb),
        'next_after', CASE WHEN (SELECT count(*) FROM matches) > 50 THEN max(id)::text END
    ) INTO page FROM visible;

    RETURN page;
END;
$$;

REVOKE ALL ON FUNCTION public.riwaq_poll_voters_v62(text,uuid,integer,bigint)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.riwaq_poll_voters_v62(text,uuid,integer,bigint)
TO authenticated;

COMMIT;
