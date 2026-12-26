-- Riwaq v48 diagnostics: READ-ONLY, safe to re-run. Never modifies data.
SELECT n.nspname AS schema_name, c.relname AS table_name,c.relrowsecurity AS rls_enabled
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relkind IN ('r','p')
AND c.relname IN ('subjects','notes','profiles','schedule_events','weekly_schedule_slots','riwaq_posts','riwaq_universities','riwaq_delegations','riwaq_overlays','riwaq_rooms','event_attachments')
ORDER BY c.relname;
SELECT table_name,column_name,data_type FROM information_schema.columns
WHERE table_schema='public' AND (table_name='riwaq_overlays' OR (table_name IN ('subjects','notes') AND column_name='cover_url'))
ORDER BY table_name,ordinal_position;
SELECT to_regclass('public.riwaq_site_owner') AS owner_table,
       to_regclass('public.riwaq_overlays') AS overlays_table,
       to_regclass('public.riwaq_posts') AS posts_table,
       to_regclass('public.riwaq_delegations') AS delegated_permissions_table;
SELECT migration_key,applied_at FROM public.riwaq_schema_migrations ORDER BY applied_at DESC LIMIT 25;
