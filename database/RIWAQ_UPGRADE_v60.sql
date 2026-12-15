-- Riwaq v60. Polls and phone dispatches. Apply after v59.
BEGIN;
SET LOCAL lock_timeout = '15s';

ALTER TABLE public.riwaq_notifications ADD COLUMN IF NOT EXISTS poll_question text;
ALTER TABLE public.riwaq_notifications ADD COLUMN IF NOT EXISTS poll_options text[];
ALTER TABLE public.riwaq_posts ADD COLUMN IF NOT EXISTS poll_question text;
ALTER TABLE public.riwaq_posts ADD COLUMN IF NOT EXISTS poll_options text[];

-- Individual ballots stay private. Only the RPCs below can read or write them.
CREATE TABLE IF NOT EXISTS public.riwaq_poll_votes (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    notification_id uuid REFERENCES public.riwaq_notifications(id) ON DELETE CASCADE,
    event_id uuid REFERENCES public.riwaq_posts(id) ON DELETE CASCADE,
    voter uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    choice smallint NOT NULL CHECK (choice BETWEEN 1 AND 6),
    CHECK (num_nonnulls(notification_id,event_id) = 1)
);
CREATE UNIQUE INDEX IF NOT EXISTS riwaq60_notice_vote
ON public.riwaq_poll_votes(notification_id,voter) WHERE notification_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS riwaq60_event_vote
ON public.riwaq_poll_votes(event_id,voter) WHERE event_id IS NOT NULL;
ALTER TABLE public.riwaq_poll_votes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.riwaq_poll_votes FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.riwaq_validate_poll_v60()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    IF NEW.poll_question IS NOT NULL OR NEW.poll_options IS NOT NULL THEN
        IF TG_TABLE_NAME = 'riwaq_posts' AND NEW.kind <> 'event' THEN
            RAISE EXCEPTION 'الاستفتاء متاح في الأحداث والإشعارات.';
        END IF;
        IF NEW.poll_question IS NULL OR char_length(btrim(NEW.poll_question)) NOT BETWEEN 3 AND 240
            OR NEW.poll_options IS NULL OR array_ndims(NEW.poll_options) IS DISTINCT FROM 1
            OR array_lower(NEW.poll_options,1) IS DISTINCT FROM 1
            OR cardinality(NEW.poll_options) NOT BETWEEN 2 AND 6
            OR EXISTS (SELECT 1 FROM unnest(NEW.poll_options) AS option
                WHERE option IS NULL OR char_length(btrim(option)) NOT BETWEEN 1 AND 80)
            OR (SELECT count(DISTINCT lower(btrim(option))) FROM unnest(NEW.poll_options) AS option)
                <> cardinality(NEW.poll_options)
        THEN RAISE EXCEPTION 'أدخل سؤالًا وخيارين إلى ستة خيارات مختلفة.' USING ERRCODE = '22023'; END IF;
        NEW.poll_question := btrim(NEW.poll_question);
        NEW.poll_options := ARRAY(SELECT btrim(option) FROM unnest(NEW.poll_options) AS option);
    END IF;

    IF TG_OP = 'UPDATE' AND (NEW.poll_question,NEW.poll_options) IS DISTINCT FROM (OLD.poll_question,OLD.poll_options)
        AND EXISTS (SELECT 1 FROM public.riwaq_poll_votes v
            WHERE (TG_TABLE_NAME = 'riwaq_posts' AND v.event_id = OLD.id)
               OR (TG_TABLE_NAME = 'riwaq_notifications' AND v.notification_id = OLD.id))
    THEN RAISE EXCEPTION 'بدأ التصويت. يمكن تعديل المنشور، ويجب إبقاء السؤال وخياراته كما هي.'; END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS riwaq60_poll_validation ON public.riwaq_posts;
CREATE TRIGGER riwaq60_poll_validation BEFORE INSERT OR UPDATE ON public.riwaq_posts
FOR EACH ROW EXECUTE FUNCTION public.riwaq_validate_poll_v60();
DROP TRIGGER IF EXISTS riwaq60_poll_validation ON public.riwaq_notifications;
CREATE TRIGGER riwaq60_poll_validation BEFORE INSERT OR UPDATE ON public.riwaq_notifications
FOR EACH ROW EXECUTE FUNCTION public.riwaq_validate_poll_v60();

-- Audience is always evaluated from the saved publication and the authenticated study profile.
CREATE OR REPLACE FUNCTION public.riwaq_poll_v60(p_source text, p_id uuid, p_choice integer DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    account uuid := auth.uid();
    item record;
    selected integer;
    totals jsonb;
    is_owner boolean;
    eligible boolean;
BEGIN
    IF account IS NULL THEN RAISE EXCEPTION 'سجّل الدخول للتصويت.' USING ERRCODE = '42501'; END IF;
    is_owner := public.riwaq_is_owner();
    IF p_source = 'notification' THEN
        SELECT * INTO item FROM public.riwaq_notifications WHERE id = p_id FOR UPDATE;
    ELSIF p_source = 'event' THEN
        SELECT * INTO item FROM public.riwaq_posts WHERE id = p_id AND kind = 'event' FOR UPDATE;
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
            ON CONFLICT (notification_id,voter) WHERE notification_id IS NOT NULL DO UPDATE SET choice = excluded.choice;
        ELSE
            INSERT INTO public.riwaq_poll_votes(event_id,voter,choice) VALUES(p_id,account,p_choice)
            ON CONFLICT (event_id,voter) WHERE event_id IS NOT NULL DO UPDATE SET choice = excluded.choice;
        END IF;
    END IF;

    SELECT v.choice INTO selected FROM public.riwaq_poll_votes v WHERE v.voter = account
      AND ((p_source = 'notification' AND v.notification_id = p_id) OR (p_source = 'event' AND v.event_id = p_id));
    IF selected IS NOT NULL OR is_owner THEN
        SELECT jsonb_agg(coalesce(result.total,0) ORDER BY opts.choice)
          INTO totals
          FROM generate_subscripts(item.poll_options,1) AS opts(choice)
          LEFT JOIN (
              SELECT v.choice,count(*) AS total FROM public.riwaq_poll_votes v
              WHERE (p_source = 'notification' AND v.notification_id = p_id) OR (p_source = 'event' AND v.event_id = p_id)
              GROUP BY v.choice
          ) AS result USING (choice);
    END IF;
    RETURN jsonb_build_object('choice',selected,'totals',totals);
END;
$$;
REVOKE ALL ON FUNCTION public.riwaq_poll_v60(text,uuid,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.riwaq_poll_v60(text,uuid,integer) TO authenticated;

-- The Edge Function claims a publication once before dispatch to avoid duplicate sends.
CREATE TABLE IF NOT EXISTS public.riwaq_phone_dispatches (
    source text NOT NULL CHECK (source IN ('notification','event','overlay')),
    publication_id uuid NOT NULL,
    started_at timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz,
    sent integer NOT NULL DEFAULT 0 CHECK (sent >= 0),
    failed integer NOT NULL DEFAULT 0 CHECK (failed >= 0),
    PRIMARY KEY(source,publication_id)
);
ALTER TABLE public.riwaq_phone_dispatches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.riwaq_phone_dispatches FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.riwaq_phone_dispatches TO service_role;

CREATE OR REPLACE FUNCTION public.riwaq_phone_publication_v60(p_source text, p_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    item jsonb;
    iraq_today date := (now() AT TIME ZONE 'Asia/Baghdad')::date;
BEGIN
    IF p_source = 'notification' THEN
        SELECT to_jsonb(n) INTO item FROM public.riwaq_notifications n WHERE n.id = p_id AND n.published
        AND (n.publish_at IS NULL OR n.publish_at <= now()) AND (n.expires_at IS NULL OR n.expires_at > now());
    ELSIF p_source = 'event' THEN
        SELECT to_jsonb(p) INTO item FROM public.riwaq_posts p WHERE p.id = p_id AND p.kind = 'event' AND p.published
        AND (p.publish_at IS NULL OR p.publish_at <= now()) AND (p.expires_at IS NULL OR p.expires_at > now());
    ELSIF p_source = 'overlay' THEN
        SELECT to_jsonb(o) || '{"kind":"announcement"}'::jsonb INTO item FROM public.riwaq_overlays o
        WHERE o.id = p_id AND o.active AND (o.starts_on IS NULL OR o.starts_on <= iraq_today)
        AND (o.ends_on IS NULL OR o.ends_on >= iraq_today);
    END IF;
    RETURN item;
END;
$$;
REVOKE ALL ON FUNCTION public.riwaq_phone_publication_v60(text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.riwaq_phone_publication_v60(text,uuid) TO service_role;

COMMIT;
