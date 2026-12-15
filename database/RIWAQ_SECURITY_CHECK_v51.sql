-- READ ONLY SECURITY REVIEW for v51. Safe to run multiple times.
-- Do not publish outputs that include identifiable student records.

-- 1. Owners (a project should have exactly one):
SELECT 'owner_count' AS check_name, COUNT(*)::text AS observed
FROM public.riwaq_site_owner;

-- 2. Duplicate delegations; should return ZERO rows.
SELECT user_id, permission, university_id, department_id, stage_id, shift, group_code,
 COUNT(*) AS copies
FROM public.riwaq_delegations
GROUP BY user_id, permission, university_id, department_id, stage_id, shift, group_code
HAVING COUNT(*) > 1;

-- 3. Group grants without complete school scope; should return ZERO rows.
SELECT id, permission, user_id, group_code,
  university_id, department_id, stage_id, shift
FROM public.riwaq_delegations
WHERE group_code IS NOT NULL AND
 (university_id IS NULL OR department_id IS NULL OR stage_id IS NULL OR shift IS NULL);

-- 4. Permissions enabled on sensitive public schema tables.
SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled,
 c.relforcerowsecurity AS rls_forced
FROM pg_class c JOIN pg_namespace n ON c.relnamespace=n.oid
WHERE n.nspname='public' AND c.relkind='r'
AND c.relname IN ('profiles','subjects','notes','courses','schedule_events',
  'weekly_schedule_slots','riwaq_delegations','riwaq_posts','riwaq_notifications',
  'riwaq_push_subscriptions','riwaq_audit_entries','student_suggestions')
ORDER BY c.relname;

-- 5. IMPORTANT: PostgreSQL PERMISSIVE policies can grant access through EITHER
-- old or new policies. Inspect all policies before production. No changes made.
SELECT tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies WHERE schemaname='public'
AND tablename IN ('profiles','subjects','notes','courses','schedule_events',
 'weekly_schedule_slots','riwaq_delegations','riwaq_posts','riwaq_notifications')
ORDER BY tablename, cmd, policyname;

-- 6. Check public media buckets: feedback images must NOT be publicly readable.
SELECT id, public, file_size_limit, allowed_mime_types
FROM storage.buckets
WHERE id IN ('riwaq-public-media','riwaq-feedback-private','riwaq-event-attachments')
ORDER BY id;
