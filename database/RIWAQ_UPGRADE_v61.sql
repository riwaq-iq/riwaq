-- Riwaq v61. One immutable vote per account; results depend on the caller's role.
BEGIN;
SET LOCAL lock_timeout = '15s';

-- Keep the existing RPC signature so old clients cannot use it to change votes or read counts.
CREATE OR REPLACE FUNCTION public.riwaq_poll_v60(p_source text, p_id uuid, p_choice integer DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    account uuid := auth.uid();
    item record;
    selected integer;
    counts bigint[];
    vote_count bigint;
    percentages jsonb;
    result jsonb;
    is_owner boolean;
    eligible boolean;
BEGIN
    IF account IS NULL THEN RAISE EXCEPTION 'سجّل الدخول للتصويت.' USING ERRCODE = '42501'; END IF;
    is_owner := public.riwaq_is_owner();
    IF p_source = 'notification' THEN
        SELECT * INTO item FROM public.riwaq_notifications WHERE id = p_id FOR SHARE;
    ELSIF p_source = 'event' THEN
        SELECT * INTO item FROM public.riwaq_posts WHERE id = p_id AND kind = 'event' FOR SHARE;
    ELSE RAISE EXCEPTION 'نوع الاستفتاء غير صالح.' USING ERRCODE = '22023'; END IF;
    IF NOT FOUND OR item.poll_question IS NULL THEN
        RAISE EXCEPTION 'الاستفتاء غير متاح.' USING ERRCODE = '42501';
    END IF;

    eligible := item.published AND (item.publish_at IS NULL OR item.publish_at <= now())
        AND (item.expires_at IS NULL OR item.expires_at > now())
        AND public.riwaq_v56_can_read_notice(item.university_id,item.department_id,item.stage_id,item.shift,item.group_code)
        AND public.riwaq_can_read_room_v57(item.room_id);
    IF NOT eligible AND (NOT is_owner OR p_choice IS NOT NULL) THEN
        RAISE EXCEPTION 'الاستفتاء مغلق أو خارج نطاق حسابك.' USING ERRCODE = '42501';
    END IF;

    IF p_choice IS NOT NULL THEN
        IF p_choice NOT BETWEEN 1 AND cardinality(item.poll_options) THEN
            RAISE EXCEPTION 'اختر إجابة من القائمة.' USING ERRCODE = '22023';
        END IF;
        IF p_source = 'notification' THEN
            INSERT INTO public.riwaq_poll_votes(notification_id,voter,choice) VALUES(p_id,account,p_choice)
            ON CONFLICT (notification_id,voter) WHERE notification_id IS NOT NULL DO NOTHING;
        ELSE
            INSERT INTO public.riwaq_poll_votes(event_id,voter,choice) VALUES(p_id,account,p_choice)
            ON CONFLICT (event_id,voter) WHERE event_id IS NOT NULL DO NOTHING;
        END IF;
    END IF;

    SELECT v.choice INTO selected FROM public.riwaq_poll_votes v WHERE v.voter = account
      AND ((p_source = 'notification' AND v.notification_id = p_id) OR (p_source = 'event' AND v.event_id = p_id));
    IF selected IS NULL AND NOT is_owner THEN
        RETURN jsonb_build_object('voted',false,'percentages',NULL);
    END IF;

    SELECT array_agg(coalesce(tally.total,0) ORDER BY opts.choice),
           coalesce(sum(tally.total),0)
      INTO counts,vote_count
      FROM generate_subscripts(item.poll_options,1) AS opts(choice)
      LEFT JOIN (
          SELECT v.choice,count(*) AS total FROM public.riwaq_poll_votes v
          WHERE (p_source = 'notification' AND v.notification_id = p_id)
             OR (p_source = 'event' AND v.event_id = p_id)
          GROUP BY v.choice
      ) AS tally USING (choice);
    SELECT jsonb_agg(
        coalesce(round(100.0 * count / nullif(vote_count,0),1),0)
        ORDER BY position
    ) INTO percentages FROM unnest(counts) WITH ORDINALITY AS options(count,position);

    result := jsonb_build_object('voted',selected IS NOT NULL,'percentages',percentages);
    IF is_owner THEN
        result := result || jsonb_build_object('totals',counts,'vote_count',vote_count);
    END IF;
    RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.riwaq_poll_v60(text,uuid,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.riwaq_poll_v60(text,uuid,integer) TO authenticated;

COMMIT;
