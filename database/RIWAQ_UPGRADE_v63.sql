-- Riwaq v63. Apply to an existing v62 installation.
BEGIN;
SET LOCAL lock_timeout = '15s';

-- Seed the new type once, preserving subsequent student opt-outs on a rerun.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'riwaq_notifications' AND column_name = 'kind_label'
    ) THEN
-- Preserve existing delivery choices; general notices inherit an existing announcement opt-in.
UPDATE public.riwaq_notification_preferences SET kinds = array_append(kinds, 'notice')
WHERE 'announcement' = ANY(kinds) AND NOT ('notice' = ANY(kinds));
UPDATE public.riwaq_push_subscriptions SET notify_kinds = array_append(notify_kinds, 'notice')
WHERE 'announcement' = ANY(notify_kinds) AND NOT ('notice' = ANY(notify_kinds));
    END IF;
END;
$$;

-- General notices and an optional public-facing label for custom notices.
ALTER TABLE public.riwaq_notifications
    ADD COLUMN IF NOT EXISTS kind_label text;
ALTER TABLE public.riwaq_notifications ALTER COLUMN kind SET DEFAULT 'notice';
ALTER TABLE public.riwaq_notifications DROP CONSTRAINT IF EXISTS riwaq63_notice_label;
ALTER TABLE public.riwaq_notifications ADD CONSTRAINT riwaq63_notice_label
    CHECK (kind_label IS NULL OR char_length(btrim(kind_label)) BETWEEN 2 AND 40);

ALTER TABLE public.riwaq_notification_preferences ALTER COLUMN kinds
    SET DEFAULT ARRAY['notice','announcement','exam_alert','assignment','event','old_exam','resource'];
ALTER TABLE public.riwaq_push_subscriptions ALTER COLUMN notify_kinds
    SET DEFAULT ARRAY['notice','announcement','exam_alert','assignment','event','old_exam','resource'];

CREATE OR REPLACE FUNCTION public.riwaq_save_notification_preferences_v56(p_kinds text[])
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    account uuid := (SELECT auth.uid());
    choices text[] := ARRAY['notice','announcement','exam_alert','assignment','event','old_exam','resource'];
BEGIN
    IF account IS NULL THEN RAISE EXCEPTION 'يلزم تسجيل الدخول.' USING ERRCODE = '42501'; END IF;
    IF p_kinds IS NULL OR cardinality(p_kinds) > 7 OR NOT (p_kinds <@ choices) THEN
        RAISE EXCEPTION 'خيارات الإشعارات غير صالحة.' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.riwaq_notification_preferences (user_id, kinds, updated_at)
    VALUES (account, p_kinds, now())
    ON CONFLICT (user_id) DO UPDATE SET kinds = EXCLUDED.kinds, updated_at = EXCLUDED.updated_at;

    UPDATE public.riwaq_push_subscriptions SET notify_kinds = p_kinds WHERE user_id = account;
END;
$$;
REVOKE ALL ON FUNCTION public.riwaq_save_notification_preferences_v56(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.riwaq_save_notification_preferences_v56(text[]) TO authenticated;

COMMIT;
