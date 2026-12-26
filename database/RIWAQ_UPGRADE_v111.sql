-- Riwaq v111
-- Bulk-import PDF links into the existing notes catalog.
-- Uploaded files continue to use riwaq_batch_notes_v68.

create or replace function public.riwaq_batch_note_links_v111(
  p_subject uuid,
  p_items jsonb,
  p_publish boolean default false
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.subjects;
  item record;
  counter integer := 0;
  parsed_host text;
begin
  select * into strict s from public.subjects where id = p_subject;

  if not public.riwaq_can_action(
      'notes','create',s.university_id,s.academic_department_id,
      s.academic_stage_id,s.study_shift,s.group_code
    )
    or (p_publish and not public.riwaq_can_action(
      'notes','hide',s.university_id,s.academic_department_id,
      s.academic_stage_id,s.study_shift,s.group_code
    )) then
    raise exception 'لا تملك صلاحية إضافة الملازم أو نشرها لهذا النطاق.' using errcode='42501';
  end if;

  if p_items is null or jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'قائمة الروابط غير صحيحة.';
  end if;
  if jsonb_array_length(p_items) not between 1 and 30 or p_publish is null then
    raise exception 'أدخل من رابط واحد إلى ٣٠ رابطاً.';
  end if;

  for item in
    select * from jsonb_to_recordset(p_items) as x(title text, url text)
  loop
    if item.title is null or char_length(btrim(item.title)) not between 1 and 160
       or item.url is null or char_length(item.url) > 2048
       or item.url !~ '^https://[^[:space:]]+$' then
      raise exception 'تحقق من عنوان الملزمة ورابط HTTPS.';
    end if;

    insert into public.notes(
      subject_id,title,drive_url,description,file_type,is_visible,
      university_id,academic_department_id,academic_stage_id,study_shift,group_code
    ) values (
      s.id,btrim(item.title),btrim(item.url),'','PDF',p_publish,
      s.university_id,s.academic_department_id,s.academic_stage_id,s.study_shift,s.group_code
    );
    counter := counter + 1;
  end loop;

  return counter;
end;
$$;

revoke all on function public.riwaq_batch_note_links_v111(uuid,jsonb,boolean) from public, anon;
grant execute on function public.riwaq_batch_note_links_v111(uuid,jsonb,boolean) to authenticated;
