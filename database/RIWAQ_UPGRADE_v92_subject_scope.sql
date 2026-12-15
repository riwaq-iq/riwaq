-- RIWAQ v92 — ربط صلاحية «الملازم» بمادة محددة
-- الهدف: أستاذ الرياضيات يضيف ويعدّل ويحذف ملازم الرياضيات فقط. وأستاذ الرياضيات والكهرباء يرى المادتين.
-- الأمان: التقييد في قاعدة البيانات (سياسات RLS مقيِّدة RESTRICTIVE)، فلا يمكن تجاوزه من المتصفح.
-- السلوك الحالي لا يتغير حتى تقيّد صلاحية معينة: الصلاحيات الموجودة (بلا مادة) تبقى على كل مواد نطاقها.
-- يتطلب PostgreSQL 15+ (كما في riwaq51_delegation_unique_scope).
-- لم يُجرَّب هذا الملف على قاعدة حقيقية: شغّله أولاً على نسخة تجريبية من مشروعك.

begin;

alter table public.riwaq_delegations
  add column if not exists subject_id uuid references public.subjects(id) on delete cascade;

create index if not exists riwaq92_delegations_subject_idx
  on public.riwaq_delegations(subject_id) where subject_id is not null;

-- القيد الفريد القديم (لا يشمل المادة) كان سيمنع صلاحيتين متطابقتين لمادتين مختلفتين.
do $$
declare c record;
begin
  for c in select conname from pg_constraint
           where conrelid = 'public.riwaq_delegations'::regclass and contype = 'u'
  loop
    execute format('alter table public.riwaq_delegations drop constraint %I', c.conname);
  end loop;
end $$;

drop index if exists public.riwaq51_delegation_unique_scope;
create unique index if not exists riwaq92_delegation_unique_scope
  on public.riwaq_delegations
  (user_id, permission, university_id, department_id, stage_id, shift, group_code, subject_id)
  nulls not distinct;

-- هل يحق للمستخدم تنفيذ هذا الإجراء على ملزمة تتبع هذه المادة وهذا النطاق؟
create or replace function public.rq92_can_notes(
  p_action text, p_subject uuid, p_university uuid, p_department uuid,
  p_stage uuid, p_shift text, p_group text
) returns boolean language sql stable security definer set search_path = '' as $$
  select public.riwaq_is_owner() or public.is_admin() or exists (
    select 1 from public.riwaq_delegations d
    where d.user_id = (select auth.uid()) and d.enabled and d.permission = 'notes'
      and (d.expires_at is null or d.expires_at > now())
      and case p_action
            when 'view' then d.can_view when 'create' then d.can_create
            when 'update' then d.can_update when 'hide' then d.can_hide
            when 'publish' then d.can_publish when 'delete' then d.can_delete else false end
      and (d.university_id is null or d.university_id = p_university)
      and (d.department_id is null or d.department_id = p_department)
      and (d.stage_id is null or d.stage_id = p_stage)
      and (d.shift is null or d.shift = p_shift)
      and (d.group_code is null or d.group_code = p_group)
      and (d.subject_id is null or d.subject_id = p_subject)
  );
$$;
revoke all on function public.rq92_can_notes(text, uuid, uuid, uuid, uuid, text, text) from public;
grant execute on function public.rq92_can_notes(text, uuid, uuid, uuid, uuid, text, text) to authenticated;

-- سياسات مقيِّدة: تُضاف فوق السياسات الحالية ولا تلغيها (النتيجة = السياسة الحالية AND هذه).
drop policy if exists rq92_notes_subject_insert on public.notes;
create policy rq92_notes_subject_insert on public.notes as restrictive for insert to authenticated
  with check (public.rq92_can_notes('create', subject_id, university_id, academic_department_id, academic_stage_id, study_shift, group_code));

drop policy if exists rq92_notes_subject_update on public.notes;
create policy rq92_notes_subject_update on public.notes as restrictive for update to authenticated
  using (public.rq92_can_notes('update', subject_id, university_id, academic_department_id, academic_stage_id, study_shift, group_code)
      or public.rq92_can_notes('hide', subject_id, university_id, academic_department_id, academic_stage_id, study_shift, group_code)
      or public.rq92_can_notes('publish', subject_id, university_id, academic_department_id, academic_stage_id, study_shift, group_code))
  with check (public.rq92_can_notes('update', subject_id, university_id, academic_department_id, academic_stage_id, study_shift, group_code)
      or public.rq92_can_notes('hide', subject_id, university_id, academic_department_id, academic_stage_id, study_shift, group_code)
      or public.rq92_can_notes('publish', subject_id, university_id, academic_department_id, academic_stage_id, study_shift, group_code));

drop policy if exists rq92_notes_subject_delete on public.notes;
create policy rq92_notes_subject_delete on public.notes as restrictive for delete to authenticated
  using (public.rq92_can_notes('delete', subject_id, university_id, academic_department_id, academic_stage_id, study_shift, group_code));

-- أداة للمالك: تقييد صلاحية ملازم موجودة بمادة، أو إضافة مادة ثانية لنفس الأستاذ.
-- مثال: select public.rq92_grant_notes_subject('<معرّف حساب الأستاذ>', '<معرّف مادة الرياضيات>');
-- ثم لمادة ثانية: select public.rq92_grant_notes_subject('<معرّف الأستاذ>', '<معرّف مادة الكهرباء>');
create or replace function public.rq92_grant_notes_subject(p_user uuid, p_subject uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare base public.riwaq_delegations; result uuid;
begin
  if not public.riwaq_is_owner() then raise exception 'Owner access required.' using errcode = '42501'; end if;
  if not exists (select 1 from public.subjects where id = p_subject) then raise exception 'المادة غير موجودة.'; end if;
  select * into base from public.riwaq_delegations
   where user_id = p_user and permission = 'notes'
   order by (subject_id is null) desc, id limit 1;
  if not found then raise exception 'لا توجد صلاحية ملازم لهذا الحساب. أنشئها أولاً من لوحة الإدارة.'; end if;
  if base.subject_id is null then
    update public.riwaq_delegations set subject_id = p_subject where id = base.id returning id into result;
  else
    insert into public.riwaq_delegations
      (user_id, permission, enabled, expires_at, can_view, can_create, can_update, can_hide, can_delete, can_publish,
       university_id, department_id, stage_id, shift, group_code, subject_id)
    values
      (base.user_id, base.permission, base.enabled, base.expires_at, base.can_view, base.can_create, base.can_update,
       base.can_hide, base.can_delete, base.can_publish, base.university_id, base.department_id, base.stage_id,
       base.shift, base.group_code, p_subject)
    on conflict do nothing returning id into result;
  end if;
  return result;
end $$;
revoke all on function public.rq92_grant_notes_subject(uuid, uuid) from public;
grant execute on function public.rq92_grant_notes_subject(uuid, uuid) to authenticated;

commit;
