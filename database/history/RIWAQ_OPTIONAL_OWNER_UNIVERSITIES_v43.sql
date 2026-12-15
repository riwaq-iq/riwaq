-- Riwaq v43 OPTIONAL. Use only on a staging copy first, then after a verified backup.
-- Replace YOUR_OWNER_EMAIL_HERE with the verified owner's auth email.
-- Does not delete existing departments, students, materials, or accounts.
BEGIN;
CREATE TABLE IF NOT EXISTS public.riwaq_site_owner (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE RESTRICT,
  registered_at timestamptz NOT NULL DEFAULT now()
);
CREATE OR REPLACE FUNCTION public.riwaq_is_owner()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT EXISTS (SELECT 1 FROM public.riwaq_site_owner o WHERE o.user_id = (SELECT auth.uid())); $$;
REVOKE ALL ON FUNCTION public.riwaq_is_owner() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.riwaq_is_owner() TO authenticated;
DO $$
DECLARE target_email text := 'YOUR_OWNER_EMAIL_HERE'; target_id uuid;
BEGIN
  IF target_email = 'YOUR_OWNER_EMAIL_HERE' THEN
    RAISE EXCEPTION 'Replace YOUR_OWNER_EMAIL_HERE with the owner account email; no changes committed.';
  END IF;
  SELECT id INTO target_id FROM auth.users WHERE lower(email)=lower(target_email) LIMIT 1;
  IF target_id IS NULL THEN RAISE EXCEPTION 'Owner account not found in auth.users'; END IF;
  IF EXISTS (SELECT 1 FROM public.riwaq_site_owner WHERE user_id <> target_id) THEN
    RAISE EXCEPTION 'A different owner is already registered; manual review needed';
  END IF;
  INSERT INTO public.riwaq_site_owner(user_id) VALUES(target_id) ON CONFLICT DO NOTHING;
END $$;
CREATE TABLE IF NOT EXISTS public.riwaq_universities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE CHECK (length(trim(name)) BETWEEN 3 AND 140),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.riwaq_universities(name,active) VALUES('جامعة الشيخ الطوسي',true) ON CONFLICT(name) DO NOTHING;
ALTER TABLE public.riwaq_site_owner ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.riwaq_universities ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS riwaq_universities_public_v43 ON public.riwaq_universities;
CREATE POLICY riwaq_universities_public_v43 ON public.riwaq_universities
FOR SELECT TO anon,authenticated USING (active=true);
DROP POLICY IF EXISTS riwaq_universities_owner_read_v43 ON public.riwaq_universities;
CREATE POLICY riwaq_universities_owner_read_v43 ON public.riwaq_universities
FOR SELECT TO authenticated USING(public.riwaq_is_owner());
DROP POLICY IF EXISTS riwaq_universities_owner_insert_v43 ON public.riwaq_universities;
CREATE POLICY riwaq_universities_owner_insert_v43 ON public.riwaq_universities
FOR INSERT TO authenticated WITH CHECK(public.riwaq_is_owner());
DROP POLICY IF EXISTS riwaq_universities_owner_update_v43 ON public.riwaq_universities;
CREATE POLICY riwaq_universities_owner_update_v43 ON public.riwaq_universities
FOR UPDATE TO authenticated USING(public.riwaq_is_owner()) WITH CHECK(public.riwaq_is_owner());
GRANT SELECT ON public.riwaq_universities TO anon,authenticated;
GRANT INSERT,UPDATE ON public.riwaq_universities TO authenticated;
COMMIT;
