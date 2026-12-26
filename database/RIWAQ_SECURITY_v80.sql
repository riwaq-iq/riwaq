-- Apply after RIWAQ_UPGRADE_v74.sql. Existing accounts, requests and files are retained.
begin;

create schema if not exists riwaq_private;
revoke all on schema riwaq_private from public, anon, authenticated;
create table if not exists riwaq_private.action_limits (
  actor uuid not null references auth.users(id) on delete cascade,
  action text not null,
  started_at timestamptz not null,
  attempts integer not null check (attempts > 0),
  primary key (actor, action)
);
alter table riwaq_private.action_limits enable row level security;
revoke all on riwaq_private.action_limits from public, anon, authenticated, service_role;

-- Row-level locking keeps the counter correct across parallel requests.
create or replace function riwaq_private.consume_action(p_actor uuid, p_action text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  period interval;
  allowance integer;
  current_time_utc timestamptz := clock_timestamp();
  used integer;
begin
  case p_action
    when 'feedback' then period := interval '1 hour'; allowance := 6;
    when 'study_request' then period := interval '1 hour'; allowance := 12;
    when 'create_supervisor' then period := interval '10 minutes'; allowance := 5;
    when 'send_push' then period := interval '1 minute'; allowance := 10;
    else raise exception 'Unknown action' using errcode = '22023';
  end case;
  if p_actor is null then return false; end if;
  insert into riwaq_private.action_limits as counter(actor, action, started_at, attempts)
  values (p_actor, p_action, current_time_utc, 1)
  on conflict (actor, action) do update
    set attempts = case when counter.started_at + period <= excluded.started_at
      then 1 else least(counter.attempts + 1, 1000000) end,
        started_at = case when counter.started_at + period <= excluded.started_at
      then excluded.started_at else counter.started_at end
  returning attempts into used;
  return used <= allowance;
end;
$$;
revoke all on function riwaq_private.consume_action(uuid,text) from public, anon, authenticated, service_role;

create or replace function public.riwaq_edge_rate_v80(p_actor uuid, p_action text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if p_action not in ('create_supervisor','send_push') or not exists (
    select 1 from public.riwaq_site_owner where user_id = p_actor
  ) then
    raise exception 'غير مصرح بالعملية.' using errcode = '42501';
  end if;
  return riwaq_private.consume_action(p_actor, p_action);
end;
$$;
revoke all on function public.riwaq_edge_rate_v80(uuid,text) from public, anon, authenticated;
grant execute on function public.riwaq_edge_rate_v80(uuid,text) to service_role;

-- Validate submissions even when they are sent straight to PostgREST.
revoke insert on public.student_suggestions from anon;
drop policy if exists "Anyone can submit student suggestions" on public.student_suggestions;
drop policy if exists riwaq80_feedback_insert on public.student_suggestions;
create policy riwaq80_feedback_insert on public.student_suggestions for insert to authenticated
  with check (user_id = (select auth.uid()) and resolved = false);

create or replace function riwaq_private.validate_feedback()
returns trigger language plpgsql security definer set search_path = '' as $$
declare actor_id uuid := auth.uid();
begin
  if actor_id is null or new.user_id is distinct from actor_id then
    raise exception 'سجّل الدخول لإرسال الملاحظة.' using errcode = '42501';
  end if;
  new.message := btrim(new.message);
  if new.category not in ('اقتراح','تصحيح معلومة','طلب ملزمة','مشكلة تقنية','بلاغ عن خطأ')
     or char_length(new.message) not between 3 and 1000 or new.resolved then
    raise exception 'أدخل نوعًا صحيحًا ورسالة من 3 إلى 1000 حرف.' using errcode = '22023';
  end if;
  if new.screenshot_path is not null and (
    new.screenshot_path !~ ('^' || actor_id::text || '/[0-9a-f-]{36}\.(png|jpg|webp)$')
    or not exists (
      select 1 from storage.objects
      where bucket_id = 'riwaq-feedback-private' and name = new.screenshot_path
    )
  ) then
    raise exception 'الصورة المرفقة غير متاحة لهذا الحساب.' using errcode = '42501';
  end if;
  if not riwaq_private.consume_action(actor_id, 'feedback') then
    raise log 'riwaq feedback rate_limited';
    raise exception 'بلغت حد إرسال الملاحظات. حاول لاحقًا.' using errcode = 'PT429';
  end if;
  new.created_at := clock_timestamp();
  return new;
end;
$$;
revoke all on function riwaq_private.validate_feedback() from public, anon, authenticated;
drop trigger if exists riwaq80_validate_feedback on public.student_suggestions;
create trigger riwaq80_validate_feedback before insert on public.student_suggestions
  for each row execute function riwaq_private.validate_feedback();

create or replace function riwaq_private.validate_study_request()
returns trigger language plpgsql security definer set search_path = '' as $$
declare actor_id uuid := auth.uid();
begin
  if actor_id is null or new.author_id is distinct from actor_id then
    raise exception 'سجّل الدخول لإرسال الطلب.' using errcode = '42501';
  end if;
  if new.kind not in ('missing','summary','session','term')
     or new.note_id is not null or new.page_number is not null
     or (new.url is not null and (char_length(new.url) > 2048 or new.url !~ '^https://[^[:space:]]+$')) then
    raise exception 'نوع الطلب أو الرابط غير صالح.' using errcode = '22023';
  end if;
  if not riwaq_private.consume_action(actor_id, 'study_request') then
    raise log 'riwaq study_request rate_limited';
    raise exception 'بلغت حد إرسال الطلبات. حاول لاحقًا.' using errcode = 'PT429';
  end if;
  return new;
end;
$$;
revoke all on function riwaq_private.validate_study_request() from public, anon, authenticated;
drop trigger if exists riwaq80_validate_study_request on public.riwaq_study_requests;
create trigger riwaq80_validate_study_request before insert on public.riwaq_study_requests
  for each row execute function riwaq_private.validate_study_request();

-- Reassert private buckets and server-side size/MIME limits on existing deployments.
update storage.buckets set public = false, file_size_limit = 2097152,
  allowed_mime_types = array['image/jpeg','image/png','image/webp'] where id = 'riwaq-avatars';
update storage.buckets set public = false, file_size_limit = 3145728,
  allowed_mime_types = array['image/jpeg','image/png','image/webp'] where id = 'riwaq-feedback-private';
update storage.buckets set public = false, file_size_limit = 52428800,
  allowed_mime_types = array['application/pdf'] where id = 'riwaq-study-pdf';
update storage.buckets set file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg','image/png','image/webp'] where id = 'riwaq-announcements';
update storage.buckets set file_size_limit = 10485760,
  allowed_mime_types = array['image/jpeg','image/png','image/webp','application/pdf']
  where id in ('riwaq-public-media','riwaq-event-attachments');

drop policy if exists riwaq80_feedback_upload_path on storage.objects;
create policy riwaq80_feedback_upload_path on storage.objects as restrictive for insert to authenticated
  with check (bucket_id <> 'riwaq-feedback-private' or
    name ~ ('^' || (select auth.uid())::text || '/[0-9a-f-]{36}\.(png|jpg|webp)$'));

-- Public links still work for published media. Only the owner can list these buckets.
drop policy if exists "Riwaq announcements public images" on storage.objects;
drop policy if exists riwaq_event_files_public_read on storage.objects;
drop policy if exists riwaq46_public_media_read on storage.objects;
drop policy if exists riwaq80_media_listing on storage.objects;
create policy riwaq80_media_listing on storage.objects for select to authenticated
  using (bucket_id in ('riwaq-announcements','riwaq-public-media','riwaq-event-attachments')
    and (select public.riwaq_is_owner()));

commit;
