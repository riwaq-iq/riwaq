-- READ-ONLY v52 verification: run after applying the update on a TEST database.
SELECT to_regclass('public.riwaq_notification_preferences') AS notification_preferences,
       to_regclass('public.riwaq_push_subscriptions') AS push_subscriptions,
       to_regclass('public.riwaq_notifications') AS notifications;
SELECT proname, pg_get_function_identity_arguments(p.oid) AS arguments
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname IN ('riwaq_replace_weekly_v52','riwaq_is_owner','riwaq_can_action');
SELECT c.relname,c.relrowsecurity,c.relforcerowsecurity
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname IN ('riwaq_push_subscriptions','riwaq_notification_preferences','riwaq_notifications','weekly_schedule_slots','riwaq_delegations');
SELECT tablename,policyname,permissive,cmd,qual,with_check
FROM pg_policies WHERE schemaname='public'
AND tablename IN ('riwaq_delegations','subjects','notes','weekly_schedule_slots','schedule_events','riwaq_notifications','riwaq_push_subscriptions','riwaq_notification_preferences')
ORDER BY tablename,cmd,policyname;
-- Review any broad permissive write policies manually. Do not bulk-drop policies based on names.
