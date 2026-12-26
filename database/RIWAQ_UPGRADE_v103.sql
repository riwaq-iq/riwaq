-- رِواق v103: إصلاح تسجيل الدخول باسم المستخدم للحسابات القديمة والجديدة.
-- آمن وتراكمي: لا يحذف حسابات أو بيانات.
BEGIN;

-- مزامنة أسماء المستخدمين المحفوظة في بيانات Auth إلى profiles للحسابات القديمة.
UPDATE public.profiles p
SET username = NULLIF(BTRIM(COALESCE(u.raw_user_meta_data->>'username','')), '')
FROM auth.users u
WHERE u.id = p.id
  AND (p.username IS NULL OR BTRIM(p.username) = '')
  AND NULLIF(BTRIM(COALESCE(u.raw_user_meta_data->>'username','')), '') ~ '^[A-Za-z0-9_.-]{4,30}$'
  AND (lower(BTRIM(COALESCE(u.raw_user_meta_data->>'username',''))) <> 'jafar'
       OR EXISTS (SELECT 1 FROM public.riwaq_site_owner o WHERE o.user_id = p.id))
  AND NOT EXISTS (
    SELECT 1 FROM public.profiles other
    WHERE other.id <> p.id
      AND lower(BTRIM(COALESCE(other.username,''))) = lower(BTRIM(COALESCE(u.raw_user_meta_data->>'username','')))
  );

-- lookup لا يعتمد على وجود نسخة username في profiles فقط؛ يستخدم metadata كاحتياط.
CREATE OR REPLACE FUNCTION public.riwaq_auth_email_for_username(p_username text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT u.email::text
  FROM auth.users u
  LEFT JOIN public.profiles p ON p.id = u.id
  WHERE lower(btrim(coalesce(p.username, u.raw_user_meta_data->>'username', '')))
        = lower(btrim(coalesce(p_username, '')))
    AND coalesce(u.email, '') <> ''
    AND coalesce(u.is_anonymous, false) = false
  ORDER BY u.created_at ASC
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.riwaq_auth_email_for_username(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.riwaq_auth_email_for_username(text) TO service_role;

COMMIT;
