-- Riwaq v59 fresh install
-- Riwaq v58 fresh install
-- Riwaq v57 fresh install
-- RIWAQ v56 clean installation for a new Supabase project.
-- Do not use this file to upgrade an existing production project.
-- One transaction: if a statement fails, PostgreSQL rolls back the entire run.
BEGIN;
SET LOCAL lock_timeout = '15s';
-- RIWAQ DATABASE — ALL-IN-ONE v48 (baseline + migrations in dependency order)
-- BACK UP FIRST. Test on a clone of your current Supabase project.
-- This script does not DROP TABLE, TRUNCATE, or DELETE student data.
-- Existing tables use IF NOT EXISTS and existing columns use ADD COLUMN IF NOT EXISTS.
-- Policies/triggers may be refreshed (DROP POLICY/TRIGGER then CREATE) to keep definitions current.
-- Re-running is supported for the included schema; it does NOT reconcile incompatible
-- manually altered column types or custom policies, and cannot substitute a live test.
-- On a NEW project: make your Auth user, then replace YOUR_OWNER_EMAIL_HERE once below.
-- On an existing v43+ project: registered owner is preserved regardless of placeholder.
-- Do not paste any Supabase service_role or secret API key here.



-- >>>>>>>>>>>>> BEGIN v34 baseline <<<<<<<<<<<<<
-- RIWAQ v34 ALL IN ONE for existing or new Riwaq database.
-- WARNING: Apply first to a clone; no guarantee of your live schema.
-- Back up all tables AND auth/storage beforehand.
-- The master contains CREATE/ALTER and policy changes; it MUST NOT be run blindly.

-- RIWAQ MASTER DATABASE v31 (CONSOLIDATED)
-- IMPORTANT: creates missing schema and upgrades existing Riwaq installs.
-- NEVER drop database; NEVER run without backing up your Supabase project first.
-- Run only in project SQL Editor using an authorized administrator account.
-- The script is provided for careful review, NOT tested against your live database.
-- Existing legacy course/group links are NOT migrated to new academic departments automatically.


-- ===== CORE COMPATIBILITY / v18 =====
-- =============================================================
-- رِواق الجامعي v18 | إصلاح وترقية قاعدة البيانات مع الحفاظ على البيانات
-- يعمل على قاعدة جديدة أو قاعدة رِواق قائمة. لا يحذف الجداول أو البيانات.
-- ينشئ الجداول الناقصة ويضيف الأعمدة المطلوبة ويعيد ضبط سياسات الوصول.
-- =============================================================

-- 1) الجداول الأساسية والمستخدمون والكورسات والمواد والملازم
-- هذا الجزء مطابق لبنية schema.sql المرفقة مع الإصدار 16.

create extension if not exists pgcrypto;

create table if not exists public.subjects (
 id uuid primary key default gen_random_uuid(),
 name text not null,
 description text not null default '',
 semester integer not null default 1,
 icon text not null default '▤',
 accent text not null default '#8b7cff',
 sort_order integer not null default 0,
 is_visible boolean not null default true,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create table if not exists public.notes (
 id uuid primary key default gen_random_uuid(),
 subject_id uuid not null references public.subjects(id) on delete cascade,
 title text not null,
 drive_url text not null,
 description text not null default '',
 file_type text not null default 'PDF',
 sort_order integer not null default 0,
 is_visible boolean not null default true,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create table if not exists public.reports (
 id uuid primary key default gen_random_uuid(),
 note_title text not null default '',
 message text not null default 'الرابط لا يعمل',
 resolved boolean not null default false,
 created_at timestamptz not null default now()
);
create table if not exists public.profiles (
 id uuid primary key references auth.users(id) on delete cascade,
 display_name text not null default 'طالب رِواق',
 email text not null default '',
 department text not null default '',
 group_code text check(group_code is null or group_code in ('A','B','C','D')),
 last_seen_at timestamptz,
 role text not null default 'student' check(role in ('student','admin')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
-- توافق فوري قبل إنشاء الدوال التي تقرأ ملف الطالب
alter table public.profiles add column if not exists display_name text not null default 'طالب رِواق';
alter table public.profiles add column if not exists email text not null default '';
alter table public.profiles add column if not exists department text not null default '';
alter table public.profiles add column if not exists group_code text;
alter table public.profiles add column if not exists role text not null default 'student';
alter table public.profiles add column if not exists created_at timestamptz not null default now();
alter table public.profiles add column if not exists updated_at timestamptz not null default now();
alter table public.profiles add column if not exists last_seen_at timestamptz;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.profiles where id=auth.uid() and role='admin');
$$;
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
 insert into public.profiles(id,display_name,email,department,group_code,role)
 values(new.id,
  coalesce(nullif(new.raw_user_meta_data->>'display_name',''),split_part(coalesce(new.email,'student'),'@',1)),
  coalesce(new.email,''),coalesce(new.raw_user_meta_data->>'department',''),
  case when new.raw_user_meta_data->>'group_code' in ('A','B','C','D') then new.raw_user_meta_data->>'group_code' else null end,
  'student')
 on conflict(id) do update set email=excluded.email;
 return new;
end; $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute procedure public.handle_new_user();

create table if not exists public.favorites (
 user_id uuid not null references auth.users(id) on delete cascade,
 note_id uuid not null references public.notes(id) on delete cascade,
 created_at timestamptz not null default now(), primary key(user_id,note_id)
);
create table if not exists public.user_activity (
 id bigint generated always as identity primary key,
 user_id uuid not null references auth.users(id) on delete cascade,
 event_type text not null default 'visit' check(event_type in ('login','visit','open_note')),
 details text not null default '', created_at timestamptz not null default now()
);
create table if not exists public.schedule_events (
 id uuid primary key default gen_random_uuid(),
 title text not null check(char_length(title) between 1 and 180),
 event_type text not null default 'lecture' check(event_type in ('lecture','exam','assignment','other')),
 subject_id uuid references public.subjects(id) on delete set null,
 event_at timestamptz not null, location text not null default '', description text not null default '',
 group_code text check(group_code is null or group_code in ('A','B','C','D')),
 is_visible boolean not null default true, created_at timestamptz not null default now()
);
create table if not exists public.site_settings (
 id integer primary key check(id=1), settings jsonb not null default '{}'::jsonb,
 updated_at timestamptz not null default now()
);
create table if not exists public.courses (
 id smallint generated by default as identity primary key,
 name text not null check(char_length(name) between 1 and 100), subtitle text not null default '',
 sort_order integer not null default 0, is_visible boolean not null default true,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
insert into public.courses(id,name,subtitle,sort_order,is_visible) values
 (1,'الكورس الأول','الفصل الدراسي الأول',1,true),(2,'الكورس الثاني','الفصل الدراسي الثاني',2,true)
on conflict(id) do nothing;
select setval(pg_get_serial_sequence('public.courses','id'),greatest((select coalesce(max(id),2) from public.courses),2),true);
alter table public.subjects drop constraint if exists subjects_semester_fkey;
alter table public.subjects add constraint subjects_semester_fkey foreign key(semester) references public.courses(id) on delete restrict;

-- 2) المجموعات A/B/C/D والجدول الأسبوعي متعدد الفترات
create table if not exists public.study_groups (
 group_code text primary key check(group_code in ('A','B','C','D')),
 group_name text not null default '', is_visible boolean not null default true, sort_order smallint not null default 0
);
insert into public.study_groups(group_code,group_name,sort_order) values
 ('A','المجموعة A',1),('B','المجموعة B',2),('C','المجموعة C',3),('D','المجموعة D',4)
on conflict(group_code) do nothing;
create table if not exists public.weekly_schedule_slots (
 id uuid primary key default gen_random_uuid(),
 group_code text not null references public.study_groups(group_code) on update cascade on delete cascade,
 day_of_week smallint not null check(day_of_week between 0 and 6),
 slot_order smallint not null default 1,
 slot_type text not null default 'lecture' check(slot_type in ('lecture','break','off')),
 subject_id uuid references public.subjects(id) on delete set null,
 title text not null default '', start_time time, end_time time,
 location text not null default '', notes text not null default '', is_visible boolean not null default true,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check(end_time is null or start_time is null or end_time>start_time)
);
-- 2.1) توافق الإصدارات السابقة: إضافة الأعمدة الناقصة دون حذف أي بيانات
alter table public.profiles add column if not exists display_name text not null default 'طالب رِواق';
alter table public.profiles add column if not exists email text not null default '';
alter table public.profiles add column if not exists department text not null default '';
alter table public.profiles add column if not exists group_code text;
alter table public.profiles add column if not exists role text not null default 'student';
alter table public.profiles add column if not exists created_at timestamptz not null default now();
alter table public.profiles add column if not exists updated_at timestamptz not null default now();
alter table public.profiles add column if not exists last_seen_at timestamptz;
update public.profiles p set email=u.email from auth.users u where u.id=p.id and coalesce(p.email,'')='';

alter table public.schedule_events add column if not exists group_code text;
alter table public.schedule_events add column if not exists location text not null default '';
alter table public.schedule_events add column if not exists description text not null default '';
alter table public.schedule_events add column if not exists is_visible boolean not null default true;

alter table public.weekly_schedule_slots add column if not exists doctor_name text;
alter table public.weekly_schedule_slots add column if not exists room text;
alter table public.weekly_schedule_slots add column if not exists location text not null default '';
alter table public.weekly_schedule_slots add column if not exists notes text not null default '';
alter table public.weekly_schedule_slots add column if not exists is_visible boolean not null default true;
alter table public.weekly_schedule_slots add column if not exists updated_at timestamptz not null default now();

-- بعض قواعد البيانات القديمة تستخدم weekly_timetable؛ ننقل محتواها إلى الجدول الجديد إذا كان الجدول القديم موجودًا.
do $$ begin
 if to_regclass('public.weekly_timetable') is not null then
   execute $q$insert into public.weekly_schedule_slots(group_code,day_of_week,slot_order,slot_type,subject_id,start_time,end_time,location,room,is_visible)
     select 'A', day_of_week, row_number() over(partition by day_of_week order by day_of_week)::smallint,
       case when coalesce(is_day_off,false) then 'off' else 'lecture' end, subject_id, start_time,
       null, coalesce(location,''), coalesce(location,''), coalesce(is_visible,true) from public.weekly_timetable
     where not exists(select 1 from public.weekly_schedule_slots s where s.group_code='A' and s.day_of_week=weekly_timetable.day_of_week)$q$;
 end if;
end $$;

create index if not exists weekly_schedule_slots_group_day_idx on public.weekly_schedule_slots(group_code,day_of_week,slot_order,start_time);
create index if not exists schedule_events_group_event_at_idx on public.schedule_events(group_code,event_at);

-- 3) اقتراحات الطلاب
create table if not exists public.student_suggestions (
 id bigint generated by default as identity primary key,
 user_id uuid references auth.users(id) on delete set null,
 category text not null default 'اقتراح',
 message text not null check(char_length(message) between 3 and 1000),
 created_at timestamptz not null default now()
);

-- 4) تفعيل RLS والسياسات
alter table public.subjects enable row level security;
alter table public.notes enable row level security;
alter table public.reports enable row level security;
alter table public.profiles enable row level security;
alter table public.favorites enable row level security;
alter table public.user_activity enable row level security;
alter table public.schedule_events enable row level security;
alter table public.site_settings enable row level security;
alter table public.courses enable row level security;
alter table public.study_groups enable row level security;
alter table public.weekly_schedule_slots enable row level security;
alter table public.student_suggestions enable row level security;

drop policy if exists "Public can read visible subjects" on public.subjects;
create policy "Public can read visible subjects" on public.subjects for select to anon,authenticated using(is_visible=true);
drop policy if exists "Public can read visible notes" on public.notes;
create policy "Public can read visible notes" on public.notes for select to anon,authenticated using(is_visible=true);
drop policy if exists "Admin full access subjects" on public.subjects;
create policy "Admin full access subjects" on public.subjects for all to authenticated using(public.is_admin()) with check(public.is_admin());
drop policy if exists "Admin full access notes" on public.notes;
create policy "Admin full access notes" on public.notes for all to authenticated using(public.is_admin()) with check(public.is_admin());
drop policy if exists "Admin full access reports" on public.reports;
create policy "Admin full access reports" on public.reports for all to authenticated using(public.is_admin()) with check(public.is_admin());
drop policy if exists "Users can read own profile" on public.profiles;
create policy "Users can read own profile" on public.profiles for select to authenticated using(id=auth.uid());
drop policy if exists "Admins can read all profiles" on public.profiles;
create policy "Admins can read all profiles" on public.profiles for select to authenticated using(public.is_admin());
drop policy if exists "Users can update own profile details" on public.profiles;
create policy "Users can update own profile details" on public.profiles for update to authenticated using(id=auth.uid()) with check(id=auth.uid() and role='student');
drop policy if exists "Users manage own favorites" on public.favorites;
create policy "Users manage own favorites" on public.favorites for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
drop policy if exists "Users insert own activity" on public.user_activity;
create policy "Users insert own activity" on public.user_activity for insert to authenticated with check(user_id=auth.uid());
drop policy if exists "Users read own activity" on public.user_activity;
create policy "Users read own activity" on public.user_activity for select to authenticated using(user_id=auth.uid());
drop policy if exists "Admins read all activity" on public.user_activity;
create policy "Admins read all activity" on public.user_activity for select to authenticated using(public.is_admin());
drop policy if exists "Public read visible schedule" on public.schedule_events;
create policy "Public read visible schedule" on public.schedule_events for select to anon,authenticated using(is_visible=true);
drop policy if exists "Admins manage schedule" on public.schedule_events;
create policy "Admins manage schedule" on public.schedule_events for all to authenticated using(public.is_admin()) with check(public.is_admin());
drop policy if exists "Public can read site settings" on public.site_settings;
create policy "Public can read site settings" on public.site_settings for select to anon,authenticated using(true);
drop policy if exists "Admins manage site settings" on public.site_settings;
create policy "Admins manage site settings" on public.site_settings for all to authenticated using(public.is_admin()) with check(public.is_admin());
drop policy if exists "Public can read visible courses" on public.courses;
create policy "Public can read visible courses" on public.courses for select to anon,authenticated using(is_visible=true);
drop policy if exists "Admins manage courses" on public.courses;
create policy "Admins manage courses" on public.courses for all to authenticated using(public.is_admin()) with check(public.is_admin());
drop policy if exists "Public read visible study groups" on public.study_groups;
create policy "Public read visible study groups" on public.study_groups for select to anon,authenticated using(is_visible=true);
drop policy if exists "Admins manage study groups" on public.study_groups;
create policy "Admins manage study groups" on public.study_groups for all to authenticated using(public.is_admin()) with check(public.is_admin());
drop policy if exists "Public read visible weekly slots" on public.weekly_schedule_slots;
create policy "Public read visible weekly slots" on public.weekly_schedule_slots for select to anon,authenticated using(is_visible=true);
drop policy if exists "Admins manage weekly slots" on public.weekly_schedule_slots;
create policy "Admins manage weekly slots" on public.weekly_schedule_slots for all to authenticated using(public.is_admin()) with check(public.is_admin());
drop policy if exists "Anyone can submit student suggestions" on public.student_suggestions;
create policy "Anyone can submit student suggestions" on public.student_suggestions for insert to anon,authenticated with check(user_id is null or user_id=auth.uid());
drop policy if exists "Admins can read student suggestions" on public.student_suggestions;
create policy "Admins can read student suggestions" on public.student_suggestions for select to authenticated using(public.is_admin());

insert into public.site_settings(id,settings) values(1,'{"site_title":"رِواق الجامعي","site_tagline":"مرجعك الدراسي، مرتب وبسيط.","telegram_url":"","contact_email":"","contact_message":"تواصل معنا للاستفسارات والاقتراحات."}'::jsonb) on conflict(id) do nothing;

-- 5) تعيين حسابك مسؤولاً بعد إنشاء حسابه في الموقع.
-- استبدل البريد ثم نفّذ هذا الجزء بعد إنشاء حسابك:
-- update public.profiles set role='admin' where lower(email)=lower('YOUR_ADMIN_EMAIL');

-- ملاحظة: هذا الملف ينشئ بنية قاعدة البيانات فقط. ملفات PDF الفعلية وروابط Drive
-- تُضاف من لوحة الإدارة بعد تشغيل الموقع؛ لا يمكن لملف SQL رفع ملفات جهازك إلى Google Drive.

-- منح الصلاحيات الأساسية للواجهات العامة والمستخدمين المسجلين
grant usage on schema public to anon, authenticated;
grant select on public.courses,public.subjects,public.notes,public.site_settings,public.study_groups,public.weekly_schedule_slots,public.schedule_events to anon,authenticated;
grant select,insert,update,delete on public.profiles,public.favorites,public.user_activity,public.student_suggestions,public.reports to authenticated;
grant insert on public.student_suggestions to anon;

-- مزامنة أسماء البريد الإلكتروني للحسابات الحالية
update public.profiles p set email=u.email from auth.users u where u.id=p.id and coalesce(p.email,'')='';
-- بعد تشغيل الملف: اجعل حسابك الإداري مسؤولاً بتنفيذ الأمر التالي مع بريدك الحقيقي:
-- update public.profiles set role='admin' where lower(email)=lower('YOUR_ADMIN_EMAIL');

-- ===== AVATARS / v28 =====
-- OPTIONAL, NON-DESTRUCTIVE migration for Riwaq v28.
-- Run ONCE in Supabase SQL Editor after verifying a database backup.
-- Does not erase or replace existing accounts, roles, notes, or schedules.
alter table public.profiles add column if not exists stage text not null default '';
alter table public.profiles add column if not exists bio text not null default '';
alter table public.profiles add column if not exists avatar_url text not null default '';

-- Student profile pictures (public URL: anyone who has the link can view the picture).
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('riwaq-avatars','riwaq-avatars',true,2097152,array['image/jpeg','image/png','image/webp'])
on conflict(id) do update set file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;

-- Object folders are user UUIDs: user can upload only to their own folder.
drop policy if exists "Riwaq avatar public read" on storage.objects;
create policy "Riwaq avatar public read" on storage.objects for select to public
 using(bucket_id='riwaq-avatars');
drop policy if exists "Riwaq own avatar upload" on storage.objects;
create policy "Riwaq own avatar upload" on storage.objects for insert to authenticated
 with check(bucket_id='riwaq-avatars' and (storage.foldername(name))[1]=auth.uid()::text);
drop policy if exists "Riwaq own avatar delete" on storage.objects;
create policy "Riwaq own avatar delete" on storage.objects for delete to authenticated
 using(bucket_id='riwaq-avatars' and (storage.foldername(name))[1]=auth.uid()::text);

-- ===== ANNOUNCEMENT IMAGES / v27 =====
-- Optional one-time setup for announcement pictures in Supabase Storage.
-- Run in Supabase SQL Editor ONLY if you want image uploads; text announcements work without it.
-- This does not delete or modify existing tables/rows.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('riwaq-announcements','riwaq-announcements',true,5242880,array['image/png','image/jpeg','image/webp'])
on conflict (id) do update set public=true,file_size_limit=5242880,allowed_mime_types=array['image/png','image/jpeg','image/webp'];

drop policy if exists "Riwaq announcements public images" on storage.objects;
create policy "Riwaq announcements public images" on storage.objects
for select to anon,authenticated using(bucket_id='riwaq-announcements');

drop policy if exists "Riwaq admin upload announcement images" on storage.objects;
create policy "Riwaq admin upload announcement images" on storage.objects
for insert to authenticated with check(bucket_id='riwaq-announcements' and public.is_admin());

drop policy if exists "Riwaq admin delete announcement images" on storage.objects;
create policy "Riwaq admin delete announcement images" on storage.objects
for delete to authenticated using(bucket_id='riwaq-announcements' and public.is_admin());

-- ===== NEW ACADEMIC STRUCTURE =====

-- ===============================================================
-- v31 additive academic structure: no removal or automatic migration.
-- ===============================================================
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS phone text NOT NULL DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS study_shift text CHECK (study_shift IS NULL OR study_shift IN ('morning','evening'));

CREATE TABLE IF NOT EXISTS public.academic_departments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 name text NOT NULL UNIQUE CHECK (char_length(trim(name)) BETWEEN 2 AND 110),
 active boolean NOT NULL DEFAULT true,
 sort_order integer NOT NULL DEFAULT 0,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.academic_stages (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 department_id uuid NOT NULL REFERENCES public.academic_departments(id) ON DELETE RESTRICT,
 name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 60),
 active boolean NOT NULL DEFAULT true,
 sort_order integer NOT NULL DEFAULT 0,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(department_id,name)
);
CREATE TABLE IF NOT EXISTS public.academic_groups (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 stage_id uuid NOT NULL REFERENCES public.academic_stages(id) ON DELETE RESTRICT,
 code text NOT NULL CHECK (code ~ '^[A-Z0-9_-]{1,15}$'),
 shift text NOT NULL CHECK(shift IN ('morning','evening')),
 active boolean NOT NULL DEFAULT true,
 sort_order integer NOT NULL DEFAULT 0,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(stage_id,shift,code)
);
-- These new columns do not replace existing group_code or department text.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS academic_department_id uuid REFERENCES public.academic_departments(id) ON DELETE SET NULL;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS academic_stage_id uuid REFERENCES public.academic_stages(id) ON DELETE SET NULL;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS academic_group_id uuid REFERENCES public.academic_groups(id) ON DELETE SET NULL;

-- Prepare optional links for future academic content migration. Legacy records remain global.
ALTER TABLE public.subjects ADD COLUMN IF NOT EXISTS academic_department_id uuid REFERENCES public.academic_departments(id) ON DELETE SET NULL;
ALTER TABLE public.subjects ADD COLUMN IF NOT EXISTS academic_stage_id uuid REFERENCES public.academic_stages(id) ON DELETE SET NULL;
ALTER TABLE public.weekly_schedule_slots ADD COLUMN IF NOT EXISTS academic_group_id uuid REFERENCES public.academic_groups(id) ON DELETE SET NULL;
ALTER TABLE public.schedule_events ADD COLUMN IF NOT EXISTS academic_group_id uuid REFERENCES public.academic_groups(id) ON DELETE SET NULL;

ALTER TABLE public.academic_departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_stages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.academic_groups ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "riwaq31 public departments" ON public.academic_departments;
CREATE POLICY "riwaq31 public departments" ON public.academic_departments FOR SELECT TO anon, authenticated USING(active);
DROP POLICY IF EXISTS "riwaq31 admin departments" ON public.academic_departments;
CREATE POLICY "riwaq31 admin departments" ON public.academic_departments FOR ALL TO authenticated USING(public.is_admin()) WITH CHECK(public.is_admin());
DROP POLICY IF EXISTS "riwaq31 public stages" ON public.academic_stages;
CREATE POLICY "riwaq31 public stages" ON public.academic_stages FOR SELECT TO anon, authenticated USING(active);
DROP POLICY IF EXISTS "riwaq31 admin stages" ON public.academic_stages;
CREATE POLICY "riwaq31 admin stages" ON public.academic_stages FOR ALL TO authenticated USING(public.is_admin()) WITH CHECK(public.is_admin());
DROP POLICY IF EXISTS "riwaq31 public groups" ON public.academic_groups;
CREATE POLICY "riwaq31 public groups" ON public.academic_groups FOR SELECT TO anon, authenticated USING(active);
DROP POLICY IF EXISTS "riwaq31 admin groups" ON public.academic_groups;
CREATE POLICY "riwaq31 admin groups" ON public.academic_groups FOR ALL TO authenticated USING(public.is_admin()) WITH CHECK(public.is_admin());

GRANT SELECT ON public.academic_departments,public.academic_stages,public.academic_groups TO anon,authenticated;
GRANT INSERT,UPDATE,DELETE ON public.academic_departments,public.academic_stages,public.academic_groups TO authenticated;

-- Admin's own-profile update: old v18 rule restricts student role; this preserves it.
DROP POLICY IF EXISTS "Riwaq admin updates own profile details" ON public.profiles;
CREATE POLICY "Riwaq admin updates own profile details" ON public.profiles FOR UPDATE TO authenticated
USING(id=auth.uid() AND public.is_admin())
WITH CHECK(id=auth.uid() AND role='admin' AND public.is_admin());
-- RIWAQ v32 SECURITY PATCH -- REVIEW BEFORE RUNNING
-- Additive hardening. Back up the project before applying. Does NOT delete student data.
-- Intended to run using Supabase SQL Editor as DB owner; test in a staging project first.
-- Prevent a signed-in browser client from changing its own role or spoofing the stored email.
-- The dashboard owner (SQL Editor / service role with no auth.uid()) can still migrate role/email.
CREATE OR REPLACE FUNCTION public.riwaq_guard_profile_sensitive_columns()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.role IS DISTINCT FROM OLD.role OR NEW.email IS DISTINCT FROM OLD.email THEN
      RAISE EXCEPTION 'You cannot change account identity, role or email through profile updates.' USING ERRCODE='42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS riwaq_guard_profile_sensitive_columns ON public.profiles;
CREATE TRIGGER riwaq_guard_profile_sensitive_columns
BEFORE UPDATE ON public.profiles FOR EACH ROW
EXECUTE FUNCTION public.riwaq_guard_profile_sensitive_columns();
-- Allow both owners of student accounts and the owner admin to edit their own normal profile columns.
-- The trigger above blocks changes to email, role, and identity.
DROP POLICY IF EXISTS "Users can update own profile details" ON public.profiles;
CREATE POLICY "Users can update own profile details" ON public.profiles
FOR UPDATE TO authenticated USING(id=auth.uid()) WITH CHECK(id=auth.uid());
DROP POLICY IF EXISTS "Riwaq admin updates own profile details" ON public.profiles;
-- Limit the public exposed auth activity tables to their RLS rules; do not disable RLS.
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_activity ENABLE ROW LEVEL SECURITY;
-- Server-side profile academic references must remain internally consistent.
CREATE OR REPLACE FUNCTION public.riwaq_validate_study_selection()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE ok boolean;
BEGIN
 IF NEW.academic_department_id IS NULL AND NEW.academic_stage_id IS NULL AND NEW.academic_group_id IS NULL THEN RETURN NEW; END IF;
 IF NEW.academic_department_id IS NULL OR NEW.academic_stage_id IS NULL OR NEW.academic_group_id IS NULL OR NEW.study_shift IS NULL THEN
   RAISE EXCEPTION 'Incomplete academic selection' USING ERRCODE='23514';
 END IF;
 SELECT EXISTS (
 SELECT 1 FROM public.academic_groups g JOIN public.academic_stages s ON s.id=g.stage_id
 JOIN public.academic_departments d ON d.id=s.department_id
 WHERE g.id=NEW.academic_group_id AND s.id=NEW.academic_stage_id AND d.id=NEW.academic_department_id
 AND g.shift=NEW.study_shift AND g.active AND s.active AND d.active
 ) INTO ok;
 IF NOT ok THEN RAISE EXCEPTION 'Academic selection does not match available groups' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS riwaq_validate_study_selection ON public.profiles;
CREATE TRIGGER riwaq_validate_study_selection
BEFORE INSERT OR UPDATE OF academic_department_id,academic_stage_id,academic_group_id,study_shift
ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.riwaq_validate_study_selection();

-- Ensure new accounts created with the first-visit form retain their academic choice even
-- when email confirmation postpones the first session. Metadata is verified server-side.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE did uuid; sid uuid; gid uuid; sh text; valid_selection boolean := false;
BEGIN
  IF coalesce(new.raw_user_meta_data->>'academic_department_id','') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND coalesce(new.raw_user_meta_data->>'academic_stage_id','') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    AND coalesce(new.raw_user_meta_data->>'academic_group_id','') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  THEN
    did:=(new.raw_user_meta_data->>'academic_department_id')::uuid;
    sid:=(new.raw_user_meta_data->>'academic_stage_id')::uuid;
    gid:=(new.raw_user_meta_data->>'academic_group_id')::uuid;
    sh:=new.raw_user_meta_data->>'study_shift';
    SELECT EXISTS (SELECT 1 FROM public.academic_groups g JOIN public.academic_stages s ON s.id=g.stage_id
    JOIN public.academic_departments d ON d.id=s.department_id WHERE d.id=did AND s.id=sid AND g.id=gid
    AND g.shift=sh AND d.active AND s.active AND g.active) INTO valid_selection;
  END IF;
  INSERT INTO public.profiles(id,display_name,email,department,group_code,role,
    academic_department_id,academic_stage_id,academic_group_id,study_shift)
  VALUES(new.id,
    left(coalesce(nullif(new.raw_user_meta_data->>'display_name',''),split_part(coalesce(new.email,'student'),'@',1)),80),
    coalesce(new.email,''),'',
    CASE WHEN new.raw_user_meta_data->>'group_code' IN ('A','B','C','D') THEN new.raw_user_meta_data->>'group_code' ELSE NULL END,
    'student',
    CASE WHEN valid_selection THEN did ELSE NULL END,
    CASE WHEN valid_selection THEN sid ELSE NULL END,
    CASE WHEN valid_selection THEN gid ELSE NULL END,
    CASE WHEN valid_selection THEN sh ELSE NULL END)
  ON CONFLICT(id) DO UPDATE SET email=EXCLUDED.email;
  RETURN new;
END;
$$;
-- Original auth.users trigger calls public.handle_new_user() by name, no second trigger needed.
-- Supabase dashboard settings: enable email confirmation, CAPTCHA for sign-up where suitable,
-- strong passwords, rate limits, MFA for owner accounts. Never put service_role keys in JS.
-- Further security work: independent roles/permissions need a separate migration and threat review.



-- ========================================================================
-- RIWAQ v34 REPAIR: create verified legacy academic scope and map content.
-- Run ONLY against a backed-up clone first. No DROP TABLE, no mass delete.
-- This patch assumes earlier original records are for Cybersecurity / 2 / Morning.
-- It does not overwrite records already assigned to another department.
-- ========================================================================
CREATE TABLE IF NOT EXISTS public.riwaq_schema_migrations (
 migration_key text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.subjects ADD COLUMN IF NOT EXISTS study_shift text;
ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS academic_department_id uuid REFERENCES public.academic_departments(id) ON DELETE SET NULL;
ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS academic_stage_id uuid REFERENCES public.academic_stages(id) ON DELETE SET NULL;
ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS study_shift text;
ALTER TABLE public.weekly_schedule_slots ADD COLUMN IF NOT EXISTS academic_department_id uuid REFERENCES public.academic_departments(id) ON DELETE SET NULL;
ALTER TABLE public.weekly_schedule_slots ADD COLUMN IF NOT EXISTS academic_stage_id uuid REFERENCES public.academic_stages(id) ON DELETE SET NULL;
ALTER TABLE public.weekly_schedule_slots ADD COLUMN IF NOT EXISTS study_shift text;
ALTER TABLE public.schedule_events ADD COLUMN IF NOT EXISTS academic_department_id uuid REFERENCES public.academic_departments(id) ON DELETE SET NULL;
ALTER TABLE public.schedule_events ADD COLUMN IF NOT EXISTS academic_stage_id uuid REFERENCES public.academic_stages(id) ON DELETE SET NULL;
ALTER TABLE public.schedule_events ADD COLUMN IF NOT EXISTS study_shift text;
-- The schema may already have the following columns; preserve them.
ALTER TABLE public.weekly_schedule_slots ADD COLUMN IF NOT EXISTS academic_group_id uuid REFERENCES public.academic_groups(id) ON DELETE SET NULL;
ALTER TABLE public.schedule_events ADD COLUMN IF NOT EXISTS academic_group_id uuid REFERENCES public.academic_groups(id) ON DELETE SET NULL;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS academic_department_id uuid REFERENCES public.academic_departments(id) ON DELETE SET NULL;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS academic_stage_id uuid REFERENCES public.academic_stages(id) ON DELETE SET NULL;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS academic_group_id uuid REFERENCES public.academic_groups(id) ON DELETE SET NULL;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS study_shift text;
DO $riwaq$
DECLARE did uuid; sid uuid; sname text; g text; gid uuid; num integer;
BEGIN
 -- Exact canonical department is created even if another differently spelled entry exists.
 INSERT INTO public.academic_departments(name,active,sort_order)
 VALUES ('هندسة الأمن السيبراني',true,1)
 ON CONFLICT(name) DO NOTHING;
 SELECT id INTO did FROM public.academic_departments WHERE name='هندسة الأمن السيبراني';
 IF did IS NULL THEN RAISE EXCEPTION 'Unable to create Cybersecurity department'; END IF;
 FOREACH sname IN ARRAY ARRAY['الأولى','الثانية','الثالثة','الرابعة'] LOOP
   INSERT INTO public.academic_stages(department_id,name,active,sort_order)
   VALUES(did,sname,true,array_position(ARRAY['الأولى','الثانية','الثالثة','الرابعة'],sname))
   ON CONFLICT(department_id,name) DO NOTHING;
 END LOOP;
 SELECT id INTO sid FROM public.academic_stages WHERE department_id=did AND name='الثانية';
 FOREACH g IN ARRAY ARRAY['A','B','C','D'] LOOP
   INSERT INTO public.academic_groups(stage_id,code,shift,active,sort_order)
   VALUES(sid,g,'morning',true,ascii(g)-64)
   ON CONFLICT(stage_id,shift,code) DO NOTHING;
 END LOOP;
 -- Existing unassigned legacy content belongs to this path as confirmed by the owner.
 -- Rows explicitly assigned to another department are never modified.
 UPDATE public.subjects SET academic_department_id=did,academic_stage_id=sid,study_shift='morning'
 WHERE academic_department_id IS NULL AND academic_stage_id IS NULL AND study_shift IS NULL
 AND NOT EXISTS (SELECT 1 FROM public.riwaq_schema_migrations WHERE migration_key='legacy_scope_verified_v34');
 UPDATE public.notes n SET academic_department_id=did,academic_stage_id=sid,study_shift='morning'
 FROM public.subjects s
 WHERE n.subject_id=s.id AND s.academic_department_id=did AND s.academic_stage_id=sid
 AND n.academic_department_id IS NULL AND n.academic_stage_id IS NULL
 AND NOT EXISTS (SELECT 1 FROM public.riwaq_schema_migrations WHERE migration_key='legacy_scope_verified_v34');
 UPDATE public.weekly_schedule_slots w SET academic_department_id=did,academic_stage_id=sid,
  study_shift='morning', academic_group_id=(SELECT ag.id FROM public.academic_groups ag WHERE ag.stage_id=sid AND ag.shift='morning' AND ag.code=upper(w.group_code) LIMIT 1)
 WHERE w.academic_department_id IS NULL AND w.academic_stage_id IS NULL AND w.study_shift IS NULL
 AND NOT EXISTS (SELECT 1 FROM public.riwaq_schema_migrations WHERE migration_key='legacy_scope_verified_v34');
 UPDATE public.schedule_events e SET academic_department_id=did,academic_stage_id=sid,
  study_shift='morning',academic_group_id=(SELECT ag.id FROM public.academic_groups ag WHERE ag.stage_id=sid AND ag.shift='morning' AND ag.code=upper(e.group_code) LIMIT 1)
 WHERE e.academic_department_id IS NULL AND e.academic_stage_id IS NULL AND e.study_shift IS NULL
 AND NOT EXISTS (SELECT 1 FROM public.riwaq_schema_migrations WHERE migration_key='legacy_scope_verified_v34');
 -- Existing student selections based on an old A-D code, only when not previously configured.
 UPDATE public.profiles p SET academic_department_id=did,academic_stage_id=sid,
  study_shift='morning',academic_group_id=ag.id
 FROM public.academic_groups ag
 WHERE ag.stage_id=sid AND ag.shift='morning' AND upper(p.group_code)=ag.code
 AND p.academic_department_id IS NULL AND p.academic_stage_id IS NULL
 AND NOT EXISTS (SELECT 1 FROM public.riwaq_schema_migrations WHERE migration_key='legacy_scope_verified_v34');
 INSERT INTO public.riwaq_schema_migrations(migration_key)
 VALUES('legacy_scope_verified_v34') ON CONFLICT DO NOTHING;
END $riwaq$;
CREATE INDEX IF NOT EXISTS riwaq_v34_subject_scope ON public.subjects(academic_department_id,academic_stage_id,study_shift);
CREATE INDEX IF NOT EXISTS riwaq_v34_note_scope ON public.notes(academic_department_id,academic_stage_id,study_shift);
CREATE INDEX IF NOT EXISTS riwaq_v34_event_scope ON public.schedule_events(academic_department_id,academic_stage_id,study_shift);
CREATE INDEX IF NOT EXISTS riwaq_v34_week_scope ON public.weekly_schedule_slots(academic_department_id,academic_stage_id,study_shift);
-- Independent verification: group and content counts (does not show personal data).
SELECT d.name AS department,s.name AS stage,g.shift,g.code FROM public.academic_departments d
JOIN public.academic_stages s ON s.department_id=d.id
JOIN public.academic_groups g ON g.stage_id=s.id
WHERE d.name='هندسة الأمن السيبراني' AND s.name='الثانية' AND g.shift='morning' ORDER BY g.code;
SELECT 'subjects' AS kind,count(*)::integer AS rows FROM public.subjects WHERE academic_department_id IS NOT NULL
UNION ALL SELECT 'notes',count(*) FROM public.notes WHERE academic_department_id IS NOT NULL
UNION ALL SELECT 'weekly',count(*) FROM public.weekly_schedule_slots WHERE academic_department_id IS NOT NULL
UNION ALL SELECT 'events',count(*) FROM public.schedule_events WHERE academic_department_id IS NOT NULL;

-- >>>>>>>>>>>>> END v34 baseline <<<<<<<<<<<<<


-- >>>>>>>>>>>>> BEGIN v36 colors <<<<<<<<<<<<<
-- Riwaq v36: additive only. Backup before running on a test database.
ALTER TABLE IF EXISTS public.weekly_schedule_slots ADD COLUMN IF NOT EXISTS card_color text;
DO $$ BEGIN IF to_regclass('public.weekly_schedule_slots') IS NOT NULL THEN
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conname='riwaq_weekly_card_color_safe') THEN
    ALTER TABLE public.weekly_schedule_slots ADD CONSTRAINT riwaq_weekly_card_color_safe
      CHECK(card_color IS NULL OR card_color ~ '^#[0-9A-Fa-f]{6}$');
  END IF;
END IF; END $$;
-- >>>>>>>>>>>>> END v36 colors <<<<<<<<<<<<<


-- >>>>>>>>>>>>> BEGIN v41 attachments <<<<<<<<<<<<<
-- Riwaq v41 — optional. RUN ON A TEST COPY FIRST.
-- Supports public attachments for announcements, notices, assignments and exams.
-- Files are public to anyone with the file URL; do not upload private material.
DO $$ BEGIN
  IF to_regclass('public.schedule_events') IS NULL OR to_regprocedure('public.is_admin()') IS NULL THEN
    RAISE EXCEPTION 'Missing schedule_events / is_admin; original Riwaq DB setup required';
  END IF;
END $$;
CREATE TABLE IF NOT EXISTS public.event_attachments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 event_id uuid NOT NULL REFERENCES public.schedule_events(id) ON DELETE CASCADE,
 label text NOT NULL CHECK (char_length(label) BETWEEN 1 AND 150),
 url text NOT NULL CHECK (char_length(url) <= 2000 AND url ~ '^https://'),
 storage_path text,
 file_type text CHECK (file_type IS NULL OR file_type IN ('image','pdf','link')),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS event_attachments_event_idx ON public.event_attachments(event_id);
ALTER TABLE public.event_attachments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS riwaq_event_attachments_public_read ON public.event_attachments;
CREATE POLICY riwaq_event_attachments_public_read ON public.event_attachments FOR SELECT TO anon,authenticated
USING (EXISTS (SELECT 1 FROM public.schedule_events e WHERE e.id=event_id AND e.is_visible=true));
DROP POLICY IF EXISTS riwaq_event_attachments_admin_read ON public.event_attachments;
CREATE POLICY riwaq_event_attachments_admin_read ON public.event_attachments FOR SELECT TO authenticated USING (public.is_admin());
DROP POLICY IF EXISTS riwaq_event_attachments_admin_insert ON public.event_attachments;
CREATE POLICY riwaq_event_attachments_admin_insert ON public.event_attachments FOR INSERT TO authenticated WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS riwaq_event_attachments_admin_delete ON public.event_attachments;
CREATE POLICY riwaq_event_attachments_admin_delete ON public.event_attachments FOR DELETE TO authenticated USING (public.is_admin());
INSERT INTO storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
 VALUES ('riwaq-event-attachments','riwaq-event-attachments',true,10485760,ARRAY['image/jpeg','image/png','image/webp','application/pdf'])
 ON CONFLICT(id) DO UPDATE SET public=true,file_size_limit=EXCLUDED.file_size_limit,allowed_mime_types=EXCLUDED.allowed_mime_types;
DROP POLICY IF EXISTS riwaq_event_files_public_read ON storage.objects;
CREATE POLICY riwaq_event_files_public_read ON storage.objects FOR SELECT TO anon,authenticated USING (bucket_id='riwaq-event-attachments');
DROP POLICY IF EXISTS riwaq_event_files_admin_upload ON storage.objects;
CREATE POLICY riwaq_event_files_admin_upload ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id='riwaq-event-attachments' AND public.is_admin());
DROP POLICY IF EXISTS riwaq_event_files_admin_delete ON storage.objects;
CREATE POLICY riwaq_event_files_admin_delete ON storage.objects FOR DELETE TO authenticated USING (bucket_id='riwaq-event-attachments' AND public.is_admin());
-- >>>>>>>>>>>>> END v41 attachments <<<<<<<<<<<<<


-- >>>>>>>>>>>>> BEGIN v43 owner + universities <<<<<<<<<<<<<
-- Riwaq v43 OPTIONAL. Use only on a staging copy first, then after a verified backup.
-- Replace YOUR_OWNER_EMAIL_HERE with the verified owner's auth email.
-- Does not delete existing departments, students, materials, or accounts.
CREATE TABLE IF NOT EXISTS public.riwaq_site_owner (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE RESTRICT,
  registered_at timestamptz NOT NULL DEFAULT now()
);
CREATE OR REPLACE FUNCTION public.riwaq_is_owner()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT EXISTS (SELECT 1 FROM public.riwaq_site_owner o WHERE o.user_id = (SELECT auth.uid())); $$;
REVOKE ALL ON FUNCTION public.riwaq_is_owner() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.riwaq_is_owner() TO authenticated;
-- If an owner already exists, leave it unchanged. For a fresh project, fill in
-- the email below once (never a service-role key) and re-run the script.
DO $riwaq_owner$
DECLARE target_email text := 'YOUR_OWNER_EMAIL_HERE'; target_id uuid;
BEGIN
 IF EXISTS (SELECT 1 FROM public.riwaq_site_owner) THEN
   RAISE NOTICE 'Owner already registered; preserving existing owner.';
 ELSIF target_email = 'YOUR_OWNER_EMAIL_HERE' THEN
   RAISE NOTICE 'No owner configured yet. Change YOUR_OWNER_EMAIL_HERE after creating the owner Auth account.';
 ELSE
   SELECT id INTO target_id FROM auth.users WHERE lower(email)=lower(target_email) LIMIT 1;
   IF target_id IS NULL THEN RAISE EXCEPTION 'Owner email is not registered in Auth; no changes in this transaction.'; END IF;
   INSERT INTO public.riwaq_site_owner(user_id) VALUES(target_id) ON CONFLICT DO NOTHING;
 END IF;
END $riwaq_owner$;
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
-- >>>>>>>>>>>>> END v43 owner + universities <<<<<<<<<<<<<


-- >>>>>>>>>>>>> BEGIN v43 private feedback <<<<<<<<<<<<<
-- Riwaq v43 OPTIONAL — test on a copy and backup first.
-- Private report images. Only signed-in users can upload to their own user-id folder.
-- Only the uploader and an admin can read them; anon submissions remain text-only.
DO $$ BEGIN
  IF to_regclass('public.student_suggestions') IS NULL OR to_regprocedure('public.is_admin()') IS NULL THEN
    RAISE EXCEPTION 'Riwaq student_suggestions and is_admin must exist first';
  END IF;
END $$;
ALTER TABLE public.student_suggestions ADD COLUMN IF NOT EXISTS screenshot_path text;
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES('riwaq-feedback-private','riwaq-feedback-private',false,3145728,ARRAY['image/png','image/jpeg','image/webp'])
ON CONFLICT(id) DO UPDATE SET public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
DROP POLICY IF EXISTS riwaq_feedback_user_upload_v43 ON storage.objects;
CREATE POLICY riwaq_feedback_user_upload_v43 ON storage.objects FOR INSERT TO authenticated
WITH CHECK(bucket_id='riwaq-feedback-private' AND (storage.foldername(name))[1]=auth.uid()::text);
DROP POLICY IF EXISTS riwaq_feedback_owner_read_v43 ON storage.objects;
CREATE POLICY riwaq_feedback_owner_read_v43 ON storage.objects FOR SELECT TO authenticated
USING(bucket_id='riwaq-feedback-private' AND ((storage.foldername(name))[1]=auth.uid()::text OR public.is_admin()));
DROP POLICY IF EXISTS riwaq_feedback_owner_delete_v43 ON storage.objects;
CREATE POLICY riwaq_feedback_owner_delete_v43 ON storage.objects FOR DELETE TO authenticated
USING(bucket_id='riwaq-feedback-private' AND ((storage.foldername(name))[1]=auth.uid()::text OR public.is_admin()));
-- >>>>>>>>>>>>> END v43 private feedback <<<<<<<<<<<<<


-- >>>>>>>>>>>>> BEGIN v45 university media <<<<<<<<<<<<<
-- Optional migration for v45. Requires v43 owner/university migration first.
-- Backup and test in staging before production. Does not delete data.
ALTER TABLE public.riwaq_universities ADD COLUMN IF NOT EXISTS image_url text;
ALTER TABLE public.riwaq_universities ADD COLUMN IF NOT EXISTS icon_url text;
ALTER TABLE public.riwaq_universities DROP CONSTRAINT IF EXISTS riwaq_univ_image_https_v45;
ALTER TABLE public.riwaq_universities ADD CONSTRAINT riwaq_univ_image_https_v45 CHECK (image_url IS NULL OR image_url ~ '^https://');
ALTER TABLE public.riwaq_universities DROP CONSTRAINT IF EXISTS riwaq_univ_icon_https_v45;
ALTER TABLE public.riwaq_universities ADD CONSTRAINT riwaq_univ_icon_https_v45 CHECK (icon_url IS NULL OR icon_url ~ '^https://');
-- >>>>>>>>>>>>> END v45 university media <<<<<<<<<<<<<


-- >>>>>>>>>>>>> BEGIN v46 extensions <<<<<<<<<<<<<
-- Riwaq v46 — OPTIONAL EXTENSIONS. Apply ONCE on staging after a verified backup.
-- Requires v43 OWNER schema; does not delete student records / notes / classes.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
-- Each department belongs to one university. Existing legacy departments are assigned to Sheikh Al-Tusi.
ALTER TABLE public.academic_departments ADD COLUMN IF NOT EXISTS university_id uuid REFERENCES public.riwaq_universities(id) ON DELETE RESTRICT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS university_id uuid REFERENCES public.riwaq_universities(id) ON DELETE SET NULL;
UPDATE public.academic_departments SET university_id=(SELECT id FROM public.riwaq_universities WHERE name='جامعة الشيخ الطوسي' LIMIT 1) WHERE university_id IS NULL;
-- Default new departments to the primary institution for older admin forms; new UI can override.
CREATE OR REPLACE FUNCTION public.riwaq_default_department_university() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
 IF NEW.university_id IS NULL THEN SELECT id INTO NEW.university_id FROM public.riwaq_universities WHERE name='جامعة الشيخ الطوسي' LIMIT 1; END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS riwaq46_default_department_university ON public.academic_departments;
CREATE TRIGGER riwaq46_default_department_university BEFORE INSERT ON public.academic_departments FOR EACH ROW EXECUTE FUNCTION public.riwaq_default_department_university();
-- Permission assignments never change profiles.role; owner is the only grantor.
CREATE TABLE IF NOT EXISTS public.riwaq_delegations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 permission text NOT NULL CHECK(permission IN ('events','announcements','assignments','exams','timetable','rooms','materials','notes','review','reports')),
 university_id uuid REFERENCES public.riwaq_universities(id) ON DELETE RESTRICT,
 department_id uuid REFERENCES public.academic_departments(id) ON DELETE RESTRICT,
 stage_id uuid REFERENCES public.academic_stages(id) ON DELETE RESTRICT,
 shift text CHECK(shift IS NULL OR shift IN ('morning','evening')),
 group_code text CHECK(group_code IS NULL OR group_code ~ '^[A-Z0-9_-]{1,15}$'),
 enabled boolean NOT NULL DEFAULT true,
 can_create boolean NOT NULL DEFAULT true, can_update boolean NOT NULL DEFAULT true, can_delete boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(user_id,permission,university_id,department_id,stage_id,shift,group_code)
);
CREATE INDEX IF NOT EXISTS riwaq_delegate_user_idx ON public.riwaq_delegations(user_id,permission) WHERE enabled;
CREATE OR REPLACE FUNCTION public.riwaq_can(p_permission text,p_university uuid DEFAULT NULL,p_department uuid DEFAULT NULL,p_stage uuid DEFAULT NULL,p_shift text DEFAULT NULL,p_group text DEFAULT NULL)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT public.riwaq_is_owner() OR EXISTS(
 SELECT 1 FROM public.riwaq_delegations d WHERE d.user_id=(SELECT auth.uid()) AND d.enabled AND d.permission=p_permission
 AND (d.university_id IS NULL OR d.university_id=p_university)
 AND (d.department_id IS NULL OR d.department_id=p_department)
 AND (d.stage_id IS NULL OR d.stage_id=p_stage)
 AND (d.shift IS NULL OR d.shift=p_shift)
 AND (d.group_code IS NULL OR d.group_code=p_group));
$$;
CREATE OR REPLACE FUNCTION public.riwaq_can_action(p_permission text,p_action text,p_university uuid DEFAULT NULL,p_department uuid DEFAULT NULL,p_stage uuid DEFAULT NULL,p_shift text DEFAULT NULL,p_group text DEFAULT NULL)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT public.riwaq_is_owner() OR EXISTS(
 SELECT 1 FROM public.riwaq_delegations d
 WHERE d.user_id=(SELECT auth.uid()) AND d.enabled AND d.permission=p_permission
 AND (CASE p_action WHEN 'create' THEN d.can_create WHEN 'update' THEN d.can_update WHEN 'delete' THEN d.can_delete ELSE false END)
 AND (d.university_id IS NULL OR d.university_id=p_university)
 AND (d.department_id IS NULL OR d.department_id=p_department)
 AND (d.stage_id IS NULL OR d.stage_id=p_stage)
 AND (d.shift IS NULL OR d.shift=p_shift)
 AND (d.group_code IS NULL OR d.group_code=p_group));
$$;
REVOKE ALL ON FUNCTION public.riwaq_can_action(text,text,uuid,uuid,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.riwaq_can_action(text,text,uuid,uuid,uuid,text,text) TO authenticated;
REVOKE ALL ON FUNCTION public.riwaq_can(text,uuid,uuid,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.riwaq_can(text,uuid,uuid,uuid,text,text) TO anon,authenticated;
ALTER TABLE public.riwaq_delegations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS riwaq46_owner_delegations ON public.riwaq_delegations;
CREATE POLICY riwaq46_owner_delegations ON public.riwaq_delegations FOR ALL TO authenticated USING(public.riwaq_is_owner()) WITH CHECK(public.riwaq_is_owner());
DROP POLICY IF EXISTS riwaq46_self_delegations ON public.riwaq_delegations;
CREATE POLICY riwaq46_self_delegations ON public.riwaq_delegations FOR SELECT TO authenticated USING(user_id=auth.uid());
GRANT SELECT,INSERT,UPDATE,DELETE ON public.riwaq_delegations TO authenticated;
-- Separate content storage; no unreviewed grants to existing academic tables.
CREATE TABLE IF NOT EXISTS public.riwaq_posts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 kind text NOT NULL CHECK(kind IN ('event','announcement','old_exam','resource','exam_alert')),
 title text NOT NULL CHECK(length(trim(title)) BETWEEN 2 AND 180),
 body text NOT NULL DEFAULT '',
 link_url text CHECK(link_url IS NULL OR link_url ~ '^https://'),
 link_label text NOT NULL DEFAULT 'عرض التفاصيل',
 link_icon text NOT NULL DEFAULT '↗',
 button_style text NOT NULL DEFAULT 'primary' CHECK(button_style IN ('primary','secondary','outline')),
 image_url text CHECK(image_url IS NULL OR image_url ~ '^https://'),
 file_url text CHECK(file_url IS NULL OR file_url ~ '^https://'),
 university_id uuid REFERENCES public.riwaq_universities(id) ON DELETE RESTRICT,
 department_id uuid REFERENCES public.academic_departments(id) ON DELETE RESTRICT,
 stage_id uuid REFERENCES public.academic_stages(id) ON DELETE RESTRICT,
 shift text CHECK(shift IS NULL OR shift IN ('morning','evening')),
 group_code text CHECK(group_code IS NULL OR group_code ~ '^[A-Z0-9_-]{1,15}$'),
 publish_at timestamptz, expires_at timestamptz,
 pinned boolean NOT NULL DEFAULT false,
 published boolean NOT NULL DEFAULT false,
 created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK (expires_at IS NULL OR publish_at IS NULL OR expires_at>publish_at)
);
CREATE INDEX IF NOT EXISTS riwaq_posts_live_idx ON public.riwaq_posts(kind, published, publish_at);
CREATE OR REPLACE FUNCTION public.riwaq_post_permission(p_kind text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
 SELECT CASE WHEN p_kind IN ('event','old_exam','resource') THEN 'events' WHEN p_kind='exam_alert' THEN 'exams' ELSE 'announcements' END;
$$;
-- security definer function ONLY for scope lookup. All user-visible records are controlled with RLS.
ALTER TABLE public.riwaq_posts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS riwaq46_posts_read ON public.riwaq_posts;
CREATE POLICY riwaq46_posts_read ON public.riwaq_posts FOR SELECT TO anon,authenticated
 USING (published AND (publish_at IS NULL OR publish_at<=now()) AND (expires_at IS NULL OR expires_at>now())
 OR (auth.uid() IS NOT NULL AND public.riwaq_can(public.riwaq_post_permission(kind),university_id,department_id,stage_id,shift,group_code)));
DROP POLICY IF EXISTS riwaq46_posts_create ON public.riwaq_posts;
CREATE POLICY riwaq46_posts_create ON public.riwaq_posts FOR INSERT TO authenticated
 WITH CHECK (created_by=auth.uid() AND public.riwaq_can_action(public.riwaq_post_permission(kind),'create',university_id,department_id,stage_id,shift,group_code));
DROP POLICY IF EXISTS riwaq46_posts_modify ON public.riwaq_posts;
CREATE POLICY riwaq46_posts_modify ON public.riwaq_posts FOR UPDATE TO authenticated
 USING (public.riwaq_can_action(public.riwaq_post_permission(kind),'update',university_id,department_id,stage_id,shift,group_code))
 WITH CHECK (public.riwaq_can_action(public.riwaq_post_permission(kind),'update',university_id,department_id,stage_id,shift,group_code));
DROP POLICY IF EXISTS riwaq46_posts_delete ON public.riwaq_posts;
CREATE POLICY riwaq46_posts_delete ON public.riwaq_posts FOR DELETE TO authenticated
 USING(public.riwaq_can_action(public.riwaq_post_permission(kind),'delete',university_id,department_id,stage_id,shift,group_code));
GRANT SELECT ON public.riwaq_posts TO anon,authenticated;
GRANT INSERT,UPDATE,DELETE ON public.riwaq_posts TO authenticated;
-- Optional subject/note cover URLs; RLS for existing tables stays intact.
ALTER TABLE public.subjects ADD COLUMN IF NOT EXISTS cover_url text;
ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS cover_url text;
-- Non-sensitive metadata for rooms: only owner or scoped 'rooms' delegation may change.
CREATE TABLE IF NOT EXISTS public.riwaq_rooms (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL,
 university_id uuid REFERENCES public.riwaq_universities(id) ON DELETE RESTRICT,
 department_id uuid REFERENCES public.academic_departments(id) ON DELETE RESTRICT,
 capacity integer CHECK(capacity IS NULL OR capacity>0),
 notes text NOT NULL DEFAULT '', active boolean NOT NULL DEFAULT true);
ALTER TABLE public.riwaq_rooms ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS riwaq46_rooms_read ON public.riwaq_rooms;
CREATE POLICY riwaq46_rooms_read ON public.riwaq_rooms FOR SELECT TO anon,authenticated USING(active);
DROP POLICY IF EXISTS riwaq46_rooms_owner_read ON public.riwaq_rooms;
CREATE POLICY riwaq46_rooms_owner_read ON public.riwaq_rooms FOR SELECT TO authenticated USING(public.riwaq_is_owner());
DROP POLICY IF EXISTS riwaq46_rooms_insert ON public.riwaq_rooms;
CREATE POLICY riwaq46_rooms_insert ON public.riwaq_rooms FOR INSERT TO authenticated WITH CHECK(public.riwaq_can_action('rooms','create',university_id,department_id));
DROP POLICY IF EXISTS riwaq46_rooms_update ON public.riwaq_rooms;
CREATE POLICY riwaq46_rooms_update ON public.riwaq_rooms FOR UPDATE TO authenticated USING(public.riwaq_can_action('rooms','update',university_id,department_id)) WITH CHECK(public.riwaq_can_action('rooms','update',university_id,department_id));
DROP POLICY IF EXISTS riwaq46_rooms_delete ON public.riwaq_rooms;
CREATE POLICY riwaq46_rooms_delete ON public.riwaq_rooms FOR DELETE TO authenticated USING(public.riwaq_can_action('rooms','delete',university_id,department_id));
GRANT SELECT ON public.riwaq_rooms TO anon,authenticated;
GRANT INSERT,UPDATE,DELETE ON public.riwaq_rooms TO authenticated;
-- Ratings/requests: no arbitrary writing as another user.
CREATE TABLE IF NOT EXISTS public.riwaq_note_feedback (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 note_id uuid NOT NULL REFERENCES public.notes(id) ON DELETE CASCADE,
 user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
 stars smallint CHECK(stars IS NULL OR stars BETWEEN 1 AND 5),
 message text NOT NULL DEFAULT '', kind text NOT NULL DEFAULT 'rating' CHECK(kind IN ('rating','missing_request')),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(note_id,user_id,kind)
);
ALTER TABLE public.riwaq_note_feedback ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS riwaq46_note_feedback_self ON public.riwaq_note_feedback;
CREATE POLICY riwaq46_note_feedback_self ON public.riwaq_note_feedback FOR ALL TO authenticated USING(user_id=auth.uid() OR public.riwaq_is_owner()) WITH CHECK(user_id=auth.uid());
GRANT SELECT,INSERT,UPDATE,DELETE ON public.riwaq_note_feedback TO authenticated;
-- Storage: public announcements/events only. Never upload reports or private student photos here.
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types) VALUES('riwaq-public-media','riwaq-public-media',true,10485760,ARRAY['image/png','image/jpeg','image/webp','application/pdf']) ON CONFLICT(id) DO NOTHING;
DROP POLICY IF EXISTS riwaq46_public_media_read ON storage.objects;
CREATE POLICY riwaq46_public_media_read ON storage.objects FOR SELECT TO anon,authenticated USING(bucket_id='riwaq-public-media');
DROP POLICY IF EXISTS riwaq46_public_media_owner_upload ON storage.objects;
CREATE POLICY riwaq46_public_media_owner_upload ON storage.objects FOR INSERT TO authenticated WITH CHECK(bucket_id='riwaq-public-media' AND public.riwaq_is_owner());
DROP POLICY IF EXISTS riwaq46_public_media_owner_delete ON storage.objects;
CREATE POLICY riwaq46_public_media_owner_delete ON storage.objects FOR DELETE TO authenticated USING(bucket_id='riwaq-public-media' AND public.riwaq_is_owner());

-- Delegated modifications of EXISTING academic tables. The older admin policies remain intact.
-- Do not permit delegated profile/role updates, account deletion, site settings or university changes.
ALTER TABLE public.subjects ADD COLUMN IF NOT EXISTS university_id uuid;
ALTER TABLE public.subjects ADD COLUMN IF NOT EXISTS academic_department_id uuid;
ALTER TABLE public.subjects ADD COLUMN IF NOT EXISTS academic_stage_id uuid;
ALTER TABLE public.subjects ADD COLUMN IF NOT EXISTS study_shift text;
ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS university_id uuid;
ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS academic_department_id uuid;
ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS academic_stage_id uuid;
ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS study_shift text;
ALTER TABLE public.schedule_events ADD COLUMN IF NOT EXISTS university_id uuid;
ALTER TABLE public.schedule_events ADD COLUMN IF NOT EXISTS academic_department_id uuid;
ALTER TABLE public.schedule_events ADD COLUMN IF NOT EXISTS academic_stage_id uuid;
ALTER TABLE public.schedule_events ADD COLUMN IF NOT EXISTS study_shift text;
ALTER TABLE public.weekly_schedule_slots ADD COLUMN IF NOT EXISTS university_id uuid;
ALTER TABLE public.weekly_schedule_slots ADD COLUMN IF NOT EXISTS academic_department_id uuid;
ALTER TABLE public.weekly_schedule_slots ADD COLUMN IF NOT EXISTS academic_stage_id uuid;
ALTER TABLE public.weekly_schedule_slots ADD COLUMN IF NOT EXISTS study_shift text;
-- Populate university IDs of legacy academic records only when their department is known.
-- Existing unscoped global records stay global rather than being assigned arbitrarily.
UPDATE public.subjects s SET university_id=d.university_id FROM public.academic_departments d
 WHERE s.academic_department_id=d.id AND s.university_id IS NULL AND d.university_id IS NOT NULL;
UPDATE public.notes n SET university_id=d.university_id FROM public.academic_departments d
 WHERE n.academic_department_id=d.id AND n.university_id IS NULL AND d.university_id IS NOT NULL;
UPDATE public.schedule_events e SET university_id=d.university_id FROM public.academic_departments d
 WHERE e.academic_department_id=d.id AND e.university_id IS NULL AND d.university_id IS NOT NULL;
UPDATE public.weekly_schedule_slots w SET university_id=d.university_id FROM public.academic_departments d
 WHERE w.academic_department_id=d.id AND w.university_id IS NULL AND d.university_id IS NOT NULL;
DROP POLICY IF EXISTS riwaq46_delegate_subject_insert ON public.subjects;
CREATE POLICY riwaq46_delegate_subject_insert ON public.subjects FOR INSERT TO authenticated WITH CHECK(public.riwaq_can_action('materials','create',university_id,academic_department_id,academic_stage_id,study_shift,NULL));
DROP POLICY IF EXISTS riwaq46_delegate_subject_update ON public.subjects;
CREATE POLICY riwaq46_delegate_subject_update ON public.subjects FOR UPDATE TO authenticated USING(public.riwaq_can_action('materials','update',university_id,academic_department_id,academic_stage_id,study_shift,NULL)) WITH CHECK(public.riwaq_can_action('materials','update',university_id,academic_department_id,academic_stage_id,study_shift,NULL));
DROP POLICY IF EXISTS riwaq46_delegate_subject_delete ON public.subjects;
CREATE POLICY riwaq46_delegate_subject_delete ON public.subjects FOR DELETE TO authenticated USING(public.riwaq_can_action('materials','delete',university_id,academic_department_id,academic_stage_id,study_shift,NULL));
DROP POLICY IF EXISTS riwaq46_delegate_notes_insert ON public.notes;
CREATE POLICY riwaq46_delegate_notes_insert ON public.notes FOR INSERT TO authenticated WITH CHECK(public.riwaq_can_action('notes','create',university_id,academic_department_id,academic_stage_id,study_shift,NULL));
DROP POLICY IF EXISTS riwaq46_delegate_notes_update ON public.notes;
CREATE POLICY riwaq46_delegate_notes_update ON public.notes FOR UPDATE TO authenticated USING(public.riwaq_can_action('notes','update',university_id,academic_department_id,academic_stage_id,study_shift,NULL)) WITH CHECK(public.riwaq_can_action('notes','update',university_id,academic_department_id,academic_stage_id,study_shift,NULL));
DROP POLICY IF EXISTS riwaq46_delegate_notes_delete ON public.notes;
CREATE POLICY riwaq46_delegate_notes_delete ON public.notes FOR DELETE TO authenticated USING(public.riwaq_can_action('notes','delete',university_id,academic_department_id,academic_stage_id,study_shift,NULL));
DROP POLICY IF EXISTS riwaq46_delegate_weekly_insert ON public.weekly_schedule_slots;
CREATE POLICY riwaq46_delegate_weekly_insert ON public.weekly_schedule_slots FOR INSERT TO authenticated WITH CHECK(public.riwaq_can_action('timetable','create',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq46_delegate_weekly_update ON public.weekly_schedule_slots;
CREATE POLICY riwaq46_delegate_weekly_update ON public.weekly_schedule_slots FOR UPDATE TO authenticated USING(public.riwaq_can_action('timetable','update',university_id,academic_department_id,academic_stage_id,study_shift,group_code)) WITH CHECK(public.riwaq_can_action('timetable','update',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq46_delegate_weekly_delete ON public.weekly_schedule_slots;
CREATE POLICY riwaq46_delegate_weekly_delete ON public.weekly_schedule_slots FOR DELETE TO authenticated USING(public.riwaq_can_action('timetable','delete',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq46_delegate_event_insert ON public.schedule_events;
CREATE POLICY riwaq46_delegate_event_insert ON public.schedule_events FOR INSERT TO authenticated WITH CHECK(public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'create',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq46_delegate_event_update ON public.schedule_events;
CREATE POLICY riwaq46_delegate_event_update ON public.schedule_events FOR UPDATE TO authenticated USING(public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'update',university_id,academic_department_id,academic_stage_id,study_shift,group_code)) WITH CHECK(public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'update',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq46_delegate_event_delete ON public.schedule_events;
CREATE POLICY riwaq46_delegate_event_delete ON public.schedule_events FOR DELETE TO authenticated USING(public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'delete',university_id,academic_department_id,academic_stage_id,study_shift,group_code));


-- Weekly classroom conflict check: day, time, group/room; OFF/breaks may have no times.
CREATE OR REPLACE FUNCTION public.riwaq_guard_weekly_slot() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 IF NEW.slot_type<>'lecture' THEN
   NEW.start_time=NULL;NEW.end_time=NULL;RETURN NEW;
 END IF;
 IF NEW.start_time IS NULL OR NEW.end_time IS NULL OR NEW.end_time<=NEW.start_time THEN
   RAISE EXCEPTION 'A lecture needs start and end times, with end after start';
 END IF;
 -- Serialize competing bookings for same room/day.
 IF NULLIF(trim(COALESCE(NEW.location,'')),'') IS NOT NULL THEN
   PERFORM pg_advisory_xact_lock(hashtext('riwaqroom:'||NEW.day_of_week||':'||lower(trim(NEW.location))||':'||coalesce(NEW.university_id::text,'')));
 END IF;
 PERFORM pg_advisory_xact_lock(hashtext('riwaqgroup:'||NEW.day_of_week||':'||NEW.group_code||':'||coalesce(NEW.academic_stage_id::text,'')||':'||coalesce(NEW.study_shift,'')));
 IF EXISTS(SELECT 1 FROM public.weekly_schedule_slots a
   WHERE a.id IS DISTINCT FROM NEW.id AND a.slot_type='lecture' AND a.day_of_week=NEW.day_of_week
   AND a.start_time<NEW.end_time AND NEW.start_time<a.end_time
   AND ((a.group_code=NEW.group_code AND a.academic_stage_id IS NOT DISTINCT FROM NEW.academic_stage_id
         AND a.academic_department_id IS NOT DISTINCT FROM NEW.academic_department_id
         AND a.study_shift IS NOT DISTINCT FROM NEW.study_shift)
       OR (NULLIF(trim(COALESCE(NEW.location,'')),'') IS NOT NULL AND lower(trim(a.location))=lower(trim(NEW.location))
         AND a.university_id IS NOT DISTINCT FROM NEW.university_id AND a.study_shift IS NOT DISTINCT FROM NEW.study_shift)))
 THEN RAISE EXCEPTION 'Overlapping lecture or room booking detected for this time';
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS riwaq46_weekly_no_overlap ON public.weekly_schedule_slots;
CREATE TRIGGER riwaq46_weekly_no_overlap BEFORE INSERT OR UPDATE ON public.weekly_schedule_slots
FOR EACH ROW EXECUTE FUNCTION public.riwaq_guard_weekly_slot();
-- Additional read policies let authorized assistants see draft records in THEIR own scope.
DROP POLICY IF EXISTS riwaq46_delegate_subject_read ON public.subjects;
CREATE POLICY riwaq46_delegate_subject_read ON public.subjects FOR SELECT TO authenticated USING(public.riwaq_can('materials',university_id,academic_department_id,academic_stage_id,study_shift,NULL));
DROP POLICY IF EXISTS riwaq46_delegate_notes_read ON public.notes;
CREATE POLICY riwaq46_delegate_notes_read ON public.notes FOR SELECT TO authenticated USING(public.riwaq_can('notes',university_id,academic_department_id,academic_stage_id,study_shift,NULL));
DROP POLICY IF EXISTS riwaq46_delegate_weekly_read ON public.weekly_schedule_slots;
CREATE POLICY riwaq46_delegate_weekly_read ON public.weekly_schedule_slots FOR SELECT TO authenticated USING(public.riwaq_can('timetable',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq46_delegate_events_read ON public.schedule_events;
CREATE POLICY riwaq46_delegate_events_read ON public.schedule_events FOR SELECT TO authenticated USING(public.riwaq_can(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,university_id,academic_department_id,academic_stage_id,study_shift,group_code));
-- Prevent accidental cascade deletion of a subject that still has notes.
CREATE OR REPLACE FUNCTION public.riwaq_protect_subject_notes() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM public.notes n WHERE n.subject_id=OLD.id) THEN
  RAISE EXCEPTION 'This subject has notes; move or delete them explicitly before deleting the subject.';
 END IF;
 RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS riwaq46_protect_subject_notes ON public.subjects;
CREATE TRIGGER riwaq46_protect_subject_notes BEFORE DELETE ON public.subjects FOR EACH ROW EXECUTE FUNCTION public.riwaq_protect_subject_notes();
-- Owner-only user selector, avoids depending on the legacy profiles RLS to list students.
CREATE OR REPLACE FUNCTION public.riwaq_owner_user_list()
RETURNS TABLE(id uuid, display_name text, email text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
 IF NOT public.riwaq_is_owner() THEN RAISE EXCEPTION 'Owner only'; END IF;
 RETURN QUERY SELECT p.id,p.display_name,p.email FROM public.profiles p ORDER BY p.created_at DESC LIMIT 2000;
END $$;
REVOKE ALL ON FUNCTION public.riwaq_owner_user_list() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.riwaq_owner_user_list() TO authenticated;



-- Optional Web Push subscriptions. Delivery requires deploying the separate Edge Function and VAPID secrets.
CREATE TABLE IF NOT EXISTS public.riwaq_push_subscriptions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
 endpoint text NOT NULL UNIQUE,
 p256dh text NOT NULL, auth_key text NOT NULL,
 department_id uuid, stage_id uuid, shift text CHECK(shift IS NULL OR shift IN ('morning','evening')),
 group_code text, created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.riwaq_push_subscriptions ADD COLUMN IF NOT EXISTS notify_kinds text[] NOT NULL DEFAULT ARRAY['event','announcement','exam_alert','old_exam','resource'];
ALTER TABLE public.riwaq_push_subscriptions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS riwaq46_push_owner ON public.riwaq_push_subscriptions;
CREATE POLICY riwaq46_push_owner ON public.riwaq_push_subscriptions FOR SELECT TO authenticated USING(public.riwaq_is_owner());
DROP POLICY IF EXISTS riwaq46_push_self_select ON public.riwaq_push_subscriptions;
CREATE POLICY riwaq46_push_self_select ON public.riwaq_push_subscriptions FOR SELECT TO authenticated USING(user_id=auth.uid());
DROP POLICY IF EXISTS riwaq46_push_self_add ON public.riwaq_push_subscriptions;
CREATE POLICY riwaq46_push_self_add ON public.riwaq_push_subscriptions FOR INSERT TO authenticated WITH CHECK(user_id=auth.uid());
DROP POLICY IF EXISTS riwaq46_push_self_remove ON public.riwaq_push_subscriptions;
CREATE POLICY riwaq46_push_self_remove ON public.riwaq_push_subscriptions FOR DELETE TO authenticated USING(user_id=auth.uid());
GRANT SELECT,INSERT,DELETE ON public.riwaq_push_subscriptions TO authenticated;

-- Safe, reversible student stage promotion (only matching destination groups are moved).
CREATE TABLE IF NOT EXISTS public.riwaq_promotion_batches (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), from_stage_id uuid NOT NULL REFERENCES public.academic_stages(id),
 to_stage_id uuid NOT NULL REFERENCES public.academic_stages(id), created_by uuid DEFAULT auth.uid(),
 created_at timestamptz DEFAULT now(), undone_at timestamptz
);
CREATE TABLE IF NOT EXISTS public.riwaq_promotion_items (
 batch_id uuid NOT NULL REFERENCES public.riwaq_promotion_batches(id) ON DELETE RESTRICT,
 student_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 old_group_id uuid, new_group_id uuid, old_stage_id uuid NOT NULL, new_stage_id uuid NOT NULL,
 PRIMARY KEY(batch_id,student_id)
);
ALTER TABLE public.riwaq_promotion_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.riwaq_promotion_items ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS riwaq46_promotion_batches_owner ON public.riwaq_promotion_batches;
CREATE POLICY riwaq46_promotion_batches_owner ON public.riwaq_promotion_batches FOR SELECT TO authenticated USING(public.riwaq_is_owner());
DROP POLICY IF EXISTS riwaq46_promotion_items_owner ON public.riwaq_promotion_items;
CREATE POLICY riwaq46_promotion_items_owner ON public.riwaq_promotion_items FOR SELECT TO authenticated USING(public.riwaq_is_owner());
GRANT SELECT ON public.riwaq_promotion_batches,public.riwaq_promotion_items TO authenticated;
CREATE OR REPLACE FUNCTION public.riwaq_promote_stage(p_from uuid,p_to uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE src uuid;dest uuid;batch uuid;n integer;
BEGIN
 IF NOT public.riwaq_is_owner() THEN RAISE EXCEPTION 'Owner only'; END IF;
 IF p_from=p_to THEN RAISE EXCEPTION 'Choose a different destination stage'; END IF;
 SELECT department_id INTO src FROM public.academic_stages WHERE id=p_from AND active;
 SELECT department_id INTO dest FROM public.academic_stages WHERE id=p_to AND active;
 IF src IS NULL OR src IS DISTINCT FROM dest THEN RAISE EXCEPTION 'Stages must be active and in the same department'; END IF;
 INSERT INTO public.riwaq_promotion_batches(from_stage_id,to_stage_id) VALUES(p_from,p_to) RETURNING id INTO batch;
 INSERT INTO public.riwaq_promotion_items(batch_id,student_id,old_group_id,new_group_id,old_stage_id,new_stage_id)
 SELECT batch,p.id,p.academic_group_id,nextg.id,p_from,p_to FROM public.profiles p
 JOIN public.academic_groups g ON g.id=p.academic_group_id
 JOIN public.academic_groups nextg ON nextg.stage_id=p_to AND nextg.shift=g.shift AND nextg.code=g.code AND nextg.active=true
 WHERE p.academic_stage_id=p_from AND p.role='student';
 GET DIAGNOSTICS n=ROW_COUNT;
 UPDATE public.profiles p SET academic_stage_id=i.new_stage_id,academic_group_id=i.new_group_id,updated_at=now()
 FROM public.riwaq_promotion_items i WHERE i.batch_id=batch AND p.id=i.student_id;
 RETURN jsonb_build_object('batch_id',batch,'promoted',n,'note','Students lacking matching destination groups were not moved');
END $$;
CREATE OR REPLACE FUNCTION public.riwaq_undo_promotion(p_batch uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE expected integer;updated integer;
BEGIN
 IF NOT public.riwaq_is_owner() THEN RAISE EXCEPTION 'Owner only'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.riwaq_promotion_batches WHERE id=p_batch AND undone_at IS NULL) THEN RAISE EXCEPTION 'Batch not found or already undone'; END IF;
 SELECT count(*) INTO expected FROM public.riwaq_promotion_items WHERE batch_id=p_batch;
 UPDATE public.profiles p SET academic_stage_id=i.old_stage_id,academic_group_id=i.old_group_id,updated_at=now()
 FROM public.riwaq_promotion_items i WHERE i.batch_id=p_batch AND p.id=i.student_id AND p.academic_stage_id=i.new_stage_id AND p.academic_group_id=i.new_group_id;
 GET DIAGNOSTICS updated=ROW_COUNT;
 IF updated<>expected THEN RAISE EXCEPTION 'Some students changed stages after promotion. No rollback committed.'; END IF;
 UPDATE public.riwaq_promotion_batches SET undone_at=now() WHERE id=p_batch;
 RETURN updated;
END $$;
REVOKE ALL ON FUNCTION public.riwaq_promote_stage(uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.riwaq_undo_promotion(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.riwaq_promote_stage(uuid,uuid),public.riwaq_undo_promotion(uuid) TO authenticated;
-- Owner-only, append-only audit log. Log trigger runs with elevated privileges; clients cannot insert/update/delete.
CREATE TABLE IF NOT EXISTS public.riwaq_audit_entries (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor_id uuid, table_name text NOT NULL, operation text NOT NULL,
 record_id text, before_value jsonb, after_value jsonb,
 happened_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.riwaq_audit_entries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS riwaq46_audit_owner_select ON public.riwaq_audit_entries;
CREATE POLICY riwaq46_audit_owner_select ON public.riwaq_audit_entries FOR SELECT TO authenticated USING(public.riwaq_is_owner());
GRANT SELECT ON public.riwaq_audit_entries TO authenticated;
REVOKE INSERT,UPDATE,DELETE ON public.riwaq_audit_entries FROM anon,authenticated;
CREATE OR REPLACE FUNCTION public.riwaq_log_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE oldrow jsonb;newrow jsonb; identifier text;
BEGIN
 IF TG_OP <> 'INSERT' THEN oldrow=to_jsonb(OLD); END IF;
 IF TG_OP <> 'DELETE' THEN newrow=to_jsonb(NEW); END IF;
 identifier=COALESCE(newrow->>'id',oldrow->>'id','');
 INSERT INTO public.riwaq_audit_entries(actor_id,table_name,operation,record_id,before_value,after_value)
 VALUES(auth.uid(),TG_TABLE_NAME,TG_OP,identifier,oldrow,newrow);
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
DO $$ DECLARE t text; BEGIN
 FOR t IN SELECT unnest(ARRAY['riwaq_posts','riwaq_rooms','riwaq_delegations','subjects','notes','schedule_events','weekly_schedule_slots','riwaq_universities']) LOOP
  EXECUTE format('DROP TRIGGER IF EXISTS riwaq46_audit_trigger ON public.%I',t);
  EXECUTE format('CREATE TRIGGER riwaq46_audit_trigger AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.riwaq_log_change()',t);
 END LOOP;
END $$;
-- Protect the first institution by ID even if the owner renames it.
CREATE TABLE IF NOT EXISTS public.riwaq_primary_university_guard(id uuid PRIMARY KEY REFERENCES public.riwaq_universities(id) ON DELETE RESTRICT);
INSERT INTO public.riwaq_primary_university_guard(id) SELECT id FROM public.riwaq_universities WHERE name='جامعة الشيخ الطوسي' ON CONFLICT DO NOTHING;
ALTER TABLE public.riwaq_primary_university_guard ENABLE ROW LEVEL SECURITY;
-- Owner only deletion of UNREFERENCED universities via FK RESTRICT; primary institution protected.
DROP POLICY IF EXISTS riwaq46_universities_owner_delete ON public.riwaq_universities;
CREATE POLICY riwaq46_universities_owner_delete ON public.riwaq_universities FOR DELETE TO authenticated USING(public.riwaq_is_owner());
GRANT DELETE ON public.riwaq_universities TO authenticated;
-- NOTE: this script intentionally leaves the existing public/owner content rules untouched.

-- >>>>>>>>>>>>> END v46 extensions <<<<<<<<<<<<<


-- >>>>>>>>>>>>> BEGIN v48 overlays <<<<<<<<<<<<<

-- ================================================================
-- Riwaq v48: multiple urgent notices and popups (independent records)
-- ================================================================
CREATE TABLE IF NOT EXISTS public.riwaq_overlays (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 kind text NOT NULL CHECK(kind IN ('urgent','popup')),
 title text NOT NULL CHECK(length(trim(title)) BETWEEN 2 AND 180),
 body text NOT NULL DEFAULT '',
 page_key text NOT NULL DEFAULT 'all' CHECK(page_key IN ('all','home','reader','my-study','profile','help','student-tools')),
 link_url text CHECK(link_url IS NULL OR link_url ~ '^https://'),
 link_label text NOT NULL DEFAULT 'تفاصيل الإعلان',
 image_url text CHECK(image_url IS NULL OR image_url ~ '^https://'),
 active boolean NOT NULL DEFAULT true,
 starts_on date, ends_on date,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT riwaq48_overlay_date_order CHECK (ends_on IS NULL OR starts_on IS NULL OR ends_on>=starts_on)
);
CREATE INDEX IF NOT EXISTS riwaq48_overlays_active_idx ON public.riwaq_overlays(kind,active,ends_on);
ALTER TABLE public.riwaq_overlays ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS riwaq48_overlay_public ON public.riwaq_overlays;
CREATE POLICY riwaq48_overlay_public ON public.riwaq_overlays FOR SELECT TO anon,authenticated
 USING(active AND (starts_on IS NULL OR starts_on<=CURRENT_DATE) AND (ends_on IS NULL OR ends_on>=CURRENT_DATE));
DROP POLICY IF EXISTS riwaq48_overlay_owner ON public.riwaq_overlays;
CREATE POLICY riwaq48_overlay_owner ON public.riwaq_overlays FOR ALL TO authenticated
 USING(public.riwaq_is_owner()) WITH CHECK(public.riwaq_is_owner());
GRANT SELECT ON public.riwaq_overlays TO anon,authenticated;
GRANT INSERT,UPDATE,DELETE ON public.riwaq_overlays TO authenticated;
DO $riwaq48_audit$
BEGIN
 IF to_regprocedure('public.riwaq_log_change()') IS NOT NULL THEN
  DROP TRIGGER IF EXISTS riwaq48_overlays_audit ON public.riwaq_overlays;
  CREATE TRIGGER riwaq48_overlays_audit AFTER INSERT OR UPDATE OR DELETE ON public.riwaq_overlays
  FOR EACH ROW EXECUTE FUNCTION public.riwaq_log_change();
 END IF;
END $riwaq48_audit$;
INSERT INTO public.riwaq_schema_migrations(migration_key) VALUES('v48_overlays') ON CONFLICT DO NOTHING;
-- Verification: rerunning should leave these counts unchanged.
SELECT 'migration_records' AS check_name, count(*)::bigint AS total FROM public.riwaq_schema_migrations
UNION ALL SELECT 'universities',count(*) FROM public.riwaq_universities
UNION ALL SELECT 'owner_accounts',count(*) FROM public.riwaq_site_owner
UNION ALL SELECT 'posts',count(*) FROM public.riwaq_posts
UNION ALL SELECT 'overlays',count(*) FROM public.riwaq_overlays;

-- >>>>>>>>>>>>> END v48 overlays <<<<<<<<<<<<<


-- v49 idempotent update
-- رِواق v49: تحديث تراكمي آمن. بعد نسخة احتياطية، وبعد تثبيت v48.
-- لا يحذف بيانات؛ IF NOT EXISTS يتعامل مع العمود الموجود.
ALTER TABLE IF EXISTS public.riwaq_posts ADD COLUMN IF NOT EXISTS button_shape text NOT NULL DEFAULT 'rounded';
-- Existing rows retain default and are readable by older clients.
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS username text;
ALTER TABLE IF EXISTS public.profiles ADD COLUMN IF NOT EXISTS job_title text NOT NULL DEFAULT '';
CREATE UNIQUE INDEX IF NOT EXISTS riwaq_v49_unique_username ON public.profiles (lower(username)) WHERE username IS NOT NULL;

-- v50 extension: independent atomic transaction; run on a TEST project first.
-- RIWAQ v50: in-site notifications (idempotent non-destructive migration).
-- Requires RIWAQ_ALL_IN_ONE_v49.sql already applied. Backup before production use.
CREATE TABLE IF NOT EXISTS public.riwaq_notifications (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 2 AND 150),
 body text NOT NULL DEFAULT '' CHECK (char_length(body)<=5000),
 image_url text CHECK (image_url IS NULL OR image_url ~ '^https://'),
 file_url text CHECK (file_url IS NULL OR file_url ~ '^https://'),
 link_url text CHECK (link_url IS NULL OR link_url ~ '^https://'),
 link_label text NOT NULL DEFAULT 'فتح الرابط',
 university_id uuid REFERENCES public.riwaq_universities(id) ON DELETE RESTRICT,
 department_id uuid REFERENCES public.academic_departments(id) ON DELETE RESTRICT,
 stage_id uuid REFERENCES public.academic_stages(id) ON DELETE RESTRICT,
 shift text CHECK (shift IS NULL OR shift IN ('morning','evening')),
 group_code text CHECK (group_code IS NULL OR group_code ~ '^[A-Z0-9_-]{1,15}$'),
 published boolean NOT NULL DEFAULT false,
 publish_at timestamptz,
 expires_at timestamptz,
 created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK (expires_at IS NULL OR publish_at IS NULL OR expires_at > publish_at)
);
CREATE INDEX IF NOT EXISTS riwaq_notifications_visible_idx ON public.riwaq_notifications(published,publish_at,created_at DESC);
ALTER TABLE public.riwaq_notifications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS riwaq50_notifications_read ON public.riwaq_notifications;
CREATE POLICY riwaq50_notifications_read ON public.riwaq_notifications FOR SELECT TO anon,authenticated
USING ((published AND (publish_at IS NULL OR publish_at<=now()) AND (expires_at IS NULL OR expires_at>now()))
 OR (auth.uid() IS NOT NULL AND public.riwaq_can('announcements',university_id,department_id,stage_id,shift,group_code)));
DROP POLICY IF EXISTS riwaq50_notifications_create ON public.riwaq_notifications;
CREATE POLICY riwaq50_notifications_create ON public.riwaq_notifications FOR INSERT TO authenticated
WITH CHECK (created_by=auth.uid() AND public.riwaq_can_action('announcements','create',university_id,department_id,stage_id,shift,group_code));
DROP POLICY IF EXISTS riwaq50_notifications_update ON public.riwaq_notifications;
CREATE POLICY riwaq50_notifications_update ON public.riwaq_notifications FOR UPDATE TO authenticated
USING (public.riwaq_can_action('announcements','update',university_id,department_id,stage_id,shift,group_code))
WITH CHECK (public.riwaq_can_action('announcements','update',university_id,department_id,stage_id,shift,group_code));
DROP POLICY IF EXISTS riwaq50_notifications_delete ON public.riwaq_notifications;
CREATE POLICY riwaq50_notifications_delete ON public.riwaq_notifications FOR DELETE TO authenticated
USING (public.riwaq_can_action('announcements','delete',university_id,department_id,stage_id,shift,group_code));
GRANT SELECT ON public.riwaq_notifications TO anon,authenticated;
GRANT INSERT,UPDATE,DELETE ON public.riwaq_notifications TO authenticated;

-- ==== v51 Owner-only RLS and delegated scopes ====
-- Riwaq v51 hardening (requires existing v50 schema).
-- NON-DESTRUCTIVE: does not delete users, notes, materials, or delegations.
-- Test on a restored staging database before running in production.
DO $$ BEGIN
  IF to_regclass('public.riwaq_delegations') IS NULL THEN
    RAISE EXCEPTION 'Please install the v50 schema first. Missing riwaq_delegations.';
  END IF;
END $$;

-- There must be exactly one site owner. If the old database has two,
-- STOP instead of silently removing either account. The admin must resolve it.
CREATE UNIQUE INDEX IF NOT EXISTS riwaq51_single_owner
 ON public.riwaq_site_owner ((true));

-- Legacy is_admin() used profiles.role='admin' and could grant legacy
-- RLS privileges beyond the single registered owner. Restrict it to owner.
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$ SELECT public.riwaq_is_owner(); $$;
REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;

-- PostgreSQL 15+: previous UNIQUE(column, nullable_scope...) did NOT catch
-- duplicates when one or more scope fields were NULL.
-- If duplicates already exist, this index will intentionally FAIL and rollback
-- rather than silently deleting or merging existing permissions.
CREATE UNIQUE INDEX IF NOT EXISTS riwaq51_delegation_unique_scope
 ON public.riwaq_delegations
 (user_id, permission, university_id, department_id, stage_id, shift, group_code)
 NULLS NOT DISTINCT;

-- Prevent accidentally creating a group-wide delegation on every university
-- simply because the owner omitted a department/shift while selecting Group A.
-- All broad (unrestricted) delegations are still possible if the group is NULL,
-- but the owner must explicitly choose that.
CREATE OR REPLACE FUNCTION public.riwaq51_validate_delegation_scope()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.group_code IS NOT NULL AND
     (NEW.university_id IS NULL OR NEW.department_id IS NULL OR
      NEW.stage_id IS NULL OR NEW.shift IS NULL) THEN
    RAISE EXCEPTION 'Group grants need university, department, stage and shift.';
  END IF;
  IF NEW.stage_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.academic_stages s
      WHERE s.id = NEW.stage_id AND
      (NEW.department_id IS NULL OR s.department_id = NEW.department_id)
    ) THEN
      RAISE EXCEPTION 'Selected stage does not belong to selected department.';
    END IF;
  END IF;
  IF NEW.department_id IS NOT NULL AND NEW.university_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.academic_departments d
      WHERE d.id = NEW.department_id AND d.university_id = NEW.university_id
    ) THEN
      RAISE EXCEPTION 'Selected department does not belong to selected university.';
    END IF;
  END IF;
  IF NEW.group_code IS NOT NULL AND NEW.stage_id IS NOT NULL AND NEW.shift IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.academic_groups g
      WHERE g.stage_id = NEW.stage_id AND g.shift = NEW.shift
        AND g.code = NEW.group_code
    ) THEN
      RAISE EXCEPTION 'Selected academic group does not exist for stage and shift.';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS riwaq51_delegation_scope ON public.riwaq_delegations;
CREATE TRIGGER riwaq51_delegation_scope BEFORE INSERT OR UPDATE
 ON public.riwaq_delegations FOR EACH ROW
 EXECUTE FUNCTION public.riwaq51_validate_delegation_scope();

-- Fine-grained view/hide grants, independent from edit/delete.
ALTER TABLE public.riwaq_delegations ADD COLUMN IF NOT EXISTS can_view boolean NOT NULL DEFAULT true;
ALTER TABLE public.riwaq_delegations ADD COLUMN IF NOT EXISTS can_hide boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.riwaq_can_action(
 p_permission text, p_action text, p_university uuid DEFAULT NULL,
 p_department uuid DEFAULT NULL, p_stage uuid DEFAULT NULL,
 p_shift text DEFAULT NULL, p_group text DEFAULT NULL
) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT public.riwaq_is_owner() OR EXISTS(
 SELECT 1 FROM public.riwaq_delegations d
 WHERE d.user_id=(SELECT auth.uid()) AND d.enabled AND d.permission=p_permission
 AND (CASE p_action WHEN 'view' THEN d.can_view WHEN 'create' THEN d.can_create
  WHEN 'update' THEN d.can_update WHEN 'hide' THEN d.can_hide
  WHEN 'delete' THEN d.can_delete ELSE false END)
 AND (d.university_id IS NULL OR d.university_id=p_university)
 AND (d.department_id IS NULL OR d.department_id=p_department)
 AND (d.stage_id IS NULL OR d.stage_id=p_stage)
 AND (d.shift IS NULL OR d.shift=p_shift)
 AND (d.group_code IS NULL OR d.group_code=p_group));
$$;
REVOKE ALL ON FUNCTION public.riwaq_can_action(text,text,uuid,uuid,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.riwaq_can_action(text,text,uuid,uuid,uuid,text,text) TO authenticated;

-- Viewing does not require editing. A delegated user may view, add or delete
-- without receiving the other operations. Existing permissions still work.
CREATE OR REPLACE FUNCTION public.riwaq_can(
 p_permission text, p_university uuid DEFAULT NULL,
 p_department uuid DEFAULT NULL, p_stage uuid DEFAULT NULL,
 p_shift text DEFAULT NULL, p_group text DEFAULT NULL
) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
 SELECT public.riwaq_is_owner() OR EXISTS(
 SELECT 1 FROM public.riwaq_delegations d
 WHERE d.user_id=(SELECT auth.uid()) AND d.enabled AND d.permission=p_permission
 AND (d.can_view OR d.can_create OR d.can_update OR d.can_hide OR d.can_delete)
 AND (d.university_id IS NULL OR d.university_id=p_university)
 AND (d.department_id IS NULL OR d.department_id=p_department)
 AND (d.stage_id IS NULL OR d.stage_id=p_stage)
 AND (d.shift IS NULL OR d.shift=p_shift)
 AND (d.group_code IS NULL OR d.group_code=p_group));
$$;
REVOKE ALL ON FUNCTION public.riwaq_can(text,uuid,uuid,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.riwaq_can(text,uuid,uuid,uuid,text,text) TO authenticated;

-- When the account has only 'hide' but not 'update', PostgreSQL must
-- never allow altering title, file URL, text or scope via the same UPDATE.
-- Even a user with update rights must have the separate hide right to
-- change published / is_visible flags. This guard runs server-side.
CREATE OR REPLACE FUNCTION public.riwaq51_visibility_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
 oldj jsonb := to_jsonb(OLD); newj jsonb := to_jsonb(NEW);
 perm text; vis text; univ uuid; dept uuid; stage uuid; shift_val text; group_val text;
BEGIN
 -- Supabase SQL Editor / server admin migration has no end-user JWT. A normal
 -- anonymous request has the anon JWT role, so it does NOT bypass checks.
 IF auth.uid() IS NULL AND NULLIF(current_setting('request.jwt.claim.role',true),'') IS NULL THEN
   RETURN NEW;
 END IF;
 IF auth.role()='service_role' OR public.riwaq_is_owner() THEN RETURN NEW; END IF;
 IF TG_TABLE_NAME='subjects' THEN perm='materials'; vis='is_visible';
 ELSIF TG_TABLE_NAME='notes' THEN perm='notes'; vis='is_visible';
 ELSIF TG_TABLE_NAME='schedule_events' THEN
   perm=CASE NEW.event_type WHEN 'assignment' THEN 'assignments'
     WHEN 'exam' THEN 'exams' ELSE 'timetable' END;vis='is_visible';
 ELSIF TG_TABLE_NAME='riwaq_posts' THEN
   perm=public.riwaq_post_permission(NEW.kind);vis='published';
 ELSIF TG_TABLE_NAME='riwaq_notifications' THEN perm='announcements';vis='published';
 ELSE RAISE EXCEPTION 'Unsupported visibility table'; END IF;
 univ=NULLIF(newj->>'university_id','')::uuid;
 dept=COALESCE(NULLIF(newj->>'department_id','')::uuid,NULLIF(newj->>'academic_department_id','')::uuid);
 stage=COALESCE(NULLIF(newj->>'stage_id','')::uuid,NULLIF(newj->>'academic_stage_id','')::uuid);
 shift_val=COALESCE(newj->>'shift',newj->>'study_shift');group_val=newj->>'group_code';
 IF (newj->vis) IS DISTINCT FROM (oldj->vis) THEN
   IF NOT public.riwaq_can_action(perm,'hide',univ,dept,stage,shift_val,group_val) THEN
     RAISE EXCEPTION 'Visibility permission is not granted.' USING ERRCODE='42501';
   END IF;
 END IF;
 IF (newj-vis-'updated_at') IS DISTINCT FROM (oldj-vis-'updated_at') THEN
   IF NOT public.riwaq_can_action(perm,'update',univ,dept,stage,shift_val,group_val) THEN
     RAISE EXCEPTION 'Editing content is not granted.' USING ERRCODE='42501';
   END IF;
 END IF;
 RETURN NEW;
END $$;

-- Remove/add only our named triggers; preserve all existing content.
DROP TRIGGER IF EXISTS riwaq51_guard_subject_visibility ON public.subjects;
CREATE TRIGGER riwaq51_guard_subject_visibility BEFORE UPDATE ON public.subjects
 FOR EACH ROW EXECUTE FUNCTION public.riwaq51_visibility_guard();
DROP TRIGGER IF EXISTS riwaq51_guard_note_visibility ON public.notes;
CREATE TRIGGER riwaq51_guard_note_visibility BEFORE UPDATE ON public.notes
 FOR EACH ROW EXECUTE FUNCTION public.riwaq51_visibility_guard();
DROP TRIGGER IF EXISTS riwaq51_guard_event_visibility ON public.schedule_events;
CREATE TRIGGER riwaq51_guard_event_visibility BEFORE UPDATE ON public.schedule_events
 FOR EACH ROW EXECUTE FUNCTION public.riwaq51_visibility_guard();
DROP TRIGGER IF EXISTS riwaq51_guard_post_visibility ON public.riwaq_posts;
CREATE TRIGGER riwaq51_guard_post_visibility BEFORE UPDATE ON public.riwaq_posts
 FOR EACH ROW EXECUTE FUNCTION public.riwaq51_visibility_guard();
DROP TRIGGER IF EXISTS riwaq51_guard_notification_visibility ON public.riwaq_notifications;
CREATE TRIGGER riwaq51_guard_notification_visibility BEFORE UPDATE ON public.riwaq_notifications
 FOR EACH ROW EXECUTE FUNCTION public.riwaq51_visibility_guard();

-- RLS: a visibility-only grant may UPDATE, but the trigger above permits ONLY
-- the visibility field. SQL UPDATE may also require an applicable SELECT policy.
DROP POLICY IF EXISTS riwaq46_delegate_subject_update ON public.subjects;
CREATE POLICY riwaq46_delegate_subject_update ON public.subjects FOR UPDATE TO authenticated
 USING(public.riwaq_can_action('materials','update',university_id,academic_department_id,academic_stage_id,study_shift,NULL)
   OR public.riwaq_can_action('materials','hide',university_id,academic_department_id,academic_stage_id,study_shift,NULL))
 WITH CHECK(public.riwaq_can_action('materials','update',university_id,academic_department_id,academic_stage_id,study_shift,NULL)
   OR public.riwaq_can_action('materials','hide',university_id,academic_department_id,academic_stage_id,study_shift,NULL));
DROP POLICY IF EXISTS riwaq46_delegate_notes_update ON public.notes;
CREATE POLICY riwaq46_delegate_notes_update ON public.notes FOR UPDATE TO authenticated
 USING(public.riwaq_can_action('notes','update',university_id,academic_department_id,academic_stage_id,study_shift,NULL)
   OR public.riwaq_can_action('notes','hide',university_id,academic_department_id,academic_stage_id,study_shift,NULL))
 WITH CHECK(public.riwaq_can_action('notes','update',university_id,academic_department_id,academic_stage_id,study_shift,NULL)
   OR public.riwaq_can_action('notes','hide',university_id,academic_department_id,academic_stage_id,study_shift,NULL));
DROP POLICY IF EXISTS riwaq46_delegate_event_update ON public.schedule_events;
CREATE POLICY riwaq46_delegate_event_update ON public.schedule_events FOR UPDATE TO authenticated
 USING(public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'update',university_id,academic_department_id,academic_stage_id,study_shift,group_code)
 OR public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'hide',university_id,academic_department_id,academic_stage_id,study_shift,group_code))
 WITH CHECK(public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'update',university_id,academic_department_id,academic_stage_id,study_shift,group_code)
 OR public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'hide',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq46_posts_modify ON public.riwaq_posts;
CREATE POLICY riwaq46_posts_modify ON public.riwaq_posts FOR UPDATE TO authenticated
 USING(public.riwaq_can_action(public.riwaq_post_permission(kind),'update',university_id,department_id,stage_id,shift,group_code)
 OR public.riwaq_can_action(public.riwaq_post_permission(kind),'hide',university_id,department_id,stage_id,shift,group_code))
 WITH CHECK(public.riwaq_can_action(public.riwaq_post_permission(kind),'update',university_id,department_id,stage_id,shift,group_code)
 OR public.riwaq_can_action(public.riwaq_post_permission(kind),'hide',university_id,department_id,stage_id,shift,group_code));
DROP POLICY IF EXISTS riwaq50_notifications_update ON public.riwaq_notifications;
CREATE POLICY riwaq50_notifications_update ON public.riwaq_notifications FOR UPDATE TO authenticated
 USING(public.riwaq_can_action('announcements','update',university_id,department_id,stage_id,shift,group_code)
 OR public.riwaq_can_action('announcements','hide',university_id,department_id,stage_id,shift,group_code))
 WITH CHECK(public.riwaq_can_action('announcements','update',university_id,department_id,stage_id,shift,group_code)
 OR public.riwaq_can_action('announcements','hide',university_id,department_id,stage_id,shift,group_code));


-- Optional group scoping for academic content; existing NULL group stays public
-- to all groups in the selected department/stage/shift.
ALTER TABLE public.subjects ADD COLUMN IF NOT EXISTS group_code text
 CHECK(group_code IS NULL OR group_code ~ '^[A-Z0-9_-]{1,15}$');
ALTER TABLE public.notes ADD COLUMN IF NOT EXISTS group_code text
 CHECK(group_code IS NULL OR group_code ~ '^[A-Z0-9_-]{1,15}$');

-- Reapply delegated rules with group_code in their scope. Existing owner rules
-- are not removed. Only these named policies are refreshed.
DROP POLICY IF EXISTS riwaq46_delegate_subject_insert ON public.subjects;
CREATE POLICY riwaq46_delegate_subject_insert ON public.subjects FOR INSERT TO authenticated
 WITH CHECK(public.riwaq_can_action('materials','create',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq46_delegate_subject_update ON public.subjects;
CREATE POLICY riwaq46_delegate_subject_update ON public.subjects FOR UPDATE TO authenticated
 USING(public.riwaq_can_action('materials','update',university_id,academic_department_id,academic_stage_id,study_shift,group_code)
 OR public.riwaq_can_action('materials','hide',university_id,academic_department_id,academic_stage_id,study_shift,group_code))
 WITH CHECK(public.riwaq_can_action('materials','update',university_id,academic_department_id,academic_stage_id,study_shift,group_code)
 OR public.riwaq_can_action('materials','hide',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq46_delegate_subject_delete ON public.subjects;
CREATE POLICY riwaq46_delegate_subject_delete ON public.subjects FOR DELETE TO authenticated
 USING(public.riwaq_can_action('materials','delete',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq46_delegate_subject_read ON public.subjects;
CREATE POLICY riwaq46_delegate_subject_read ON public.subjects FOR SELECT TO authenticated
 USING(public.riwaq_can('materials',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq46_delegate_notes_insert ON public.notes;
CREATE POLICY riwaq46_delegate_notes_insert ON public.notes FOR INSERT TO authenticated
 WITH CHECK(public.riwaq_can_action('notes','create',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq46_delegate_notes_update ON public.notes;
CREATE POLICY riwaq46_delegate_notes_update ON public.notes FOR UPDATE TO authenticated
 USING(public.riwaq_can_action('notes','update',university_id,academic_department_id,academic_stage_id,study_shift,group_code)
 OR public.riwaq_can_action('notes','hide',university_id,academic_department_id,academic_stage_id,study_shift,group_code))
 WITH CHECK(public.riwaq_can_action('notes','update',university_id,academic_department_id,academic_stage_id,study_shift,group_code)
 OR public.riwaq_can_action('notes','hide',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq46_delegate_notes_delete ON public.notes;
CREATE POLICY riwaq46_delegate_notes_delete ON public.notes FOR DELETE TO authenticated
 USING(public.riwaq_can_action('notes','delete',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq46_delegate_notes_read ON public.notes;
CREATE POLICY riwaq46_delegate_notes_read ON public.notes FOR SELECT TO authenticated
 USING(public.riwaq_can('notes',university_id,academic_department_id,academic_stage_id,study_shift,group_code));


-- ==== v52 ====
-- RIWAQ v52 PATCH. Run ONLY after full backup on a STAGING copy of v51.
-- Designed to be re-runnable; new objects/columns only. Existing live RLS policies are NOT silently dropped.

-- Notification categories for in-site and mobile delivery.
ALTER TABLE public.riwaq_notifications ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'announcement';
-- User preferences are private to the account; public published notices remain independent of Push.
CREATE TABLE IF NOT EXISTS public.riwaq_notification_preferences (
 user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
 kinds text[] NOT NULL DEFAULT ARRAY['announcement','exam_alert','assignment','event','old_exam','resource']::text[],
 updated_at timestamptz NOT NULL DEFAULT now(),
 CONSTRAINT riwaq52_kinds_length CHECK (cardinality(kinds)<=10)
);
ALTER TABLE public.riwaq_notification_preferences ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS riwaq52_prefs_select ON public.riwaq_notification_preferences;
CREATE POLICY riwaq52_prefs_select ON public.riwaq_notification_preferences
 FOR SELECT TO authenticated USING(user_id=(SELECT auth.uid()));
DROP POLICY IF EXISTS riwaq52_prefs_insert ON public.riwaq_notification_preferences;
CREATE POLICY riwaq52_prefs_insert ON public.riwaq_notification_preferences
 FOR INSERT TO authenticated WITH CHECK(user_id=(SELECT auth.uid()));
DROP POLICY IF EXISTS riwaq52_prefs_update ON public.riwaq_notification_preferences;
CREATE POLICY riwaq52_prefs_update ON public.riwaq_notification_preferences
 FOR UPDATE TO authenticated USING(user_id=(SELECT auth.uid())) WITH CHECK(user_id=(SELECT auth.uid()));
GRANT SELECT,INSERT,UPDATE ON public.riwaq_notification_preferences TO authenticated;
REVOKE ALL ON public.riwaq_notification_preferences FROM anon;

-- Preserve an existing Web Push subscription when updating device kinds or academic scope.
ALTER TABLE public.riwaq_push_subscriptions ADD COLUMN IF NOT EXISTS notify_kinds text[]
 NOT NULL DEFAULT ARRAY['announcement','exam_alert','assignment','event','old_exam','resource']::text[];
DROP POLICY IF EXISTS riwaq52_push_self_update ON public.riwaq_push_subscriptions;
CREATE POLICY riwaq52_push_self_update ON public.riwaq_push_subscriptions
 FOR UPDATE TO authenticated USING(user_id=(SELECT auth.uid())) WITH CHECK(user_id=(SELECT auth.uid()));
GRANT UPDATE ON public.riwaq_push_subscriptions TO authenticated;

-- Atomic weekly timetable replacement: delete and insert occur in ONE transaction;
-- when an INSERT overlaps another group's room booking, the entire transaction rolls back.
CREATE OR REPLACE FUNCTION public.riwaq_replace_weekly_v52(p_group uuid,p_rows jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $function$
DECLARE
  v_department uuid; v_stage uuid; v_university uuid; v_shift text; v_code text;
  v_count integer; v_changed integer;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
  IF p_rows IS NULL OR jsonb_typeof(p_rows)<>'array' OR jsonb_array_length(p_rows)>120 THEN
    RAISE EXCEPTION 'Expected an array of 0 to 120 weekly slots';
  END IF;
  SELECT g.stage_id,g.shift,g.code,s.department_id,d.university_id
    INTO v_stage,v_shift,v_code,v_department,v_university
    FROM public.academic_groups g JOIN public.academic_stages s ON s.id=g.stage_id
    JOIN public.academic_departments d ON d.id=s.department_id
    WHERE g.id=p_group AND g.active=true;
  IF v_stage IS NULL THEN RAISE EXCEPTION 'Unknown or inactive academic group'; END IF;
  IF NOT public.riwaq_is_owner() AND NOT (
      public.riwaq_can_action('timetable','create',v_university,v_department,v_stage,v_shift,v_code)
      AND public.riwaq_can_action('timetable','delete',v_university,v_department,v_stage,v_shift,v_code)) THEN
    RAISE EXCEPTION 'Both create and delete timetable permissions are required for full replacement' USING ERRCODE='42501';
  END IF;
  -- lock group to serialize concurrent replacements
  PERFORM pg_advisory_xact_lock(hashtext('riwaq52weekly:'||p_group::text));
  IF EXISTS (
    SELECT 1 FROM jsonb_to_recordset(p_rows) AS r(
      academic_group_id uuid, group_code text, academic_department_id uuid,
      academic_stage_id uuid, university_id uuid, study_shift text,
      day_of_week integer, slot_type text, start_time time, end_time time)
    WHERE r.academic_group_id IS DISTINCT FROM p_group
       OR r.group_code IS DISTINCT FROM v_code
       OR r.academic_stage_id IS DISTINCT FROM v_stage
       OR r.academic_department_id IS DISTINCT FROM v_department
       OR r.study_shift IS DISTINCT FROM v_shift
       OR r.day_of_week NOT BETWEEN 0 AND 6
       OR r.slot_type NOT IN ('lecture','break','off')
  ) THEN RAISE EXCEPTION 'Weekly slots have a mismatched academic scope or invalid values'; END IF;
  -- Trigger riwaq_guard_weekly_slot still checks real overlaps in the replacement.
  DELETE FROM public.weekly_schedule_slots WHERE academic_group_id=p_group;
  INSERT INTO public.weekly_schedule_slots
   (academic_group_id, group_code, academic_department_id, academic_stage_id, university_id, study_shift,
    day_of_week,slot_order,slot_type,title,subject_id,doctor_name,start_time,end_time,room,location,card_color,is_visible)
  SELECT p_group,v_code,v_department,v_stage,v_university,v_shift,
    r.day_of_week,r.slot_order,r.slot_type,r.title,r.subject_id,r.doctor_name,
    r.start_time,r.end_time,r.room,r.location,r.card_color,COALESCE(r.is_visible,true)
  FROM jsonb_to_recordset(p_rows) AS r(
    day_of_week integer,slot_order integer,slot_type text,title text,subject_id uuid,
    doctor_name text,start_time time,end_time time,room text,location text,card_color text,is_visible boolean);
  GET DIAGNOSTICS v_changed = ROW_COUNT;
  RETURN v_changed;
END;
$function$;
REVOKE ALL ON FUNCTION public.riwaq_replace_weekly_v52(uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.riwaq_replace_weekly_v52(uuid,jsonb) TO authenticated;

-- The following is intentionally an audit view, NOT an auto-destructive policy rewrite.
-- Restrictive AND policies must be reviewed table by table: old permissive policies could otherwise broaden access.

-- Deny overbroad writes even if legacy PERMISSIVE policies would otherwise allow them.
-- PostgreSQL combines permissive policies using OR, restrictive policies using AND.
-- Restrictive write gates preserve current public SELECT behavior.
DROP POLICY IF EXISTS riwaq52_subjects_insert_guard ON public.subjects;
CREATE POLICY riwaq52_subjects_insert_guard ON public.subjects AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK(public.riwaq_can_action('materials','create',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq52_subjects_update_guard ON public.subjects;
CREATE POLICY riwaq52_subjects_update_guard ON public.subjects AS RESTRICTIVE FOR UPDATE TO authenticated
 USING(public.riwaq_can_action('materials','update',university_id,academic_department_id,academic_stage_id,study_shift,group_code) OR public.riwaq_can_action('materials','hide',university_id,academic_department_id,academic_stage_id,study_shift,group_code))
 WITH CHECK(public.riwaq_can_action('materials','update',university_id,academic_department_id,academic_stage_id,study_shift,group_code) OR public.riwaq_can_action('materials','hide',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq52_subjects_delete_guard ON public.subjects;
CREATE POLICY riwaq52_subjects_delete_guard ON public.subjects AS RESTRICTIVE FOR DELETE TO authenticated
 USING(public.riwaq_can_action('materials','delete',university_id,academic_department_id,academic_stage_id,study_shift,group_code));

DROP POLICY IF EXISTS riwaq52_notes_insert_guard ON public.notes;
CREATE POLICY riwaq52_notes_insert_guard ON public.notes AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK(public.riwaq_can_action('notes','create',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq52_notes_update_guard ON public.notes;
CREATE POLICY riwaq52_notes_update_guard ON public.notes AS RESTRICTIVE FOR UPDATE TO authenticated
 USING(public.riwaq_can_action('notes','update',university_id,academic_department_id,academic_stage_id,study_shift,group_code) OR public.riwaq_can_action('notes','hide',university_id,academic_department_id,academic_stage_id,study_shift,group_code))
 WITH CHECK(public.riwaq_can_action('notes','update',university_id,academic_department_id,academic_stage_id,study_shift,group_code) OR public.riwaq_can_action('notes','hide',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq52_notes_delete_guard ON public.notes;
CREATE POLICY riwaq52_notes_delete_guard ON public.notes AS RESTRICTIVE FOR DELETE TO authenticated
 USING(public.riwaq_can_action('notes','delete',university_id,academic_department_id,academic_stage_id,study_shift,group_code));

DROP POLICY IF EXISTS riwaq52_weekly_insert_guard ON public.weekly_schedule_slots;
CREATE POLICY riwaq52_weekly_insert_guard ON public.weekly_schedule_slots AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK(public.riwaq_can_action('timetable','create',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq52_weekly_update_guard ON public.weekly_schedule_slots;
CREATE POLICY riwaq52_weekly_update_guard ON public.weekly_schedule_slots AS RESTRICTIVE FOR UPDATE TO authenticated
 USING(public.riwaq_can_action('timetable','update',university_id,academic_department_id,academic_stage_id,study_shift,group_code))
 WITH CHECK(public.riwaq_can_action('timetable','update',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq52_weekly_delete_guard ON public.weekly_schedule_slots;
CREATE POLICY riwaq52_weekly_delete_guard ON public.weekly_schedule_slots AS RESTRICTIVE FOR DELETE TO authenticated
 USING(public.riwaq_can_action('timetable','delete',university_id,academic_department_id,academic_stage_id,study_shift,group_code));

DROP POLICY IF EXISTS riwaq52_events_insert_guard ON public.schedule_events;
CREATE POLICY riwaq52_events_insert_guard ON public.schedule_events AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK(public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'create',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq52_events_update_guard ON public.schedule_events;
CREATE POLICY riwaq52_events_update_guard ON public.schedule_events AS RESTRICTIVE FOR UPDATE TO authenticated
 USING(public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'update',university_id,academic_department_id,academic_stage_id,study_shift,group_code) OR public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'hide',university_id,academic_department_id,academic_stage_id,study_shift,group_code))
 WITH CHECK(public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'update',university_id,academic_department_id,academic_stage_id,study_shift,group_code) OR public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'hide',university_id,academic_department_id,academic_stage_id,study_shift,group_code));
DROP POLICY IF EXISTS riwaq52_events_delete_guard ON public.schedule_events;
CREATE POLICY riwaq52_events_delete_guard ON public.schedule_events AS RESTRICTIVE FOR DELETE TO authenticated
 USING(public.riwaq_can_action(CASE event_type WHEN 'assignment' THEN 'assignments' WHEN 'exam' THEN 'exams' ELSE 'timetable' END,'delete',university_id,academic_department_id,academic_stage_id,study_shift,group_code));

DROP POLICY IF EXISTS riwaq52_notifications_insert_guard ON public.riwaq_notifications;
CREATE POLICY riwaq52_notifications_insert_guard ON public.riwaq_notifications AS RESTRICTIVE FOR INSERT TO authenticated
 WITH CHECK(public.riwaq_can_action('announcements','create',university_id,department_id,stage_id,shift,group_code));
DROP POLICY IF EXISTS riwaq52_notifications_update_guard ON public.riwaq_notifications;
CREATE POLICY riwaq52_notifications_update_guard ON public.riwaq_notifications AS RESTRICTIVE FOR UPDATE TO authenticated
 USING(public.riwaq_can_action('announcements','update',university_id,department_id,stage_id,shift,group_code) OR public.riwaq_can_action('announcements','hide',university_id,department_id,stage_id,shift,group_code))
 WITH CHECK(public.riwaq_can_action('announcements','update',university_id,department_id,stage_id,shift,group_code) OR public.riwaq_can_action('announcements','hide',university_id,department_id,stage_id,shift,group_code));
DROP POLICY IF EXISTS riwaq52_notifications_delete_guard ON public.riwaq_notifications;
CREATE POLICY riwaq52_notifications_delete_guard ON public.riwaq_notifications AS RESTRICTIVE FOR DELETE TO authenticated
 USING(public.riwaq_can_action('announcements','delete',university_id,department_id,stage_id,shift,group_code));

-- v56 integration and safety fixes


ALTER TABLE public.subjects ADD COLUMN IF NOT EXISTS doctor_name text;
ALTER TABLE public.subjects ADD COLUMN IF NOT EXISTS room text;
ALTER TABLE public.student_suggestions ADD COLUMN IF NOT EXISTS resolved boolean NOT NULL DEFAULT false;

DROP POLICY IF EXISTS riwaq56_suggestions_owner_update ON public.student_suggestions;
CREATE POLICY riwaq56_suggestions_owner_update ON public.student_suggestions FOR UPDATE TO authenticated
USING (public.riwaq_is_owner()) WITH CHECK (public.riwaq_is_owner());
GRANT UPDATE (resolved) ON public.student_suggestions TO authenticated;
ALTER TABLE public.weekly_schedule_slots ADD COLUMN IF NOT EXISTS room_id uuid
    REFERENCES public.riwaq_rooms(id) ON DELETE RESTRICT;

-- Scope uses academic_groups. The v16 global A–D list must not reject a valid new group.
ALTER TABLE public.weekly_schedule_slots DROP CONSTRAINT IF EXISTS weekly_schedule_slots_group_code_fkey;
ALTER TABLE public.weekly_schedule_slots DROP CONSTRAINT IF EXISTS riwaq56_weekly_group_code_check;
ALTER TABLE public.weekly_schedule_slots ADD CONSTRAINT riwaq56_weekly_group_code_check
    CHECK (group_code ~ '^[A-Z0-9_-]{1,15}$') NOT VALID;
ALTER TABLE public.schedule_events DROP CONSTRAINT IF EXISTS schedule_events_group_code_check;
ALTER TABLE public.schedule_events DROP CONSTRAINT IF EXISTS riwaq56_event_group_code_check;
ALTER TABLE public.schedule_events ADD CONSTRAINT riwaq56_event_group_code_check
    CHECK (group_code IS NULL OR group_code ~ '^[A-Z0-9_-]{1,15}$') NOT VALID;
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_group_code_check;
ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS riwaq56_profile_group_code_check;
ALTER TABLE public.profiles ADD CONSTRAINT riwaq56_profile_group_code_check
    CHECK (group_code IS NULL OR group_code ~ '^[A-Z0-9_-]{1,15}$') NOT VALID;

CREATE OR REPLACE FUNCTION public.riwaq_validate_study_selection()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE selected record;
BEGIN
    IF NEW.academic_department_id IS NULL AND NEW.academic_stage_id IS NULL AND NEW.academic_group_id IS NULL THEN
        RETURN NEW;
    END IF;
    SELECT g.code, d.university_id INTO selected
    FROM public.academic_groups g
    JOIN public.academic_stages s ON s.id = g.stage_id
    JOIN public.academic_departments d ON d.id = s.department_id
    WHERE g.id = NEW.academic_group_id AND s.id = NEW.academic_stage_id AND d.id = NEW.academic_department_id
      AND g.shift = NEW.study_shift AND g.active AND s.active AND d.active;
    IF NOT FOUND THEN RAISE EXCEPTION 'المجموعة لا تتبع المسار الدراسي المختار.' USING ERRCODE = '23514'; END IF;
    NEW.group_code := selected.code;
    NEW.university_id := selected.university_id;
    RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS riwaq_validate_study_selection ON public.profiles;
CREATE TRIGGER riwaq_validate_study_selection
BEFORE INSERT OR UPDATE OF academic_department_id, academic_stage_id, academic_group_id, study_shift, group_code, university_id
ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.riwaq_validate_study_selection();

CREATE OR REPLACE FUNCTION public.riwaq_v56_can_read_notice(
    p_university uuid, p_department uuid, p_stage uuid, p_shift text, p_group text
) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
    SELECT (p_university IS NULL AND p_department IS NULL AND p_stage IS NULL
            AND p_shift IS NULL AND p_group IS NULL)
        OR EXISTS (
            SELECT 1 FROM public.profiles p
            LEFT JOIN public.academic_groups g ON g.id = p.academic_group_id
            LEFT JOIN public.academic_departments d ON d.id = p.academic_department_id
            WHERE p.id = (SELECT auth.uid())
              AND (p_university IS NULL OR coalesce(p.university_id, d.university_id) = p_university)
              AND (p_department IS NULL OR p.academic_department_id = p_department)
              AND (p_stage IS NULL OR p.academic_stage_id = p_stage)
              AND (p_shift IS NULL OR p.study_shift = p_shift)
              AND (p_group IS NULL OR g.code = p_group)
        );
$$;
REVOKE ALL ON FUNCTION public.riwaq_v56_can_read_notice(uuid,uuid,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.riwaq_v56_can_read_notice(uuid,uuid,uuid,text,text) TO anon, authenticated;

DROP POLICY IF EXISTS riwaq56_notifications_read_guard ON public.riwaq_notifications;
CREATE POLICY riwaq56_notifications_read_guard ON public.riwaq_notifications AS RESTRICTIVE
FOR SELECT TO anon, authenticated USING (
    (published AND (publish_at IS NULL OR publish_at <= now())
        AND (expires_at IS NULL OR expires_at > now())
        AND public.riwaq_v56_can_read_notice(university_id, department_id, stage_id, shift, group_code))
    OR CASE WHEN (SELECT auth.uid()) IS NOT NULL
        THEN public.riwaq_can('announcements', university_id, department_id, stage_id, shift, group_code)
        ELSE false END
);

CREATE OR REPLACE FUNCTION public.riwaq_save_notification_preferences_v56(p_kinds text[])
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    account uuid := (SELECT auth.uid());
    choices text[] := ARRAY['announcement','exam_alert','assignment','event','old_exam','resource'];
BEGIN
    IF account IS NULL THEN RAISE EXCEPTION 'يلزم تسجيل الدخول.' USING ERRCODE = '42501'; END IF;
    IF p_kinds IS NULL OR cardinality(p_kinds) > 6 OR NOT (p_kinds <@ choices) THEN
        RAISE EXCEPTION 'خيارات الإشعارات غير صالحة.' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.riwaq_notification_preferences (user_id, kinds, updated_at)
    VALUES (account, p_kinds, now())
    ON CONFLICT (user_id) DO UPDATE SET kinds = EXCLUDED.kinds, updated_at = EXCLUDED.updated_at;

    UPDATE public.riwaq_push_subscriptions SET notify_kinds = p_kinds WHERE user_id = account;
END;
$$;
REVOKE ALL ON FUNCTION public.riwaq_save_notification_preferences_v56(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.riwaq_save_notification_preferences_v56(text[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.riwaq_push_recipients_v56(
    p_kind text, p_university uuid, p_department uuid, p_stage uuid, p_shift text, p_group text
) RETURNS TABLE(id uuid, endpoint text, p256dh text, auth_key text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
    SELECT sub.id, sub.endpoint, sub.p256dh, sub.auth_key
    FROM public.riwaq_push_subscriptions sub
    JOIN public.profiles p ON p.id = sub.user_id
    LEFT JOIN public.riwaq_notification_preferences pref ON pref.user_id = sub.user_id
    LEFT JOIN public.academic_groups g ON g.id = p.academic_group_id
    LEFT JOIN public.academic_departments d ON d.id = p.academic_department_id
    WHERE p_kind = ANY(coalesce(pref.kinds, sub.notify_kinds))
      AND (p_university IS NULL OR coalesce(p.university_id, d.university_id) = p_university)
      AND (p_department IS NULL OR p.academic_department_id = p_department)
      AND (p_stage IS NULL OR p.academic_stage_id = p_stage)
      AND (p_shift IS NULL OR p.study_shift = p_shift)
      AND (p_group IS NULL OR g.code = p_group)
    ORDER BY sub.id;
$$;
REVOKE ALL ON FUNCTION public.riwaq_push_recipients_v56(text,uuid,uuid,uuid,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.riwaq_push_recipients_v56(text,uuid,uuid,uuid,text,text) TO service_role;

-- Retain the existing identity guard and allow only an owner demotion.
CREATE OR REPLACE FUNCTION public.riwaq_guard_profile_sensitive_columns()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    IF auth.uid() IS NOT NULL AND (
        NEW.id IS DISTINCT FROM OLD.id OR NEW.email IS DISTINCT FROM OLD.email OR
        (NEW.role IS DISTINCT FROM OLD.role AND NOT (
            NEW.role = 'student' AND OLD.id <> auth.uid() AND public.riwaq_is_owner()
        ))
    ) THEN
        RAISE EXCEPTION 'لا يمكن تغيير هوية الحساب أو بريده أو دوره من هذا المسار.' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.riwaq_return_to_student_v56(p_user uuid)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    removed integer;
BEGIN
    IF NOT public.riwaq_is_owner() THEN
        RAISE EXCEPTION 'هذه العملية للمالك فقط.' USING ERRCODE = '42501';
    END IF;
    IF p_user IS NULL OR EXISTS (SELECT 1 FROM public.riwaq_site_owner WHERE user_id = p_user) THEN
        RAISE EXCEPTION 'لا يمكن تغيير دور المالك.' USING ERRCODE = '42501';
    END IF;
    LOCK TABLE public.riwaq_delegations IN SHARE ROW EXCLUSIVE MODE;
    PERFORM 1 FROM public.profiles WHERE id = p_user FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'الحساب غير موجود.'; END IF;

    DELETE FROM public.riwaq_delegations WHERE user_id = p_user;
    GET DIAGNOSTICS removed = ROW_COUNT;
    UPDATE public.profiles SET role = 'student', updated_at = now()
    WHERE id = p_user AND role <> 'student';
    RETURN removed;
END;
$$;
REVOKE ALL ON FUNCTION public.riwaq_return_to_student_v56(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.riwaq_return_to_student_v56(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.riwaq_v56_room_key(p_name text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$
    SELECT lower(regexp_replace(regexp_replace(btrim(coalesce(p_name, '')), '^قاعة[[:space:]]+', ''), '[[:space:]]+', ' ', 'g'));
$$;

CREATE OR REPLACE FUNCTION public.riwaq_guard_weekly_slot()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    conflict public.weekly_schedule_slots%ROWTYPE;
    registered_room public.riwaq_rooms%ROWTYPE;
    room_key text;
    room_department uuid;
BEGIN
    IF TG_OP = 'UPDATE' AND NEW IS DISTINCT FROM OLD THEN NEW.updated_at := clock_timestamp(); END IF;
    IF NEW.slot_type <> 'lecture' THEN
        NEW.start_time := NULL;
        NEW.end_time := NULL;
        NEW.room_id := NULL;
        RETURN NEW;
    END IF;
    IF NEW.start_time IS NULL OR NEW.end_time IS NULL OR NEW.end_time <= NEW.start_time THEN
        RAISE EXCEPTION 'حدد وقت بداية المحاضرة ونهايتها بالترتيب الصحيح.';
    END IF;

    IF NEW.room_id IS NOT NULL THEN
        SELECT * INTO registered_room FROM public.riwaq_rooms WHERE id = NEW.room_id;
        IF NOT FOUND
            OR (registered_room.university_id IS NOT NULL AND registered_room.university_id IS DISTINCT FROM NEW.university_id)
            OR (registered_room.department_id IS NOT NULL AND registered_room.department_id IS DISTINCT FROM NEW.academic_department_id)
        THEN RAISE EXCEPTION 'القاعة غير متاحة لهذا القسم.'; END IF;
        NEW.room := registered_room.name;
        NEW.location := registered_room.name;
        room_department := registered_room.department_id;
    ELSE
        room_department := NEW.academic_department_id;
    END IF;

    room_key := public.riwaq_v56_room_key(coalesce(nullif(NEW.room, ''), NEW.location));
    PERFORM pg_advisory_xact_lock(hashtext(concat_ws(':', 'riwaqgroup56', NEW.day_of_week,
        coalesce(NEW.academic_group_id::text, NEW.group_code), NEW.academic_stage_id, NEW.study_shift)));
    IF room_key <> '' THEN
        PERFORM pg_advisory_xact_lock(hashtext(concat_ws(':', 'riwaqroom56', NEW.day_of_week, room_key, NEW.university_id)));
    END IF;

    SELECT a.* INTO conflict FROM public.weekly_schedule_slots a
    WHERE a.id IS DISTINCT FROM NEW.id AND a.slot_type = 'lecture'
      AND a.day_of_week = NEW.day_of_week AND a.start_time < NEW.end_time AND NEW.start_time < a.end_time
      AND (a.academic_group_id = NEW.academic_group_id OR
           ((a.academic_group_id IS NULL OR NEW.academic_group_id IS NULL)
            AND a.group_code = NEW.group_code
            AND a.academic_stage_id IS NOT DISTINCT FROM NEW.academic_stage_id
            AND a.academic_department_id IS NOT DISTINCT FROM NEW.academic_department_id
            AND a.study_shift IS NOT DISTINCT FROM NEW.study_shift))
    ORDER BY a.start_time LIMIT 1;
    IF FOUND THEN
        RAISE EXCEPTION 'تداخل محاضرات المجموعة % بين % و%.', NEW.group_code,
            to_char(conflict.start_time, 'HH24:MI'), to_char(conflict.end_time, 'HH24:MI');
    END IF;

    IF room_key <> '' THEN
        SELECT a.* INTO conflict
        FROM public.weekly_schedule_slots a
        LEFT JOIN public.riwaq_rooms old_room ON old_room.id = a.room_id
        WHERE a.id IS DISTINCT FROM NEW.id AND a.slot_type = 'lecture'
          AND a.day_of_week = NEW.day_of_week AND a.start_time < NEW.end_time AND NEW.start_time < a.end_time
          AND a.university_id IS NOT DISTINCT FROM NEW.university_id
          AND (a.room_id = NEW.room_id OR
               ((a.room_id IS NULL OR NEW.room_id IS NULL)
                AND public.riwaq_v56_room_key(coalesce(nullif(a.room, ''), a.location)) = room_key
                AND (room_department IS NULL OR (a.room_id IS NOT NULL AND old_room.department_id IS NULL)
                    OR a.academic_department_id IS NOT DISTINCT FROM room_department)))
        ORDER BY a.start_time LIMIT 1;
        IF FOUND THEN
            RAISE EXCEPTION 'القاعة «%» محجوزة للمجموعة % بين % و%.',
                coalesce(nullif(NEW.room, ''), NEW.location), conflict.group_code,
                to_char(conflict.start_time, 'HH24:MI'), to_char(conflict.end_time, 'HH24:MI');
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.riwaq_save_weekly_v56(p_group uuid, p_rows jsonb, p_expected jsonb)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    track record;
    entry record;
    original public.weekly_schedule_slots%ROWTYPE;
    replacement public.weekly_schedule_slots%ROWTYPE;
    staged jsonb := '[]'::jsonb;
    removed uuid[] := ARRAY[]::uuid[];
    remove_id uuid;
    changed integer := 0;
    may_create boolean;
    may_update boolean;
    may_delete boolean;
BEGIN
    IF (SELECT auth.uid()) IS NULL THEN
        RAISE EXCEPTION 'يلزم تسجيل الدخول.' USING ERRCODE = '42501';
    END IF;
    IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array'
        OR jsonb_typeof(p_expected) IS DISTINCT FROM 'array'
        OR jsonb_array_length(p_rows) > 120
    THEN RAISE EXCEPTION 'بيانات الجدول غير صالحة.'; END IF;

    LOCK TABLE public.weekly_schedule_slots IN SHARE ROW EXCLUSIVE MODE;

    SELECT g.id, g.code, g.shift, g.stage_id, s.department_id, d.university_id
      INTO track
      FROM public.academic_groups g
      JOIN public.academic_stages s ON s.id = g.stage_id
      JOIN public.academic_departments d ON d.id = s.department_id
      WHERE g.id = p_group AND g.active AND s.active AND d.active;
    IF NOT FOUND THEN RAISE EXCEPTION 'المجموعة غير موجودة أو غير مفعّلة.'; END IF;

    may_create := public.riwaq_can_action('timetable','create',track.university_id,track.department_id,track.stage_id,track.shift,track.code);
    may_update := public.riwaq_can_action('timetable','update',track.university_id,track.department_id,track.stage_id,track.shift,track.code);
    may_delete := public.riwaq_can_action('timetable','delete',track.university_id,track.department_id,track.stage_id,track.shift,track.code);
    IF NOT (may_create OR may_update OR may_delete) THEN
        RAISE EXCEPTION 'لا تملك صلاحية تغيير جدول هذه المجموعة.' USING ERRCODE = '42501';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.weekly_schedule_slots w
        WHERE w.academic_group_id IS NULL AND w.group_code = track.code
          AND w.academic_department_id = track.department_id AND w.academic_stage_id = track.stage_id
          AND w.study_shift = track.shift
    ) THEN RAISE EXCEPTION 'توجد فترات قديمة لهذا المسار دون معرّف مجموعة. افحص الربط قبل تعديلها.'; END IF;

    IF jsonb_array_length(p_expected) <> (SELECT count(*) FROM public.weekly_schedule_slots WHERE academic_group_id = p_group)
       OR EXISTS (
           SELECT 1 FROM public.weekly_schedule_slots w
           WHERE w.academic_group_id = p_group AND NOT EXISTS (
               SELECT 1 FROM jsonb_to_recordset(p_expected) AS e(id uuid, updated_at timestamptz)
               WHERE e.id = w.id AND e.updated_at = w.updated_at
           )
       )
    THEN RAISE EXCEPTION 'تغيّر الجدول منذ فتحه. حدّث الصفحة ثم أعد التعديل.' USING ERRCODE = '40001'; END IF;

    IF EXISTS (
        SELECT 1
        FROM jsonb_to_recordset(p_rows) AS r(id uuid, day_of_week integer, slot_order integer)
        GROUP BY r.day_of_week, r.slot_order HAVING count(*) > 1
    ) OR EXISTS (
        SELECT 1 FROM jsonb_to_recordset(p_rows) AS r(id uuid)
        WHERE r.id IS NOT NULL GROUP BY r.id HAVING count(*) > 1
    ) THEN RAISE EXCEPTION 'هناك فترة مكررة في الجدول.'; END IF;

    FOR entry IN
        SELECT * FROM jsonb_to_recordset(p_rows) AS r(
            id uuid, day_of_week smallint, slot_order smallint, slot_type text, title text,
            subject_id uuid, doctor_name text, start_time time, end_time time,
            room text, room_id uuid, card_color text, keep boolean
        )
    LOOP
        IF entry.day_of_week IS NULL OR entry.day_of_week NOT BETWEEN 0 AND 6
           OR entry.slot_order IS NULL OR entry.slot_order NOT BETWEEN 1 AND 120
           OR entry.slot_type IS NULL OR entry.slot_type NOT IN ('lecture', 'break', 'off')
        THEN RAISE EXCEPTION 'اليوم أو ترتيب الفترة أو نوعها غير صالح.'; END IF;

        SELECT * INTO original FROM public.weekly_schedule_slots w
        WHERE w.id = entry.id AND w.academic_group_id = p_group;
        IF entry.id IS NOT NULL AND NOT FOUND THEN
            RAISE EXCEPTION 'الفترة لا تتبع هذه المجموعة.' USING ERRCODE = '42501';
        END IF;
        IF entry.keep IS TRUE THEN
            IF entry.id IS NULL OR entry.day_of_week IS DISTINCT FROM original.day_of_week
                OR entry.slot_order IS DISTINCT FROM original.slot_order
            THEN RAISE EXCEPTION 'موقع الفترة المحفوظة لا يطابق الجدول.'; END IF;
            CONTINUE;
        END IF;
        IF entry.subject_id IS NOT NULL AND entry.subject_id IS DISTINCT FROM original.subject_id AND NOT EXISTS (
            SELECT 1 FROM public.subjects s WHERE s.id = entry.subject_id
              AND s.academic_department_id = track.department_id AND s.academic_stage_id = track.stage_id
              AND s.study_shift = track.shift AND (s.group_code IS NULL OR s.group_code = track.code)
        ) THEN RAISE EXCEPTION 'المادة لا تتبع مسار المجموعة.'; END IF;
        IF entry.room_id IS NOT NULL AND entry.room_id IS DISTINCT FROM original.room_id AND NOT EXISTS (
            SELECT 1 FROM public.riwaq_rooms r WHERE r.id = entry.room_id AND r.active
        ) THEN RAISE EXCEPTION 'القاعة غير مفعّلة.'; END IF;

        replacement := original;
        replacement.id := coalesce(entry.id, gen_random_uuid());
        replacement.academic_group_id := p_group;
        replacement.group_code := track.code;
        replacement.academic_department_id := track.department_id;
        replacement.academic_stage_id := track.stage_id;
        replacement.university_id := track.university_id;
        replacement.study_shift := track.shift;
        replacement.day_of_week := entry.day_of_week;
        replacement.slot_order := entry.slot_order;
        replacement.slot_type := entry.slot_type;
        replacement.title := left(btrim(coalesce(entry.title, '')), 120);
        replacement.subject_id := entry.subject_id;
        replacement.doctor_name := nullif(left(btrim(coalesce(entry.doctor_name, '')), 100), '');
        replacement.start_time := entry.start_time;
        replacement.end_time := entry.end_time;
        replacement.room := nullif(left(btrim(coalesce(entry.room, '')), 100), '');
        replacement.location := coalesce(replacement.room, '');
        replacement.room_id := entry.room_id;
        replacement.card_color := entry.card_color;
        replacement.is_visible := coalesce(original.is_visible, true);
        replacement.notes := coalesce(original.notes, '');
        replacement.created_at := coalesce(original.created_at, now());
        replacement.updated_at := original.updated_at;

        IF entry.id IS NULL THEN
            IF NOT may_create THEN RAISE EXCEPTION 'لا تملك صلاحية إضافة فترة.' USING ERRCODE = '42501'; END IF;
        ELSIF to_jsonb(replacement) IS NOT DISTINCT FROM to_jsonb(original) THEN
            CONTINUE;
        ELSE
            IF NOT may_update THEN RAISE EXCEPTION 'لا تملك صلاحية تعديل فترة محفوظة.' USING ERRCODE = '42501'; END IF;
            removed := array_append(removed, original.id);
        END IF;
        replacement.updated_at := clock_timestamp();
        staged := staged || jsonb_build_array(to_jsonb(replacement));
    END LOOP;

    FOR remove_id IN SELECT w.id FROM public.weekly_schedule_slots w
        WHERE w.academic_group_id = p_group AND NOT EXISTS (
            SELECT 1 FROM jsonb_to_recordset(p_rows) AS r(id uuid) WHERE r.id = w.id
        )
    LOOP
        IF NOT may_delete THEN RAISE EXCEPTION 'لا تملك صلاحية حذف فترة.' USING ERRCODE = '42501'; END IF;
        removed := array_append(removed, remove_id);
        changed := changed + 1;
    END LOOP;

    -- Reinsert only changed rows, preserving their identifiers and creation time.
    -- Validates the final layout without comparing it with its own superseded slots.
    DELETE FROM public.weekly_schedule_slots WHERE id = ANY(removed);
    INSERT INTO public.weekly_schedule_slots
    SELECT * FROM jsonb_populate_recordset(NULL::public.weekly_schedule_slots, staged);
    RETURN changed + jsonb_array_length(staged);
END;
$$;
REVOKE ALL ON FUNCTION public.riwaq_save_weekly_v56(uuid,jsonb,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.riwaq_save_weekly_v56(uuid,jsonb,jsonb) TO authenticated;

-- Only rows with an exact, already-recorded track are eligible. Never infer a track from A/B/C/D alone.
CREATE OR REPLACE FUNCTION public.riwaq_link_weekly_track_v56(p_group uuid, p_rows uuid[])
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    track record;
    linked integer;
BEGIN
    IF NOT public.riwaq_is_owner() THEN
        RAISE EXCEPTION 'ربط الفترات القديمة متاح للمالك فقط.' USING ERRCODE = '42501';
    END IF;
    IF coalesce(cardinality(p_rows), 0) NOT BETWEEN 1 AND 120 THEN
        RAISE EXCEPTION 'اختر فترات الربط أولًا.';
    END IF;
    LOCK TABLE public.weekly_schedule_slots IN SHARE ROW EXCLUSIVE MODE;
    SELECT g.code, g.shift, g.stage_id, s.department_id, d.university_id INTO track
    FROM public.academic_groups g
    JOIN public.academic_stages s ON s.id = g.stage_id
    JOIN public.academic_departments d ON d.id = s.department_id
    WHERE g.id = p_group AND g.active AND s.active AND d.active;
    IF NOT FOUND THEN RAISE EXCEPTION 'المجموعة غير موجودة أو مؤرشفة.'; END IF;

    UPDATE public.weekly_schedule_slots
    SET academic_group_id = p_group, university_id = track.university_id
    WHERE id = ANY(p_rows) AND academic_group_id IS NULL
      AND group_code = track.code AND academic_department_id = track.department_id
      AND academic_stage_id = track.stage_id AND study_shift = track.shift
      AND (university_id IS NULL OR university_id = track.university_id);
    GET DIAGNOSTICS linked = ROW_COUNT;
    IF linked <> cardinality(p_rows) THEN
        RAISE EXCEPTION 'بعض الفترات لا تطابق المسار المسجل. لم يتم ربط أي فترة.';
    END IF;
    RETURN linked;
END;
$$;
REVOKE ALL ON FUNCTION public.riwaq_link_weekly_track_v56(uuid,uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.riwaq_link_weekly_track_v56(uuid,uuid[]) TO authenticated;

-- v57


ALTER TABLE public.riwaq_overlays ADD COLUMN IF NOT EXISTS university_id uuid REFERENCES public.riwaq_universities(id);
ALTER TABLE public.riwaq_overlays ADD COLUMN IF NOT EXISTS department_id uuid REFERENCES public.academic_departments(id);
ALTER TABLE public.riwaq_overlays ADD COLUMN IF NOT EXISTS stage_id uuid REFERENCES public.academic_stages(id);
ALTER TABLE public.riwaq_overlays ADD COLUMN IF NOT EXISTS shift text CHECK (shift IN ('morning','evening'));
ALTER TABLE public.riwaq_overlays ADD COLUMN IF NOT EXISTS group_code text;
ALTER TABLE public.riwaq_overlays ADD COLUMN IF NOT EXISTS room_id uuid REFERENCES public.riwaq_rooms(id) ON DELETE RESTRICT;
ALTER TABLE public.riwaq_posts ADD COLUMN IF NOT EXISTS room_id uuid REFERENCES public.riwaq_rooms(id) ON DELETE RESTRICT;
ALTER TABLE public.riwaq_notifications ADD COLUMN IF NOT EXISTS room_id uuid REFERENCES public.riwaq_rooms(id) ON DELETE RESTRICT;
ALTER TABLE public.riwaq_posts ADD COLUMN IF NOT EXISTS subject_id uuid REFERENCES public.subjects(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS riwaq57_posts_subject ON public.riwaq_posts(subject_id) WHERE subject_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS riwaq57_visible_room_groups ON public.weekly_schedule_slots(room_id,academic_group_id)
WHERE room_id IS NOT NULL AND is_visible AND slot_type = 'lecture';

ALTER TABLE public.riwaq_delegations DROP CONSTRAINT IF EXISTS riwaq_delegations_permission_check;
ALTER TABLE public.riwaq_delegations ADD CONSTRAINT riwaq_delegations_permission_check CHECK (
 permission IN ('events','resources','announcements','assignments','exams','timetable','rooms','materials','notes','review','reports')
);
-- Preserve access from the old combined permission once. Subsequent edits are independent.
WITH migration AS (
 INSERT INTO public.riwaq_schema_migrations(migration_key) VALUES ('v57_resources_grants')
 ON CONFLICT DO NOTHING RETURNING migration_key
)
INSERT INTO public.riwaq_delegations(user_id,permission,university_id,department_id,stage_id,shift,group_code,
 enabled,can_view,can_create,can_update,can_hide,can_delete)
SELECT d.user_id,'resources',d.university_id,d.department_id,d.stage_id,d.shift,d.group_code,
 d.enabled,d.can_view,d.can_create,d.can_update,d.can_hide,d.can_delete
FROM public.riwaq_delegations d CROSS JOIN migration WHERE d.permission = 'events';

CREATE OR REPLACE FUNCTION public.riwaq_post_permission(p_kind text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
 SELECT CASE p_kind WHEN 'event' THEN 'events' WHEN 'resource' THEN 'resources' WHEN 'old_exam' THEN 'resources'
   WHEN 'exam_alert' THEN 'exams' ELSE 'announcements' END;
$$;

CREATE OR REPLACE FUNCTION public.riwaq_can_read_room_v57(p_room uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
 SELECT p_room IS NULL OR EXISTS (
   SELECT 1 FROM public.profiles p
   JOIN public.weekly_schedule_slots w ON w.academic_group_id = p.academic_group_id
   JOIN public.riwaq_rooms r ON r.id = p_room AND r.active
   WHERE p.id = (SELECT auth.uid()) AND w.room_id = p_room AND w.is_visible AND w.slot_type = 'lecture'
 );
$$;
REVOKE ALL ON FUNCTION public.riwaq_can_read_room_v57(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.riwaq_can_read_room_v57(uuid) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.riwaq_validate_publication_v57()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
 target_room record;
 target_subject record;
BEGIN
 IF TG_TABLE_NAME = 'riwaq_posts' THEN
   IF NEW.subject_id IS NOT NULL THEN
     IF NEW.kind NOT IN ('resource','old_exam') OR NEW.room_id IS NOT NULL THEN
       RAISE EXCEPTION 'Only subject resources or past papers can be linked to a subject.';
     END IF;
     SELECT university_id, academic_department_id, academic_stage_id, study_shift, group_code
     INTO STRICT target_subject FROM public.subjects WHERE id = NEW.subject_id;
     NEW.university_id := target_subject.university_id;
     NEW.department_id := target_subject.academic_department_id;
     NEW.stage_id := target_subject.academic_stage_id;
     NEW.shift := target_subject.study_shift;
     NEW.group_code := target_subject.group_code;
   ELSIF NEW.kind IN ('resource','old_exam') THEN
     IF TG_OP = 'INSERT' THEN RAISE EXCEPTION 'Choose a subject before adding resources or past papers.'; END IF;
     IF OLD.subject_id IS NOT NULL OR OLD.kind NOT IN ('resource','old_exam') THEN
       RAISE EXCEPTION 'Keep the resource linked to a subject.';
     END IF;
   END IF;
 END IF;
 IF NEW.room_id IS NOT NULL THEN
   SELECT university_id, department_id, active INTO STRICT target_room
   FROM public.riwaq_rooms WHERE id = NEW.room_id;
   IF NOT target_room.active THEN
     IF TG_OP = 'INSERT' THEN RAISE EXCEPTION 'Choose an active room.'; END IF;
     IF OLD.room_id IS DISTINCT FROM NEW.room_id THEN RAISE EXCEPTION 'Choose an active room.'; END IF;
   END IF;
   IF target_room.department_id IS NOT NULL AND NEW.department_id IS NOT NULL
      AND target_room.department_id <> NEW.department_id THEN
     RAISE EXCEPTION 'The selected room is in a different department.';
   END IF;
   IF target_room.university_id IS NOT NULL AND NEW.university_id IS NOT NULL
      AND target_room.university_id <> NEW.university_id THEN
     RAISE EXCEPTION 'The selected room is in a different university.';
   END IF;
   NEW.university_id := coalesce(target_room.university_id, NEW.university_id);
   NEW.department_id := coalesce(target_room.department_id, NEW.department_id);
 END IF;
 RETURN NEW;
END;
$$;

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['riwaq_overlays','riwaq_posts','riwaq_notifications'] LOOP
   EXECUTE format('DROP TRIGGER IF EXISTS riwaq00_publication_scope_v57 ON public.%I', t);
   EXECUTE format('CREATE TRIGGER riwaq00_publication_scope_v57 BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.riwaq_validate_publication_v57()', t);
 END LOOP;
END;
$$;

DROP POLICY IF EXISTS riwaq57_overlays_scope ON public.riwaq_overlays;
CREATE POLICY riwaq57_overlays_scope ON public.riwaq_overlays AS RESTRICTIVE
FOR SELECT TO authenticated USING (
 (public.riwaq_v56_can_read_notice(university_id,department_id,stage_id,shift,group_code)
    AND public.riwaq_can_read_room_v57(room_id))
 OR public.riwaq_is_owner()
);
DROP POLICY IF EXISTS riwaq57_overlays_guest ON public.riwaq_overlays;
CREATE POLICY riwaq57_overlays_guest ON public.riwaq_overlays AS RESTRICTIVE
FOR SELECT TO anon USING (
 university_id IS NULL AND department_id IS NULL AND stage_id IS NULL
 AND shift IS NULL AND group_code IS NULL AND room_id IS NULL
);

DROP POLICY IF EXISTS riwaq57_posts_scope ON public.riwaq_posts;
CREATE POLICY riwaq57_posts_scope ON public.riwaq_posts AS RESTRICTIVE
FOR SELECT TO anon, authenticated USING (
 (subject_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.subjects s WHERE s.id = riwaq_posts.subject_id AND s.is_visible))
 OR (subject_id IS NULL AND public.riwaq_v56_can_read_notice(university_id,department_id,stage_id,shift,group_code)
    AND public.riwaq_can_read_room_v57(room_id))
 OR CASE WHEN (SELECT auth.uid()) IS NOT NULL
    THEN public.riwaq_can(public.riwaq_post_permission(kind),university_id,department_id,stage_id,shift,group_code)
    ELSE false END
);

DROP POLICY IF EXISTS riwaq57_notifications_room ON public.riwaq_notifications;
CREATE POLICY riwaq57_notifications_room ON public.riwaq_notifications AS RESTRICTIVE
FOR SELECT TO anon, authenticated USING (
 public.riwaq_can_read_room_v57(room_id)
 OR CASE WHEN (SELECT auth.uid()) IS NOT NULL
    THEN public.riwaq_can('announcements',university_id,department_id,stage_id,shift,group_code)
    ELSE false END
);

CREATE OR REPLACE FUNCTION public.riwaq_guard_job_title_v57()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
 IF (SELECT auth.uid()) IS NOT NULL AND NOT public.riwaq_is_owner() THEN
   IF TG_OP = 'INSERT' THEN
     IF coalesce(NEW.job_title, '') <> '' THEN RAISE EXCEPTION 'Only the owner can assign a title.' USING ERRCODE = '42501'; END IF;
   ELSIF NEW.job_title IS DISTINCT FROM OLD.job_title THEN
     RAISE EXCEPTION 'Only the owner can assign a title.' USING ERRCODE = '42501';
   END IF;
 END IF;
 RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS riwaq57_guard_job_title ON public.profiles;
CREATE TRIGGER riwaq57_guard_job_title BEFORE INSERT OR UPDATE OF job_title ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.riwaq_guard_job_title_v57();

CREATE OR REPLACE FUNCTION public.riwaq_save_delegation_v57(p_id uuid, p_rule jsonb, p_title text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
 r public.riwaq_delegations;
 saved uuid;
BEGIN
 IF NOT public.riwaq_is_owner() THEN RAISE EXCEPTION 'Owner access required.' USING ERRCODE = '42501'; END IF;
 r := jsonb_populate_record(NULL::public.riwaq_delegations, p_rule);
 r.enabled := coalesce(r.enabled, true);
 r.can_view := coalesce(r.can_view, false);
 r.can_create := coalesce(r.can_create, false);
 r.can_update := coalesce(r.can_update, false);
 r.can_hide := coalesce(r.can_hide, false);
 r.can_delete := coalesce(r.can_delete, false);
 IF r.user_id IS NULL OR r.user_id = auth.uid() THEN RAISE EXCEPTION 'Choose a different account.'; END IF;
 IF NOT (coalesce(r.can_view,false) OR coalesce(r.can_create,false) OR coalesce(r.can_update,false)
     OR coalesce(r.can_hide,false) OR coalesce(r.can_delete,false)) THEN RAISE EXCEPTION 'Choose at least one permission.'; END IF;
 IF char_length(coalesce(p_title,'')) > 100 THEN RAISE EXCEPTION 'The role title is too long.'; END IF;
 -- Serialize writes for this account, including simultaneous requests from two tabs.
 LOCK TABLE public.riwaq_delegations IN SHARE ROW EXCLUSIVE MODE;
 PERFORM 1 FROM public.profiles WHERE id = r.user_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Account not found.'; END IF;
 IF p_id IS NULL THEN
   SELECT id INTO p_id FROM public.riwaq_delegations d WHERE d.user_id = r.user_id
   AND d.permission = r.permission AND d.university_id IS NOT DISTINCT FROM r.university_id
   AND d.department_id IS NOT DISTINCT FROM r.department_id AND d.stage_id IS NOT DISTINCT FROM r.stage_id
   AND d.shift IS NOT DISTINCT FROM r.shift AND d.group_code IS NOT DISTINCT FROM r.group_code;
 END IF;
 IF p_id IS NULL THEN
   INSERT INTO public.riwaq_delegations(user_id,permission,university_id,department_id,stage_id,shift,group_code,
     enabled,can_view,can_create,can_update,can_hide,can_delete)
   VALUES(r.user_id,r.permission,r.university_id,r.department_id,r.stage_id,r.shift,r.group_code,
     r.enabled,r.can_view,r.can_create,r.can_update,r.can_hide,r.can_delete) RETURNING id INTO saved;
 ELSE
   UPDATE public.riwaq_delegations SET permission=r.permission, university_id=r.university_id,
     department_id=r.department_id, stage_id=r.stage_id, shift=r.shift, group_code=r.group_code,
     enabled=r.enabled, can_view=r.can_view, can_create=r.can_create, can_update=r.can_update,
     can_hide=r.can_hide, can_delete=r.can_delete WHERE id=p_id AND user_id=r.user_id RETURNING id INTO saved;
 END IF;
 IF saved IS NULL THEN RAISE EXCEPTION 'This delegation no longer belongs to the selected account.'; END IF;
 UPDATE public.profiles SET job_title = btrim(coalesce(p_title,'')) WHERE id = r.user_id;
 RETURN saved;
END;
$$;
REVOKE ALL ON FUNCTION public.riwaq_save_delegation_v57(uuid,jsonb,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.riwaq_save_delegation_v57(uuid,jsonb,text) TO authenticated;

-- Existing stored public URLs are decoded to paths by the client before requesting a signed URL.
UPDATE storage.buckets SET public = false WHERE id = 'riwaq-avatars';
DROP POLICY IF EXISTS "Riwaq avatar public read" ON storage.objects;
DROP POLICY IF EXISTS riwaq57_avatar_private_read ON storage.objects;
CREATE POLICY riwaq57_avatar_private_read ON storage.objects FOR SELECT TO authenticated USING (
 bucket_id = 'riwaq-avatars' AND ((storage.foldername(name))[1] = (SELECT auth.uid())::text OR public.riwaq_is_owner())
);
DROP POLICY IF EXISTS riwaq57_avatar_read_guard ON storage.objects;
CREATE POLICY riwaq57_avatar_read_guard ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated USING (
 bucket_id <> 'riwaq-avatars' OR (storage.foldername(name))[1] = (SELECT auth.uid())::text OR public.riwaq_is_owner()
);
DROP POLICY IF EXISTS riwaq57_avatar_guest_guard ON storage.objects;
CREATE POLICY riwaq57_avatar_guest_guard ON storage.objects AS RESTRICTIVE FOR SELECT TO anon USING (
 bucket_id <> 'riwaq-avatars'
);

CREATE OR REPLACE FUNCTION public.riwaq_push_recipients_v57(
 p_kind text, p_university uuid, p_department uuid, p_stage uuid, p_shift text, p_group text, p_room uuid
) RETURNS TABLE(id uuid, endpoint text, p256dh text, auth_key text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
 SELECT picked.id, picked.endpoint, picked.p256dh, picked.auth_key
 FROM public.riwaq_push_recipients_v56(p_kind,p_university,p_department,p_stage,p_shift,p_group) picked
 JOIN public.riwaq_push_subscriptions sub ON sub.id = picked.id
 JOIN public.profiles p ON p.id = sub.user_id
 WHERE p_room IS NULL OR EXISTS (
   SELECT 1 FROM public.weekly_schedule_slots w
   JOIN public.riwaq_rooms r ON r.id = p_room AND r.active
   WHERE w.room_id = p_room AND w.academic_group_id = p.academic_group_id
     AND w.is_visible AND w.slot_type = 'lecture'
 )
 ORDER BY picked.id;
$$;
REVOKE ALL ON FUNCTION public.riwaq_push_recipients_v57(text,uuid,uuid,uuid,text,text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.riwaq_push_recipients_v57(text,uuid,uuid,uuid,text,text,uuid) TO service_role;

-- v58


-- Derive missing fields only when the saved stage identifies the department.
UPDATE public.subjects sub
SET academic_department_id = stage.department_id,
    university_id = coalesce(sub.university_id, dep.university_id)
FROM public.academic_stages stage
JOIN public.academic_departments dep ON dep.id = stage.department_id
WHERE sub.academic_stage_id = stage.id
  AND (sub.academic_department_id IS NULL OR sub.academic_department_id = stage.department_id)
  AND (sub.academic_department_id IS NULL OR (sub.university_id IS NULL AND dep.university_id IS NOT NULL));

-- The v34 migration already identified this historical path. Restrict recovery to
-- rows that predate that migration and are still entirely unassigned.
WITH legacy AS (
 SELECT dep.id AS department_id, stage.id AS stage_id, dep.university_id, m.applied_at
 FROM public.academic_departments dep
 JOIN public.academic_stages stage ON stage.department_id = dep.id
 JOIN public.riwaq_universities u ON u.id = dep.university_id
 CROSS JOIN public.riwaq_schema_migrations m
 WHERE u.name = 'جامعة الشيخ الطوسي'
   AND dep.name IN ('هندسة الأمن السيبراني','هندسة الامن السيبراني')
   AND stage.name IN ('الثانية','المرحلة الثانية') AND m.migration_key = 'legacy_scope_verified_v34'
 ORDER BY dep.id, stage.id LIMIT 1
)
UPDATE public.subjects sub
SET academic_department_id = l.department_id, academic_stage_id = l.stage_id,
    university_id = l.university_id, study_shift = 'morning'
FROM legacy l
WHERE sub.created_at <= l.applied_at AND sub.academic_department_id IS NULL
  AND sub.academic_stage_id IS NULL AND sub.study_shift IS NULL AND sub.university_id IS NULL;

-- Calculate a synthetic audience from an existing academic path. This does not
-- return an account, session, private profile or unpublished content.
CREATE OR REPLACE FUNCTION public.riwaq_preview_publications_v58(
 p_department uuid, p_stage uuid, p_shift text, p_group uuid
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
 school uuid;
 group_code_value text;
BEGIN
 IF NOT public.riwaq_is_owner() THEN
   RAISE EXCEPTION 'المعاينة للمالك فقط.' USING ERRCODE = '42501';
 END IF;
 IF p_department IS NOT NULL THEN
   SELECT d.university_id INTO STRICT school FROM public.academic_departments d
   JOIN public.academic_stages s ON s.department_id = d.id
   WHERE d.id = p_department AND s.id = p_stage AND p_shift IN ('morning','evening');
   IF p_group IS NOT NULL THEN
     SELECT g.code INTO STRICT group_code_value FROM public.academic_groups g
     WHERE g.id = p_group AND g.stage_id = p_stage AND g.shift = p_shift;
   END IF;
 ELSIF p_stage IS NOT NULL OR p_shift IS NOT NULL OR p_group IS NOT NULL THEN
   RAISE EXCEPTION 'اختر مسارًا صالحًا للمعاينة.';
 END IF;
 RETURN (
   WITH rows AS (
     SELECT 'posts' AS section, to_jsonb(p) - 'created_by' AS item,
       p.university_id,p.department_id,p.stage_id,p.shift,p.group_code,p.room_id,p.pinned,p.created_at
     FROM public.riwaq_posts p
     WHERE p.subject_id IS NULL AND p.published
       AND (p.publish_at IS NULL OR p.publish_at <= now()) AND (p.expires_at IS NULL OR p.expires_at > now())
     UNION ALL
     SELECT 'notifications', to_jsonb(n) - 'created_by',
       n.university_id,n.department_id,n.stage_id,n.shift,n.group_code,n.room_id,false,n.created_at
     FROM public.riwaq_notifications n WHERE n.published
       AND (n.publish_at IS NULL OR n.publish_at <= now()) AND (n.expires_at IS NULL OR n.expires_at > now())
     UNION ALL
     SELECT 'overlays', to_jsonb(o),
       o.university_id,o.department_id,o.stage_id,o.shift,o.group_code,o.room_id,false,o.created_at
     FROM public.riwaq_overlays o WHERE o.active
       AND (o.starts_on IS NULL OR o.starts_on <= CURRENT_DATE) AND (o.ends_on IS NULL OR o.ends_on >= CURRENT_DATE)
   ), filtered AS (
     SELECT *, row_number() OVER (PARTITION BY section ORDER BY pinned DESC,created_at DESC) AS position
     FROM rows r WHERE (r.university_id IS NULL OR r.university_id = school)
       AND (r.department_id IS NULL OR r.department_id = p_department)
       AND (r.stage_id IS NULL OR r.stage_id = p_stage)
       AND (r.shift IS NULL OR r.shift = p_shift)
       AND (r.group_code IS NULL OR r.group_code = group_code_value)
       AND (r.room_id IS NULL OR EXISTS (
         SELECT 1 FROM public.weekly_schedule_slots w
         JOIN public.riwaq_rooms room ON room.id = w.room_id AND room.active
         WHERE w.academic_group_id = p_group AND w.room_id = r.room_id
           AND w.is_visible AND w.slot_type = 'lecture'
       ))
   ), sections AS (
     SELECT section, jsonb_agg(item ORDER BY position) AS items
     FROM filtered WHERE position <= 100 GROUP BY section
   )
   SELECT coalesce(jsonb_object_agg(section,items),'{}'::jsonb) FROM sections
 );
END;
$$;
REVOKE ALL ON FUNCTION public.riwaq_preview_publications_v58(uuid,uuid,text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.riwaq_preview_publications_v58(uuid,uuid,text,uuid) TO authenticated;

CREATE TABLE IF NOT EXISTS public.riwaq_weekly_drafts (
 group_id uuid PRIMARY KEY REFERENCES public.academic_groups(id) ON DELETE CASCADE,
 slots jsonb NOT NULL CHECK (jsonb_typeof(slots) = 'array' AND jsonb_array_length(slots) <= 840),
 expected jsonb NOT NULL CHECK (jsonb_typeof(expected) = 'array' AND jsonb_array_length(expected) <= 840),
 saved_at timestamptz NOT NULL DEFAULT now(),
 revision uuid NOT NULL DEFAULT gen_random_uuid()
);
ALTER TABLE public.riwaq_weekly_drafts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS riwaq58_weekly_draft_owner ON public.riwaq_weekly_drafts;
CREATE POLICY riwaq58_weekly_draft_owner ON public.riwaq_weekly_drafts FOR ALL TO authenticated
USING (public.riwaq_is_owner()) WITH CHECK (public.riwaq_is_owner());
GRANT SELECT, INSERT, UPDATE, DELETE ON public.riwaq_weekly_drafts TO authenticated;

CREATE TABLE IF NOT EXISTS public.riwaq_weekly_versions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 group_id uuid NOT NULL REFERENCES public.academic_groups(id) ON DELETE CASCADE,
 slots jsonb NOT NULL,
 saved_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS riwaq58_weekly_history ON public.riwaq_weekly_versions(group_id,saved_at DESC);
ALTER TABLE public.riwaq_weekly_versions ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS riwaq58_weekly_version_owner ON public.riwaq_weekly_versions;
CREATE POLICY riwaq58_weekly_version_owner ON public.riwaq_weekly_versions FOR SELECT TO authenticated
USING (public.riwaq_is_owner());
GRANT SELECT ON public.riwaq_weekly_versions TO authenticated;

CREATE OR REPLACE FUNCTION public.riwaq_publish_weekly_v58(
 p_group uuid, p_rows jsonb, p_expected jsonb, p_draft_revision uuid DEFAULT NULL
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
 prior jsonb;
 changed integer;
BEGIN
 LOCK TABLE public.weekly_schedule_slots IN SHARE ROW EXCLUSIVE MODE;
 IF p_draft_revision IS NOT NULL THEN
   IF NOT public.riwaq_is_owner() THEN RAISE EXCEPTION 'المسودات للمالك فقط.' USING ERRCODE = '42501'; END IF;
   PERFORM 1 FROM public.riwaq_weekly_drafts WHERE group_id = p_group AND revision = p_draft_revision FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'تغيّرت المسودة. افتحها من جديد.' USING ERRCODE = '40001'; END IF;
 END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(w) ORDER BY w.day_of_week,w.slot_order),'[]'::jsonb)
 INTO prior FROM public.weekly_schedule_slots w WHERE w.academic_group_id = p_group;
 changed := public.riwaq_save_weekly_v56(p_group,p_rows,p_expected);
 IF changed > 0 THEN
   INSERT INTO public.riwaq_weekly_versions(group_id,slots) VALUES(p_group,prior);
 END IF;
 IF p_draft_revision IS NOT NULL THEN
   DELETE FROM public.riwaq_weekly_drafts WHERE group_id = p_group AND revision = p_draft_revision;
 END IF;
 RETURN changed;
END;
$$;
REVOKE ALL ON FUNCTION public.riwaq_publish_weekly_v58(uuid,jsonb,jsonb,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.riwaq_publish_weekly_v58(uuid,jsonb,jsonb,uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.riwaq_restore_weekly_v58(p_version uuid,p_expected jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
 history public.riwaq_weekly_versions;
 restored jsonb;
 prior jsonb;
 changed integer;
 metadata_changes integer;
BEGIN
 IF NOT public.riwaq_is_owner() THEN
   RAISE EXCEPTION 'الاستعادة للمالك فقط.' USING ERRCODE = '42501';
 END IF;
 LOCK TABLE public.weekly_schedule_slots IN SHARE ROW EXCLUSIVE MODE;
 SELECT * INTO STRICT history FROM public.riwaq_weekly_versions WHERE id = p_version;
 SELECT coalesce(jsonb_agg(to_jsonb(w) ORDER BY w.day_of_week,w.slot_order),'[]'::jsonb)
 INTO prior FROM public.weekly_schedule_slots w WHERE w.academic_group_id = history.group_id;
 SELECT coalesce(jsonb_agg(item || jsonb_build_object('id',w.id)),'[]'::jsonb)
 INTO restored FROM jsonb_array_elements(history.slots) item
 LEFT JOIN public.weekly_schedule_slots w ON w.academic_group_id = history.group_id
   AND w.id = (item->>'id')::uuid;
 changed := public.riwaq_publish_weekly_v58(history.group_id,restored,p_expected);
 UPDATE public.weekly_schedule_slots w SET
   is_visible = (item->>'is_visible')::boolean, notes = coalesce(item->>'notes','')
 FROM jsonb_array_elements(history.slots) item
 WHERE w.academic_group_id = history.group_id
   AND w.day_of_week = (item->>'day_of_week')::integer AND w.slot_order = (item->>'slot_order')::integer
   AND (w.is_visible,w.notes) IS DISTINCT FROM ((item->>'is_visible')::boolean,coalesce(item->>'notes',''));
 GET DIAGNOSTICS metadata_changes = ROW_COUNT;
 IF changed = 0 AND metadata_changes > 0 THEN
   INSERT INTO public.riwaq_weekly_versions(group_id,slots) VALUES(history.group_id,prior);
 END IF;
 RETURN changed + metadata_changes;
END;
$$;
REVOKE ALL ON FUNCTION public.riwaq_restore_weekly_v58(uuid,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.riwaq_restore_weekly_v58(uuid,jsonb) TO authenticated;

-- Feedback is a campus-wide inbox. Delegates can read or resolve entries,
-- while authorship, message content and attachment references stay immutable.
CREATE OR REPLACE FUNCTION public.riwaq_feedback_access_v58(p_edit boolean)
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$
 SELECT public.riwaq_can_action('reports','update')
    OR (NOT p_edit AND public.riwaq_can_action('reports','view'));
$$;
REVOKE ALL ON FUNCTION public.riwaq_feedback_access_v58(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.riwaq_feedback_access_v58(boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.riwaq_feedback_status_only_v58()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
 IF (SELECT auth.uid()) IS NOT NULL AND NOT public.riwaq_is_owner()
    AND (to_jsonb(OLD) - 'resolved') IS DISTINCT FROM (to_jsonb(NEW) - 'resolved') THEN
   RAISE EXCEPTION 'يمكن للمشرف تعديل حالة البلاغ فقط.' USING ERRCODE = '42501';
 END IF;
 RETURN NEW;
END;
$$;

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['reports','student_suggestions'] LOOP
   EXECUTE format('DROP POLICY IF EXISTS riwaq58_feedback_read ON public.%I',t);
   EXECUTE format('CREATE POLICY riwaq58_feedback_read ON public.%I FOR SELECT TO authenticated USING (public.riwaq_feedback_access_v58(false))',t);
   EXECUTE format('DROP POLICY IF EXISTS riwaq58_feedback_update ON public.%I',t);
   EXECUTE format('CREATE POLICY riwaq58_feedback_update ON public.%I FOR UPDATE TO authenticated USING (public.riwaq_feedback_access_v58(true)) WITH CHECK (public.riwaq_feedback_access_v58(true))',t);
   EXECUTE format('DROP TRIGGER IF EXISTS riwaq58_feedback_status_only ON public.%I',t);
   EXECUTE format('CREATE TRIGGER riwaq58_feedback_status_only BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.riwaq_feedback_status_only_v58()',t);
 END LOOP;
END;
$$;
DROP POLICY IF EXISTS riwaq58_feedback_attachment ON storage.objects;
CREATE POLICY riwaq58_feedback_attachment ON storage.objects FOR SELECT TO authenticated USING (
 bucket_id = 'riwaq-feedback-private' AND public.riwaq_feedback_access_v58(false)
 AND EXISTS (SELECT 1 FROM public.student_suggestions s WHERE s.screenshot_path = storage.objects.name)
);

-- v59


CREATE OR REPLACE FUNCTION public.riwaq_save_delegations_v59(
    p_user uuid, p_rules jsonb, p_title text DEFAULT NULL, p_previous_title text DEFAULT NULL
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    item record;
    current_title text;
    original public.riwaq_delegations;
    proposed public.riwaq_delegations;
    count_saved integer := 0;
BEGIN
    IF NOT public.riwaq_is_owner() THEN
        RAISE EXCEPTION 'إدارة الصلاحيات متاحة للمالك فقط.' USING ERRCODE = '42501';
    END IF;
    IF p_user IS NULL OR EXISTS (SELECT 1 FROM public.riwaq_site_owner WHERE user_id = p_user) THEN
        RAISE EXCEPTION 'اختر حسابًا غير حساب المالك.';
    END IF;
    IF p_rules IS NULL OR jsonb_typeof(p_rules) <> 'array' THEN
        RAISE EXCEPTION 'بيانات الصلاحيات غير صالحة.';
    END IF;
    IF jsonb_array_length(p_rules) NOT BETWEEN 1 AND 12 THEN
        RAISE EXCEPTION 'اختر قسمًا إداريًا واحدًا على الأقل.';
    END IF;
    IF EXISTS (
        SELECT 1 FROM jsonb_to_recordset(p_rules) AS r(rule jsonb)
        GROUP BY rule->>'permission' HAVING count(*) > 1
    ) THEN
        RAISE EXCEPTION 'أُدرج القسم الإداري نفسه أكثر من مرة.';
    END IF;

    -- Use the same lock order as the existing single-grant and demotion operations.
    LOCK TABLE public.riwaq_delegations IN SHARE ROW EXCLUSIVE MODE;
    SELECT job_title INTO current_title FROM public.profiles WHERE id = p_user FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'الحساب غير موجود.'; END IF;
    IF p_title IS NOT NULL AND current_title IS DISTINCT FROM p_previous_title THEN
        RAISE EXCEPTION 'تغيّرت تسمية المشرف. افتح النموذج مرة أخرى.' USING ERRCODE = '40001';
    END IF;

    FOR item IN SELECT * FROM jsonb_to_recordset(p_rules) AS r(id uuid, expected jsonb, rule jsonb) LOOP
        proposed := jsonb_populate_record(NULL::public.riwaq_delegations, item.rule);
        IF item.id IS NOT NULL THEN
            SELECT * INTO original FROM public.riwaq_delegations d WHERE d.id = item.id AND d.user_id = p_user;
            IF NOT FOUND OR (to_jsonb(original) - 'created_at') IS DISTINCT FROM (item.expected - 'created_at') THEN
                RAISE EXCEPTION 'تغيّرت الصلاحيات. حدّث الصفحة ثم أعد التعديل.' USING ERRCODE = '40001';
            END IF;
            IF proposed.permission IS DISTINCT FROM original.permission THEN
                RAISE EXCEPTION 'القسم الإداري لا يطابق الصلاحية الأصلية.';
            END IF;
        END IF;

        IF (item.id IS NULL OR
            ROW(proposed.university_id,proposed.department_id,proposed.stage_id,proposed.shift,proposed.group_code)
            IS DISTINCT FROM
            ROW(original.university_id,original.department_id,original.stage_id,original.shift,original.group_code)
        ) AND EXISTS (
            SELECT 1 FROM public.riwaq_delegations d
            WHERE d.user_id = p_user AND d.permission = proposed.permission
            AND d.id IS DISTINCT FROM item.id
            AND d.university_id IS NOT DISTINCT FROM proposed.university_id
            AND d.department_id IS NOT DISTINCT FROM proposed.department_id
            AND d.stage_id IS NOT DISTINCT FROM proposed.stage_id
            AND d.shift IS NOT DISTINCT FROM proposed.shift
            AND d.group_code IS NOT DISTINCT FROM proposed.group_code
        ) THEN
            RAISE EXCEPTION 'توجد صلاحية محفوظة لهذا القسم الإداري في هذا النطاق. افتح تعديل الصلاحيات الحالية.';
        END IF;

        PERFORM public.riwaq_save_delegation_v57(
            item.id, item.rule || jsonb_build_object('user_id',p_user), coalesce(p_title,current_title)
        );
        count_saved := count_saved + 1;
    END LOOP;
    RETURN count_saved;
END;
$$;
REVOKE ALL ON FUNCTION public.riwaq_save_delegations_v59(uuid,jsonb,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.riwaq_save_delegations_v59(uuid,jsonb,text,text) TO authenticated;



ALTER TABLE public.riwaq_notifications ADD COLUMN IF NOT EXISTS poll_question text;
ALTER TABLE public.riwaq_notifications ADD COLUMN IF NOT EXISTS poll_options text[];
ALTER TABLE public.riwaq_posts ADD COLUMN IF NOT EXISTS poll_question text;
ALTER TABLE public.riwaq_posts ADD COLUMN IF NOT EXISTS poll_options text[];

-- Individual ballots stay private. Only the RPCs below can read or write them.
CREATE TABLE IF NOT EXISTS public.riwaq_poll_votes (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    notification_id uuid REFERENCES public.riwaq_notifications(id) ON DELETE CASCADE,
    event_id uuid REFERENCES public.riwaq_posts(id) ON DELETE CASCADE,
    voter uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    choice smallint NOT NULL CHECK (choice BETWEEN 1 AND 6),
    CHECK (num_nonnulls(notification_id,event_id) = 1)
);
CREATE UNIQUE INDEX IF NOT EXISTS riwaq60_notice_vote
ON public.riwaq_poll_votes(notification_id,voter) WHERE notification_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS riwaq60_event_vote
ON public.riwaq_poll_votes(event_id,voter) WHERE event_id IS NOT NULL;
ALTER TABLE public.riwaq_poll_votes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.riwaq_poll_votes FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.riwaq_validate_poll_v60()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    IF NEW.poll_question IS NOT NULL OR NEW.poll_options IS NOT NULL THEN
        IF TG_TABLE_NAME = 'riwaq_posts' AND NEW.kind <> 'event' THEN
            RAISE EXCEPTION 'الاستفتاء متاح في الأحداث والإشعارات.';
        END IF;
        IF NEW.poll_question IS NULL OR char_length(btrim(NEW.poll_question)) NOT BETWEEN 3 AND 240
            OR NEW.poll_options IS NULL OR array_ndims(NEW.poll_options) IS DISTINCT FROM 1
            OR array_lower(NEW.poll_options,1) IS DISTINCT FROM 1
            OR cardinality(NEW.poll_options) NOT BETWEEN 2 AND 6
            OR EXISTS (SELECT 1 FROM unnest(NEW.poll_options) AS option
                WHERE option IS NULL OR char_length(btrim(option)) NOT BETWEEN 1 AND 80)
            OR (SELECT count(DISTINCT lower(btrim(option))) FROM unnest(NEW.poll_options) AS option)
                <> cardinality(NEW.poll_options)
        THEN RAISE EXCEPTION 'أدخل سؤالًا وخيارين إلى ستة خيارات مختلفة.' USING ERRCODE = '22023'; END IF;
        NEW.poll_question := btrim(NEW.poll_question);
        NEW.poll_options := ARRAY(SELECT btrim(option) FROM unnest(NEW.poll_options) AS option);
    END IF;

    IF TG_OP = 'UPDATE' AND (NEW.poll_question,NEW.poll_options) IS DISTINCT FROM (OLD.poll_question,OLD.poll_options)
        AND EXISTS (SELECT 1 FROM public.riwaq_poll_votes v
            WHERE (TG_TABLE_NAME = 'riwaq_posts' AND v.event_id = OLD.id)
               OR (TG_TABLE_NAME = 'riwaq_notifications' AND v.notification_id = OLD.id))
    THEN RAISE EXCEPTION 'بدأ التصويت. يمكن تعديل المنشور، ويجب إبقاء السؤال وخياراته كما هي.'; END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS riwaq60_poll_validation ON public.riwaq_posts;
CREATE TRIGGER riwaq60_poll_validation BEFORE INSERT OR UPDATE ON public.riwaq_posts
FOR EACH ROW EXECUTE FUNCTION public.riwaq_validate_poll_v60();
DROP TRIGGER IF EXISTS riwaq60_poll_validation ON public.riwaq_notifications;
CREATE TRIGGER riwaq60_poll_validation BEFORE INSERT OR UPDATE ON public.riwaq_notifications
FOR EACH ROW EXECUTE FUNCTION public.riwaq_validate_poll_v60();

-- Audience is always evaluated from the saved publication and the authenticated study profile.
CREATE OR REPLACE FUNCTION public.riwaq_poll_v60(p_source text, p_id uuid, p_choice integer DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    account uuid := auth.uid();
    item record;
    selected integer;
    totals jsonb;
    is_owner boolean;
    eligible boolean;
BEGIN
    IF account IS NULL THEN RAISE EXCEPTION 'سجّل الدخول للتصويت.' USING ERRCODE = '42501'; END IF;
    is_owner := public.riwaq_is_owner();
    IF p_source = 'notification' THEN
        SELECT * INTO item FROM public.riwaq_notifications WHERE id = p_id FOR UPDATE;
    ELSIF p_source = 'event' THEN
        SELECT * INTO item FROM public.riwaq_posts WHERE id = p_id AND kind = 'event' FOR UPDATE;
    ELSE RAISE EXCEPTION 'نوع الاستفتاء غير صالح.' USING ERRCODE = '22023'; END IF;
    IF NOT FOUND OR item.poll_question IS NULL THEN
        RAISE EXCEPTION 'الاستفتاء غير متاح.' USING ERRCODE = '42501';
    END IF;

    eligible := item.published AND (item.publish_at IS NULL OR item.publish_at <= now())
        AND (item.expires_at IS NULL OR item.expires_at > now())
        AND public.riwaq_v56_can_read_notice(item.university_id,item.department_id,item.stage_id,item.shift,item.group_code)
        AND public.riwaq_can_read_room_v57(item.room_id);
    IF NOT eligible AND (NOT is_owner OR p_choice IS NOT NULL) THEN
        RAISE EXCEPTION 'الاستفتاء مغلق أو خارج نطاق حسابك.' USING ERRCODE = '42501';
    END IF;

    IF p_choice IS NOT NULL THEN
        IF p_choice NOT BETWEEN 1 AND cardinality(item.poll_options) THEN
            RAISE EXCEPTION 'اختر إجابة من القائمة.' USING ERRCODE = '22023';
        END IF;
        IF p_source = 'notification' THEN
            INSERT INTO public.riwaq_poll_votes(notification_id,voter,choice) VALUES(p_id,account,p_choice)
            ON CONFLICT (notification_id,voter) WHERE notification_id IS NOT NULL DO UPDATE SET choice = excluded.choice;
        ELSE
            INSERT INTO public.riwaq_poll_votes(event_id,voter,choice) VALUES(p_id,account,p_choice)
            ON CONFLICT (event_id,voter) WHERE event_id IS NOT NULL DO UPDATE SET choice = excluded.choice;
        END IF;
    END IF;

    SELECT v.choice INTO selected FROM public.riwaq_poll_votes v WHERE v.voter = account
      AND ((p_source = 'notification' AND v.notification_id = p_id) OR (p_source = 'event' AND v.event_id = p_id));
    IF selected IS NOT NULL OR is_owner THEN
        SELECT jsonb_agg(coalesce(result.total,0) ORDER BY opts.choice)
          INTO totals
          FROM generate_subscripts(item.poll_options,1) AS opts(choice)
          LEFT JOIN (
              SELECT v.choice,count(*) AS total FROM public.riwaq_poll_votes v
              WHERE (p_source = 'notification' AND v.notification_id = p_id) OR (p_source = 'event' AND v.event_id = p_id)
              GROUP BY v.choice
          ) AS result USING (choice);
    END IF;
    RETURN jsonb_build_object('choice',selected,'totals',totals);
END;
$$;
REVOKE ALL ON FUNCTION public.riwaq_poll_v60(text,uuid,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.riwaq_poll_v60(text,uuid,integer) TO authenticated;

-- The Edge Function claims a publication once before dispatch to avoid duplicate sends.
CREATE TABLE IF NOT EXISTS public.riwaq_phone_dispatches (
    source text NOT NULL CHECK (source IN ('notification','event','overlay')),
    publication_id uuid NOT NULL,
    started_at timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz,
    sent integer NOT NULL DEFAULT 0 CHECK (sent >= 0),
    failed integer NOT NULL DEFAULT 0 CHECK (failed >= 0),
    PRIMARY KEY(source,publication_id)
);
ALTER TABLE public.riwaq_phone_dispatches ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.riwaq_phone_dispatches FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.riwaq_phone_dispatches TO service_role;

CREATE OR REPLACE FUNCTION public.riwaq_phone_publication_v60(p_source text, p_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    item jsonb;
    iraq_today date := (now() AT TIME ZONE 'Asia/Baghdad')::date;
BEGIN
    IF p_source = 'notification' THEN
        SELECT to_jsonb(n) INTO item FROM public.riwaq_notifications n WHERE n.id = p_id AND n.published
        AND (n.publish_at IS NULL OR n.publish_at <= now()) AND (n.expires_at IS NULL OR n.expires_at > now());
    ELSIF p_source = 'event' THEN
        SELECT to_jsonb(p) INTO item FROM public.riwaq_posts p WHERE p.id = p_id AND p.kind = 'event' AND p.published
        AND (p.publish_at IS NULL OR p.publish_at <= now()) AND (p.expires_at IS NULL OR p.expires_at > now());
    ELSIF p_source = 'overlay' THEN
        SELECT to_jsonb(o) || '{"kind":"announcement"}'::jsonb INTO item FROM public.riwaq_overlays o
        WHERE o.id = p_id AND o.active AND (o.starts_on IS NULL OR o.starts_on <= iraq_today)
        AND (o.ends_on IS NULL OR o.ends_on >= iraq_today);
    END IF;
    RETURN item;
END;
$$;
REVOKE ALL ON FUNCTION public.riwaq_phone_publication_v60(text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.riwaq_phone_publication_v60(text,uuid) TO service_role;



-- Keep the existing RPC signature so old clients cannot use it to change votes or read counts.
CREATE OR REPLACE FUNCTION public.riwaq_poll_v60(p_source text, p_id uuid, p_choice integer DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    account uuid := auth.uid();
    item record;
    selected integer;
    counts bigint[];
    vote_count bigint;
    percentages jsonb;
    result jsonb;
    is_owner boolean;
    eligible boolean;
BEGIN
    IF account IS NULL THEN RAISE EXCEPTION 'سجّل الدخول للتصويت.' USING ERRCODE = '42501'; END IF;
    is_owner := public.riwaq_is_owner();
    IF p_source = 'notification' THEN
        SELECT * INTO item FROM public.riwaq_notifications WHERE id = p_id FOR SHARE;
    ELSIF p_source = 'event' THEN
        SELECT * INTO item FROM public.riwaq_posts WHERE id = p_id AND kind = 'event' FOR SHARE;
    ELSE RAISE EXCEPTION 'نوع الاستفتاء غير صالح.' USING ERRCODE = '22023'; END IF;
    IF NOT FOUND OR item.poll_question IS NULL THEN
        RAISE EXCEPTION 'الاستفتاء غير متاح.' USING ERRCODE = '42501';
    END IF;

    eligible := item.published AND (item.publish_at IS NULL OR item.publish_at <= now())
        AND (item.expires_at IS NULL OR item.expires_at > now())
        AND public.riwaq_v56_can_read_notice(item.university_id,item.department_id,item.stage_id,item.shift,item.group_code)
        AND public.riwaq_can_read_room_v57(item.room_id);
    IF NOT eligible AND (NOT is_owner OR p_choice IS NOT NULL) THEN
        RAISE EXCEPTION 'الاستفتاء مغلق أو خارج نطاق حسابك.' USING ERRCODE = '42501';
    END IF;

    IF p_choice IS NOT NULL THEN
        IF p_choice NOT BETWEEN 1 AND cardinality(item.poll_options) THEN
            RAISE EXCEPTION 'اختر إجابة من القائمة.' USING ERRCODE = '22023';
        END IF;
        IF p_source = 'notification' THEN
            INSERT INTO public.riwaq_poll_votes(notification_id,voter,choice) VALUES(p_id,account,p_choice)
            ON CONFLICT (notification_id,voter) WHERE notification_id IS NOT NULL DO NOTHING;
        ELSE
            INSERT INTO public.riwaq_poll_votes(event_id,voter,choice) VALUES(p_id,account,p_choice)
            ON CONFLICT (event_id,voter) WHERE event_id IS NOT NULL DO NOTHING;
        END IF;
    END IF;

    SELECT v.choice INTO selected FROM public.riwaq_poll_votes v WHERE v.voter = account
      AND ((p_source = 'notification' AND v.notification_id = p_id) OR (p_source = 'event' AND v.event_id = p_id));
    IF selected IS NULL AND NOT is_owner THEN
        RETURN jsonb_build_object('voted',false,'percentages',NULL);
    END IF;

    SELECT array_agg(coalesce(tally.total,0) ORDER BY opts.choice),
           coalesce(sum(tally.total),0)
      INTO counts,vote_count
      FROM generate_subscripts(item.poll_options,1) AS opts(choice)
      LEFT JOIN (
          SELECT v.choice,count(*) AS total FROM public.riwaq_poll_votes v
          WHERE (p_source = 'notification' AND v.notification_id = p_id)
             OR (p_source = 'event' AND v.event_id = p_id)
          GROUP BY v.choice
      ) AS tally USING (choice);
    SELECT jsonb_agg(
        coalesce(round(100.0 * count / nullif(vote_count,0),1),0)
        ORDER BY position
    ) INTO percentages FROM unnest(counts) WITH ORDINALITY AS options(count,position);

    result := jsonb_build_object('voted',selected IS NOT NULL,'percentages',percentages);
    IF is_owner THEN
        result := result || jsonb_build_object('totals',counts,'vote_count',vote_count);
    END IF;
    RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.riwaq_poll_v60(text,uuid,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.riwaq_poll_v60(text,uuid,integer) TO authenticated;



CREATE OR REPLACE FUNCTION public.riwaq_poll_voters_v62(
    p_source text, p_id uuid, p_choice integer, p_after bigint DEFAULT 0
)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    options text[];
    page jsonb;
BEGIN
    IF auth.uid() IS NULL OR NOT public.riwaq_is_owner() THEN
        RAISE EXCEPTION 'عرض أسماء المصوّتين متاح لمالك رِواق فقط.' USING ERRCODE = '42501';
    END IF;

    IF p_source = 'notification' THEN
        SELECT n.poll_options INTO options FROM public.riwaq_notifications n WHERE n.id = p_id;
    ELSIF p_source = 'event' THEN
        SELECT p.poll_options INTO options FROM public.riwaq_posts p
        WHERE p.id = p_id AND p.kind = 'event';
    ELSE
        RAISE EXCEPTION 'نوع الاستفتاء غير صالح.' USING ERRCODE = '22023';
    END IF;

    IF options IS NULL OR p_choice IS NULL OR p_choice NOT BETWEEN 1 AND cardinality(options)
        OR p_after IS NULL OR p_after < 0 THEN
        RAISE EXCEPTION 'خيار الاستفتاء أو صفحة النتائج غير صالحة.' USING ERRCODE = '22023';
    END IF;

    WITH matches AS (
        SELECT v.id, v.voter
        FROM public.riwaq_poll_votes v
        WHERE v.id > p_after AND v.choice = p_choice
          AND ((p_source = 'notification' AND v.notification_id = p_id)
               OR (p_source = 'event' AND v.event_id = p_id))
        ORDER BY v.id
        LIMIT 51
    ), visible AS (
        SELECT m.id, coalesce(
            nullif(btrim(p.display_name), ''),
            nullif(btrim(u.raw_user_meta_data ->> 'display_name'), ''),
            'طالب بلا اسم'
        ) AS display_name
        FROM (SELECT * FROM matches ORDER BY id LIMIT 50) m
        LEFT JOIN public.profiles p ON p.id = m.voter
        LEFT JOIN auth.users u ON u.id = m.voter
    )
    SELECT jsonb_build_object(
        'names', coalesce(jsonb_agg(display_name ORDER BY id), '[]'::jsonb),
        'next_after', CASE WHEN (SELECT count(*) FROM matches) > 50 THEN max(id)::text END
    ) INTO page FROM visible;

    RETURN page;
END;
$$;

REVOKE ALL ON FUNCTION public.riwaq_poll_voters_v62(text,uuid,integer,bigint)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.riwaq_poll_voters_v62(text,uuid,integer,bigint)
TO authenticated;




-- Seed the new type once, preserving subsequent student opt-outs on a rerun.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'riwaq_notifications' AND column_name = 'kind_label'
    ) THEN
-- Preserve existing delivery choices; general notices inherit an existing announcement opt-in.
UPDATE public.riwaq_notification_preferences SET kinds = array_append(kinds, 'notice')
WHERE 'announcement' = ANY(kinds) AND NOT ('notice' = ANY(kinds));
UPDATE public.riwaq_push_subscriptions SET notify_kinds = array_append(notify_kinds, 'notice')
WHERE 'announcement' = ANY(notify_kinds) AND NOT ('notice' = ANY(notify_kinds));
    END IF;
END;
$$;

-- General notices and an optional public-facing label for custom notices.
ALTER TABLE public.riwaq_notifications
    ADD COLUMN IF NOT EXISTS kind_label text;
ALTER TABLE public.riwaq_notifications ALTER COLUMN kind SET DEFAULT 'notice';
ALTER TABLE public.riwaq_notifications DROP CONSTRAINT IF EXISTS riwaq63_notice_label;
ALTER TABLE public.riwaq_notifications ADD CONSTRAINT riwaq63_notice_label
    CHECK (kind_label IS NULL OR char_length(btrim(kind_label)) BETWEEN 2 AND 40);

ALTER TABLE public.riwaq_notification_preferences ALTER COLUMN kinds
    SET DEFAULT ARRAY['notice','announcement','exam_alert','assignment','event','old_exam','resource'];
ALTER TABLE public.riwaq_push_subscriptions ALTER COLUMN notify_kinds
    SET DEFAULT ARRAY['notice','announcement','exam_alert','assignment','event','old_exam','resource'];

CREATE OR REPLACE FUNCTION public.riwaq_save_notification_preferences_v56(p_kinds text[])
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    account uuid := (SELECT auth.uid());
    choices text[] := ARRAY['notice','announcement','exam_alert','assignment','event','old_exam','resource'];
BEGIN
    IF account IS NULL THEN RAISE EXCEPTION 'يلزم تسجيل الدخول.' USING ERRCODE = '42501'; END IF;
    IF p_kinds IS NULL OR cardinality(p_kinds) > 7 OR NOT (p_kinds <@ choices) THEN
        RAISE EXCEPTION 'خيارات الإشعارات غير صالحة.' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.riwaq_notification_preferences (user_id, kinds, updated_at)
    VALUES (account, p_kinds, now())
    ON CONFLICT (user_id) DO UPDATE SET kinds = EXCLUDED.kinds, updated_at = EXCLUDED.updated_at;

    UPDATE public.riwaq_push_subscriptions SET notify_kinds = p_kinds WHERE user_id = account;
END;
$$;
REVOKE ALL ON FUNCTION public.riwaq_save_notification_preferences_v56(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.riwaq_save_notification_preferences_v56(text[]) TO authenticated;

COMMIT;
