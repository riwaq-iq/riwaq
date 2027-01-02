-- Riwaq v133: persistent per-account display limits for seasonal/birthday celebrations.
-- Run once in Supabase SQL Editor before publishing the v133 frontend.

begin;

create table if not exists public.riwaq_celebration_views (
  celebration_id uuid not null references public.riwaq_celebrations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  period_key text not null default 'global',
  view_count smallint not null default 0 check (view_count between 0 and 2),
  last_shown_at timestamptz not null default now(),
  primary key (celebration_id, user_id, period_key)
);

alter table public.riwaq_celebration_views enable row level security;
revoke all on table public.riwaq_celebration_views from public, anon, authenticated;

create or replace function public.riwaq_claim_celebration_view_v133(
  p_celebration_id uuid,
  p_max_views smallint default 1,
  p_period_key text default 'global'
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_active boolean;
  v_target_user_id uuid;
  v_audience text;
  v_role text;
  v_claimed boolean := false;
begin
  if v_user_id is null or p_celebration_id is null or p_max_views is null or p_max_views not in (1, 2) or
     p_period_key is null or length(p_period_key) > 20 then
    return false;
  end if;

  select c.active, c.target_user_id, c.audience
    into v_active, v_target_user_id, v_audience
  from public.riwaq_celebrations c
  where c.id = p_celebration_id;

  if not found or v_active is distinct from true then
    return false;
  end if;
  if v_target_user_id is not null and v_target_user_id <> v_user_id then
    return false;
  end if;

  if v_audience = 'students' then
    select p.role into v_role from public.profiles p where p.id = v_user_id;
    if v_role is distinct from 'student' then
      return false;
    end if;
  end if;

  insert into public.riwaq_celebration_views (celebration_id, user_id, period_key, view_count, last_shown_at)
  values (p_celebration_id, v_user_id, p_period_key, 1, now())
  on conflict (celebration_id, user_id, period_key) do update
    set view_count = public.riwaq_celebration_views.view_count + 1,
        last_shown_at = now()
    where public.riwaq_celebration_views.view_count < p_max_views
  returning true into v_claimed;

  return coalesce(v_claimed, false);
end;
$$;

revoke all on function public.riwaq_claim_celebration_view_v133(uuid, smallint, text) from public, anon;
grant execute on function public.riwaq_claim_celebration_view_v133(uuid, smallint, text) to authenticated;

-- Popup controls: one or two displays per account, with optional username targeting.
alter table public.riwaq_overlays
  add column if not exists target_user_id uuid references auth.users(id) on delete cascade,
  add column if not exists display_limit smallint not null default 1 check (display_limit in (1, 2));

create table if not exists public.riwaq_overlay_views (
  overlay_id uuid not null references public.riwaq_overlays(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  view_count smallint not null default 0 check (view_count between 0 and 2),
  last_shown_at timestamptz not null default now(),
  primary key (overlay_id, user_id)
);

alter table public.riwaq_overlay_views enable row level security;
revoke all on table public.riwaq_overlay_views from public, anon, authenticated;

create or replace function public.riwaq_overlay_display_settings_v133(p_ids uuid[])
returns table (id uuid, target_user_id uuid, display_limit smallint)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select o.id, o.target_user_id, o.display_limit
  from public.riwaq_overlays o
  where o.id = any(coalesce(p_ids, array[]::uuid[]))
    and o.active is true
    and (o.target_user_id is null or o.target_user_id = auth.uid());
$$;

create or replace function public.riwaq_claim_overlay_view_v133(
  p_overlay_id uuid,
  p_max_views smallint default 1
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_active boolean;
  v_target_user_id uuid;
  v_claimed boolean := false;
begin
  if v_user_id is null or p_overlay_id is null or p_max_views is null or p_max_views not in (1, 2) then
    return false;
  end if;
  select o.active, o.target_user_id into v_active, v_target_user_id
  from public.riwaq_overlays o where o.id = p_overlay_id;
  if not found or v_active is distinct from true or
     (v_target_user_id is not null and v_target_user_id <> v_user_id) then
    return false;
  end if;
  insert into public.riwaq_overlay_views (overlay_id, user_id, view_count, last_shown_at)
  values (p_overlay_id, v_user_id, 1, now())
  on conflict (overlay_id, user_id) do update
    set view_count = public.riwaq_overlay_views.view_count + 1,
        last_shown_at = now()
    where public.riwaq_overlay_views.view_count < p_max_views
  returning true into v_claimed;
  return coalesce(v_claimed, false);
end;
$$;

revoke all on function public.riwaq_overlay_display_settings_v133(uuid[]) from public, anon;
grant execute on function public.riwaq_overlay_display_settings_v133(uuid[]) to anon, authenticated;
revoke all on function public.riwaq_claim_overlay_view_v133(uuid, smallint) from public, anon;
grant execute on function public.riwaq_claim_overlay_view_v133(uuid, smallint) to authenticated;

commit;
