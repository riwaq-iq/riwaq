-- رِواق v99: lookup آمن لاسم المستخدم + تحديد معدل رسائل التواصل.
-- نفّذ بعد نسخة احتياطية، ولا يحذف بيانات موجودة.

CREATE OR REPLACE FUNCTION public.riwaq_v99_sync_anonymous_flag()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.profiles SET is_anonymous = coalesce(NEW.is_anonymous, false) WHERE id = NEW.id;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS riwaq_v99_sync_anonymous_flag_insert ON auth.users;
DROP TRIGGER IF EXISTS riwaq_v99_sync_anonymous_flag_update ON auth.users;
CREATE TRIGGER riwaq_v99_sync_anonymous_flag_insert
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.riwaq_v99_sync_anonymous_flag();
CREATE TRIGGER riwaq_v99_sync_anonymous_flag_update
AFTER UPDATE OF is_anonymous ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.riwaq_v99_sync_anonymous_flag();

CREATE OR REPLACE FUNCTION public.riwaq_auth_email_for_username(p_username text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p.email
  FROM public.profiles p
  WHERE lower(p.username) = lower(btrim(coalesce(p_username, '')))
    AND coalesce(p.email, '') <> ''
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.riwaq_auth_email_for_username(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.riwaq_auth_email_for_username(text) TO service_role;

CREATE TABLE IF NOT EXISTS public.riwaq_contact_rate_limits (
  key_hash text PRIMARY KEY,
  window_started_at timestamptz NOT NULL DEFAULT now(),
  request_count integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.riwaq_contact_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.riwaq_contact_rate_limits FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.riwaq_contact_rate_limit(
  p_key_hash text,
  p_limit integer DEFAULT 5,
  p_window_seconds integer DEFAULT 3600
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE allowed boolean;
BEGIN
  DELETE FROM public.riwaq_contact_rate_limits WHERE updated_at < now() - interval '7 days';
  IF p_key_hash IS NULL OR length(p_key_hash) < 32 OR p_limit < 1 OR p_window_seconds < 60 THEN
    RETURN false;
  END IF;
  INSERT INTO public.riwaq_contact_rate_limits(key_hash, window_started_at, request_count, updated_at)
  VALUES (p_key_hash, now(), 1, now())
  ON CONFLICT (key_hash) DO UPDATE SET
    request_count = CASE
      WHEN public.riwaq_contact_rate_limits.window_started_at + make_interval(secs => p_window_seconds) <= now() THEN 1
      ELSE public.riwaq_contact_rate_limits.request_count + 1
    END,
    window_started_at = CASE
      WHEN public.riwaq_contact_rate_limits.window_started_at + make_interval(secs => p_window_seconds) <= now() THEN now()
      ELSE public.riwaq_contact_rate_limits.window_started_at
    END,
    updated_at = now()
  RETURNING request_count <= p_limit INTO allowed;
  RETURN coalesce(allowed, false);
END;
$$;
REVOKE ALL ON FUNCTION public.riwaq_contact_rate_limit(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.riwaq_contact_rate_limit(text, integer, integer) TO service_role;

COMMENT ON TABLE public.riwaq_contact_rate_limits IS 'Hashed-key rate limiting for public Riwaq contact form; raw IP addresses are not stored.';

COMMENT ON COLUMN public.profiles.is_anonymous IS 'True when this profile belongs to a Supabase Anonymous Auth session.';
