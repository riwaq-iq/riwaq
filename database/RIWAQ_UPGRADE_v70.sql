-- Riwaq v70. Apply after RIWAQ_UPGRADE_v69.sql.
begin;

alter table public.riwaq_delegations add column if not exists can_publish boolean not null default false;
do $$
begin
  if not exists (select 1 from public.riwaq_schema_migrations where migration_key='v70_campus_publish') then
    update public.riwaq_delegations set can_publish = true
    where left(permission,7)='campus_' and can_hide;
    insert into public.riwaq_schema_migrations(migration_key) values ('v70_campus_publish');
  end if;
end;
$$;

create or replace function public.riwaq_can_action(
  p_permission text, p_action text, p_university uuid default null,
  p_department uuid default null, p_stage uuid default null,
  p_shift text default null, p_group text default null
) returns boolean language sql stable security definer set search_path = '' as $$
  select public.riwaq_is_owner() or exists (
    select 1 from public.riwaq_delegations d
    where d.user_id = auth.uid() and d.enabled and d.permission = p_permission
      and (d.expires_at is null or d.expires_at > now())
      and case p_action when 'view' then d.can_view when 'create' then d.can_create
        when 'update' then d.can_update when 'hide' then d.can_hide
        when 'publish' then d.can_publish when 'delete' then d.can_delete else false end
      and (d.university_id is null or d.university_id = p_university)
      and (d.department_id is null or d.department_id = p_department)
      and (d.stage_id is null or d.stage_id = p_stage)
      and (d.shift is null or d.shift = p_shift)
      and (d.group_code is null or d.group_code = p_group)
  );
$$;

create or replace function public.riwaq_can(
  p_permission text, p_university uuid default null, p_department uuid default null,
  p_stage uuid default null, p_shift text default null, p_group text default null
) returns boolean language sql stable security definer set search_path = '' as $$
  select public.riwaq_is_owner() or exists (
    select 1 from public.riwaq_delegations d
    where d.user_id = auth.uid() and d.enabled and d.permission = p_permission
      and (d.expires_at is null or d.expires_at > now())
      and (d.can_view or d.can_create or d.can_update or d.can_hide or d.can_delete or d.can_publish)
      and (d.university_id is null or d.university_id = p_university)
      and (d.department_id is null or d.department_id = p_department)
      and (d.stage_id is null or d.stage_id = p_stage)
      and (d.shift is null or d.shift = p_shift)
      and (d.group_code is null or d.group_code = p_group)
  );
$$;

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
 r.can_publish := coalesce(r.can_publish, false);
 IF r.can_publish AND left(r.permission,7) <> 'campus_' THEN
   RAISE EXCEPTION 'اختر أداة من مركز الدراسة لصلاحية النشر المستقلة.';
 END IF;
 r.can_delete := coalesce(r.can_delete, false);
 IF r.user_id IS NULL OR r.user_id = auth.uid() THEN RAISE EXCEPTION 'Choose a different account.'; END IF;
 IF NOT (coalesce(r.can_view,false) OR coalesce(r.can_create,false) OR coalesce(r.can_update,false)
     OR coalesce(r.can_hide,false) OR coalesce(r.can_delete,false) OR r.can_publish) THEN RAISE EXCEPTION 'Choose at least one permission.'; END IF;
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
     enabled,can_view,can_create,can_update,can_hide,can_delete,can_publish)
   VALUES(r.user_id,r.permission,r.university_id,r.department_id,r.stage_id,r.shift,r.group_code,
     r.enabled,r.can_view,r.can_create,r.can_update,r.can_hide,r.can_delete,r.can_publish) RETURNING id INTO saved;
 ELSE
   UPDATE public.riwaq_delegations SET permission=r.permission, university_id=r.university_id,
     department_id=r.department_id, stage_id=r.stage_id, shift=r.shift, group_code=r.group_code,
     enabled=r.enabled, can_view=r.can_view, can_create=r.can_create, can_update=r.can_update,
     can_hide=r.can_hide, can_delete=r.can_delete, can_publish=r.can_publish WHERE id=p_id AND user_id=r.user_id RETURNING id INTO saved;
 END IF;
 IF saved IS NULL THEN RAISE EXCEPTION 'This delegation no longer belongs to the selected account.'; END IF;
 UPDATE public.profiles SET job_title = btrim(coalesce(p_title,'')) WHERE id = r.user_id;
 RETURN saved;
END;
$$;

create or replace function public.riwaq_study_content_guard_v68()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  permitted text := public.riwaq_feature_module_v68(new.kind);
  expected_scope record;
begin
  if tg_op = 'UPDATE' then
    if row(old.id,old.kind,old.university_id,old.department_id,old.stage_id,old.shift,old.group_code)
       is distinct from row(new.id,new.kind,new.university_id,new.department_id,new.stage_id,new.shift,new.group_code) then
      raise exception 'افتح عنصرًا جديدًا لتغيير نوع المحتوى أو نطاقه.' using errcode='42501';
    end if;
    if (to_jsonb(old) - array['status','updated_at']) is distinct from (to_jsonb(new) - array['status','updated_at'])
       and not public.riwaq_can_action(permitted,'update',new.university_id,new.department_id,new.stage_id,new.shift,new.group_code) then
      raise exception 'لا تملك صلاحية تعديل هذا المحتوى.' using errcode='42501';
    end if;
    if new.status = 'published' and
       not public.riwaq_can_action(permitted,'publish',new.university_id,new.department_id,new.stage_id,new.shift,new.group_code) then
      raise exception 'لا تملك صلاحية نشر هذا المحتوى.' using errcode='42501';
    end if;
    if old.status = 'published' and new.status <> 'published' and
       not public.riwaq_can_action(permitted,'hide',new.university_id,new.department_id,new.stage_id,new.shift,new.group_code) then
      raise exception 'لا تملك صلاحية إخفاء هذا المحتوى.' using errcode='42501';
    end if;
    if old.status is distinct from new.status and new.status = 'review' and
       not public.riwaq_can_action(permitted,'update',new.university_id,new.department_id,new.stage_id,new.shift,new.group_code)
       and not public.riwaq_can_action(permitted,'create',new.university_id,new.department_id,new.stage_id,new.shift,new.group_code) then
      raise exception 'لا تملك صلاحية إرسال هذا المحتوى للمراجعة.' using errcode='42501';
    end if;
    if old.status is distinct from new.status and new.status = 'draft' and
       not public.riwaq_can_action(permitted,'update',new.university_id,new.department_id,new.stage_id,new.shift,new.group_code)
       and not public.riwaq_can_action(permitted,'hide',new.university_id,new.department_id,new.stage_id,new.shift,new.group_code) then
      raise exception 'لا تملك صلاحية إعادة هذا المحتوى إلى المسودة.' using errcode='42501';
    end if;
  end if;
  if new.kind = 'footer' and not public.riwaq_is_owner() then
    raise exception 'إدارة التذييل للمالك.' using errcode='42501';
  end if;
  if new.department_id is not null and not exists (
    select 1 from public.academic_departments d where d.id=new.department_id
      and d.university_id is not distinct from new.university_id
  ) then raise exception 'القسم لا يطابق الجامعة.'; end if;
  if new.stage_id is not null and not exists (
    select 1 from public.academic_stages s where s.id=new.stage_id and s.department_id=new.department_id
  ) then raise exception 'المرحلة لا تتبع القسم.'; end if;
  if new.group_code is not null and not exists (
    select 1 from public.academic_groups g where g.stage_id=new.stage_id and g.shift=new.shift and g.code=new.group_code
  ) then raise exception 'المجموعة لا تتبع المرحلة والدوام.'; end if;

  if new.note_id is not null then
    select n.subject_id into expected_scope from public.notes n where n.id=new.note_id;
    if new.subject_id is distinct from expected_scope.subject_id then raise exception 'الملزمة لا تتبع المادة.'; end if;
  end if;
  if new.subject_id is not null and not exists (
    select 1 from public.subjects s where s.id=new.subject_id
      and s.academic_department_id=new.department_id and s.academic_stage_id=new.stage_id
      and s.study_shift=new.shift and (s.group_code is null or s.group_code=new.group_code)
  ) then raise exception 'المادة لا تتبع هذا المسار.'; end if;
  if new.event_id is not null and not exists (
    select 1 from public.schedule_events e where e.id=new.event_id
      and e.academic_department_id=new.department_id and e.academic_stage_id=new.stage_id
      and e.study_shift=new.shift and (e.group_code is null or e.group_code=new.group_code)
      and (new.kind not in ('exam','assignment') or e.event_type=new.kind)
  ) then raise exception 'الموعد لا يتبع هذا المسار.'; end if;
  if new.slot_id is not null and not exists (
    select 1 from public.weekly_schedule_slots w where w.id=new.slot_id and w.slot_type='lecture'
      and w.academic_department_id=new.department_id and w.academic_stage_id=new.stage_id
      and w.study_shift=new.shift and w.group_code=new.group_code
      and (new.subject_id is null or w.subject_id=new.subject_id)
  ) then raise exception 'المحاضرة لا تتبع هذه المجموعة والمادة.'; end if;
  if new.room_id is not null and not exists (
    select 1 from public.riwaq_rooms r where r.id=new.room_id
      and (r.university_id is null or r.university_id=new.university_id)
      and (r.department_id is null or r.department_id=new.department_id)
  ) then raise exception 'القاعة لا تتبع هذا النطاق.'; end if;
  if new.kind='hours' and (
    coalesce(new.data->>'day','') !~ '^[0-6]$' or
    jsonb_typeof(new.data->'active') is distinct from 'boolean' or
    coalesce(new.data->>'start','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or
    coalesce(new.data->>'end','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or
    new.data->>'start' >= new.data->>'end'
  ) then raise exception 'حدد يومًا ووقت بداية ونهاية صحيحين.'; end if;
  if (new.kind='file' and new.note_id is null) or (new.kind='room' and new.room_id is null)
     or (new.kind in ('lecture','lab') and new.slot_id is null)
     or (new.kind in ('exam','assignment') and new.event_id is null)
     or (new.kind in ('chapter','paper','quiz','term','archive','resource') and new.subject_id is null) then
    raise exception 'اختر المرجع الدراسي المطلوب.';
  end if;
  if new.kind='quiz' and (
    jsonb_typeof(new.data->'choices') is distinct from 'array'
    or jsonb_array_length(new.data->'choices') not between 2 and 5
    or coalesce(new.data->>'answer','') !~ '^[0-4]$'
    or (new.data->>'answer')::integer >= jsonb_array_length(new.data->'choices')
  ) then raise exception 'اكتب خيارات السؤال واختر الإجابة الصحيحة.'; end if;
  new.updated_at := clock_timestamp();
  return new;
end;
$$;

create or replace function public.riwaq_review_request_v68(p_id uuid,p_status text,p_reply text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  item public.riwaq_study_requests;
  v_author text;
begin
  select * into strict item from public.riwaq_study_requests where id=p_id for update;
  if not public.riwaq_can_action(public.riwaq_request_permission_v69(item.kind),'update',item.university_id,item.department_id,item.stage_id,item.shift,item.group_code) then
    raise exception 'لا تملك صلاحية مراجعة هذا الطلب.' using errcode='42501';
  end if;
  if item.status='approved' then raise exception 'هذا الطلب اعتُمد سابقًا.'; end if;
  if p_status='approved' then
    if item.kind not in ('qa','summary','session','term') then raise exception 'هذا البلاغ خاص. أرسل الرد إلى الطالب.'; end if;
    if not public.riwaq_can_action(public.riwaq_request_permission_v69(item.kind),'publish',item.university_id,item.department_id,item.stage_id,item.shift,item.group_code) then
      raise exception 'لا تملك صلاحية النشر.' using errcode='42501';
    end if;
    if item.kind='qa' and char_length(btrim(coalesce(p_reply,'')))<2 then raise exception 'اكتب جواب الصفحة قبل النشر.'; end if;
    if item.kind='session' and item.starts_at<=now() then raise exception 'وقت الجلسة انتهى.'; end if;
    if item.show_name then
      select coalesce(nullif(p.display_name,''),'طالب رواق') into v_author from public.profiles p where p.id=item.author_id;
    end if;
    insert into public.riwaq_study_content(kind,university_id,department_id,stage_id,shift,group_code,
      subject_id,note_id,title,body,url,data,status,starts_at)
    values(item.kind,item.university_id,item.department_id,item.stage_id,item.shift,item.group_code,
      item.subject_id,item.note_id,item.title,item.body,item.url,
      jsonb_strip_nulls(jsonb_build_object('page',item.page_number,'answer',nullif(btrim(p_reply),''),
        'author',v_author)),'published',item.starts_at);
  end if;
  update public.riwaq_study_requests set status=p_status,reply=coalesce(btrim(p_reply),''),updated_at=now()
    where id=item.id;
end;
$$;

create or replace function public.riwaq_batch_notes_v68(p_subject uuid,p_items jsonb,p_root text,p_publish boolean,p_offline boolean)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  s public.subjects;
  item record;
  new_id uuid;
  counter integer := 0;
begin
  select * into strict s from public.subjects where id=p_subject;
  if not public.riwaq_can_action('notes','create',s.university_id,s.academic_department_id,s.academic_stage_id,s.study_shift,s.group_code)
     or (p_publish and not public.riwaq_can_action('notes','hide',s.university_id,s.academic_department_id,s.academic_stage_id,s.study_shift,s.group_code)) then
    raise exception 'لا تملك صلاحية إضافة الملازم أو نشرها لهذا النطاق.' using errcode='42501';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 12
    or p_root !~ '^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?$'
    or p_publish is null or p_offline is null then
    raise exception 'اختر من ملزمة واحدة إلى ١٢ ملزمة.';
  end if;
  if p_offline and (
    not public.riwaq_can_action('campus_file','create',s.university_id,s.academic_department_id,s.academic_stage_id,s.study_shift,s.group_code)
    or (p_publish and not public.riwaq_can_action('campus_file','publish',s.university_id,s.academic_department_id,s.academic_stage_id,s.study_shift,s.group_code))
  ) then raise exception 'تحتاج صلاحية إعداد حفظ الملفات دون إنترنت لهذا النطاق.' using errcode='42501';
  end if;
  for item in select * from jsonb_to_recordset(p_items) as x(path text,title text,size_mb numeric) loop
    if item.title is null or char_length(btrim(item.title)) not between 1 and 160
      or item.path !~ ('^' || auth.uid()::text || '/[0-9a-f-]{36}\.pdf$')
      or not exists(select 1 from storage.objects o where o.bucket_id='riwaq-study-pdf' and o.name=item.path) then
      raise exception 'تأكد من رفع ملفات PDF وعناوينها.';
    end if;
    insert into public.notes(subject_id,title,drive_url,description,file_type,is_visible,
      university_id,academic_department_id,academic_stage_id,study_shift,group_code,riwaq_upload_path)
    values(s.id,btrim(item.title),p_root||'/storage/v1/object/authenticated/riwaq-study-pdf/'||item.path,
      '','PDF',p_publish,s.university_id,s.academic_department_id,s.academic_stage_id,s.study_shift,s.group_code,item.path)
    returning id into new_id;
    if p_offline then
      insert into public.riwaq_study_content(kind,university_id,department_id,stage_id,shift,group_code,
        subject_id,note_id,title,data,status)
      values('file',s.university_id,s.academic_department_id,s.academic_stage_id,s.study_shift,s.group_code,
        s.id,new_id,btrim(item.title),jsonb_build_object('allow_save',true,'size_mb',item.size_mb),
        case when p_publish then 'published' else 'draft' end);
    end if;
    counter := counter+1;
  end loop;
  return counter;
end;
$$;

commit;
