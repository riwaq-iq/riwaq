-- Riwaq v134: allow the new seasonal effect and the display frequencies
-- already exposed by the v133 admin UI. Keeps the existing allowed values.
begin;

alter table public.riwaq_celebrations
  drop constraint if exists riwaq_celebrations_effect_check;

alter table public.riwaq_celebrations
  add constraint riwaq_celebrations_effect_check
  check (effect = any (array[
    'confetti'::text,
    'balloons'::text,
    'stars'::text,
    'fireworks'::text,
    'new-year-fireworks'::text,
    'none'::text
  ]));

-- The v133 interface offers once_total and twice_total; preserve the
-- original legacy values as well so existing rows remain valid.
alter table public.riwaq_celebrations
  drop constraint if exists riwaq_celebrations_frequency_check;

alter table public.riwaq_celebrations
  add constraint riwaq_celebrations_frequency_check
  check (display_frequency = any (array[
    'once_daily'::text,
    'all_day'::text,
    'every_visit'::text,
    'once_total'::text,
    'twice_total'::text
  ]));

commit;
