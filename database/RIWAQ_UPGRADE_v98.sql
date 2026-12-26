-- رِواق v98: أسماء المستخدمين وتاريخ الميلاد.
-- Migration تراكمي لا يحذف بيانات. خذ نسخة احتياطية واختبره على مشروع تجريبي أولاً.

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS birth_date date;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS phone text NOT NULL DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS username text;

-- فهرس فريد غير حساس لحالة الأحرف: Jafar وjafar اسم واحد.
CREATE UNIQUE INDEX IF NOT EXISTS riwaq_v98_username_unique_lower
  ON public.profiles (lower(username)) WHERE username IS NOT NULL AND btrim(username) <> '';

-- استثناءات الأسماء القصيرة تُدار من المالك فقط عبر RPC أدناه.
CREATE TABLE IF NOT EXISTS public.riwaq_username_exceptions (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT true,
  granted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  granted_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.riwaq_username_exceptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.riwaq_username_exceptions FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.riwaq_validate_username()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE is_owner boolean := false; short_allowed boolean := false; uname text;
BEGIN
  IF NEW.username IS NULL OR btrim(NEW.username) = '' THEN
    NEW.username := NULL;
    RETURN NEW;
  END IF;
  uname := btrim(NEW.username);
  IF uname !~ '^[A-Za-z0-9_.-]{3,30}$' THEN
    RAISE EXCEPTION 'Username must contain 3-30 English letters, numbers, dot, underscore or hyphen.' USING ERRCODE='23514';
  END IF;
  SELECT EXISTS(SELECT 1 FROM public.riwaq_site_owner o WHERE o.user_id=NEW.id) INTO is_owner;
  SELECT EXISTS(SELECT 1 FROM public.riwaq_username_exceptions x WHERE x.user_id=NEW.id AND x.enabled) INTO short_allowed;
  IF length(uname) < 4 AND NOT (is_owner OR short_allowed) THEN
    RAISE EXCEPTION 'Username must be at least 4 characters.' USING ERRCODE='23514';
  END IF;
  IF lower(uname) = 'jafar' AND NOT is_owner THEN
    RAISE EXCEPTION 'This username is reserved.' USING ERRCODE='23514';
  END IF;
  NEW.username := uname;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS riwaq_v98_validate_username ON public.profiles;
CREATE TRIGGER riwaq_v98_validate_username
BEFORE INSERT OR UPDATE OF username ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.riwaq_validate_username();

-- ينسخ البيانات الاختيارية من بيانات التسجيل الموثقة إلى ملف الطالب.
CREATE OR REPLACE FUNCTION public.riwaq_v98_sync_signup_profile()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE bd date; uname text; ph text;
BEGIN
  uname := nullif(btrim(coalesce(NEW.raw_user_meta_data->>'username','')), '');
  ph := left(coalesce(NEW.raw_user_meta_data->>'phone',''), 20);
  BEGIN
    bd := nullif(NEW.raw_user_meta_data->>'birth_date','')::date;
    IF bd > current_date THEN bd := NULL; END IF;
  EXCEPTION WHEN OTHERS THEN bd := NULL;
  END;
  UPDATE public.profiles
     SET username = uname,
         phone = ph,
         birth_date = bd
   WHERE id = NEW.id;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS riwaq_v98_sync_signup_profile ON auth.users;
CREATE TRIGGER riwaq_v98_sync_signup_profile
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.riwaq_v98_sync_signup_profile();

-- المالك فقط يستطيع تعيين اسم مستخدم لمستخدم آخر ومنح/سحب استثناء الثلاثة أحرف.
CREATE OR REPLACE FUNCTION public.riwaq_owner_set_username(
  p_user_id uuid,
  p_username text,
  p_allow_short boolean DEFAULT false
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE uname text := btrim(coalesce(p_username,''));
BEGIN
  IF NOT public.riwaq_is_owner() THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501';
  END IF;
  IF p_user_id IS NULL OR uname !~ '^[A-Za-z0-9_.-]{3,30}$' THEN
    RAISE EXCEPTION 'Invalid username' USING ERRCODE='23514';
  END IF;
  IF lower(uname)='jafar' AND NOT EXISTS(SELECT 1 FROM public.riwaq_site_owner WHERE user_id=p_user_id) THEN
    RAISE EXCEPTION 'Reserved username' USING ERRCODE='23514';
  END IF;
  IF length(uname)=3 AND p_allow_short THEN
    INSERT INTO public.riwaq_username_exceptions(user_id,enabled,granted_by,granted_at)
    VALUES(p_user_id,true,auth.uid(),now())
    ON CONFLICT(user_id) DO UPDATE SET enabled=true,granted_by=auth.uid(),granted_at=now();
  ELSE
    DELETE FROM public.riwaq_username_exceptions WHERE user_id=p_user_id;
    IF length(uname)<4 THEN RAISE EXCEPTION 'Short username requires explicit owner exception.' USING ERRCODE='23514'; END IF;
  END IF;
  UPDATE public.profiles SET username=uname, updated_at=now() WHERE id=p_user_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Profile not found'; END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.riwaq_owner_set_username(uuid,text,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.riwaq_owner_set_username(uuid,text,boolean) TO authenticated;

COMMENT ON COLUMN public.profiles.birth_date IS 'Optional date of birth, used only for the signed-in student birthday experience.';
COMMENT ON FUNCTION public.riwaq_owner_set_username(uuid,text,boolean) IS 'Owner-only username assignment and short-name exception management.';
