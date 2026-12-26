begin;
create table if not exists public.riwaq_appearance (
 id integer primary key check (id = 1),
 dark_accent text not null check (dark_accent ~ '^#[0-9a-fA-F]{6}$'),
 light_accent text not null check (light_accent ~ '^#[0-9a-fA-F]{6}$')
);
alter table public.riwaq_appearance enable row level security;
revoke all on public.riwaq_appearance from public, anon, authenticated;
grant select on public.riwaq_appearance to anon, authenticated;
grant insert, update on public.riwaq_appearance to authenticated;
drop policy if exists appearance_read on public.riwaq_appearance;
create policy appearance_read on public.riwaq_appearance for select using (true);
drop policy if exists appearance_create on public.riwaq_appearance;
create policy appearance_create on public.riwaq_appearance for insert to authenticated with check (public.riwaq_is_owner());
drop policy if exists appearance_update on public.riwaq_appearance;
create policy appearance_update on public.riwaq_appearance for update to authenticated using (public.riwaq_is_owner()) with check (public.riwaq_is_owner());
commit;
