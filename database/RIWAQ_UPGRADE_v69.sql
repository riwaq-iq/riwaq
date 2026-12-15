-- Riwaq v69. Apply after RIWAQ_UPGRADE_v68.sql.
begin;

alter table public.riwaq_delegations drop constraint if exists riwaq_delegations_permission_check;
alter table public.riwaq_delegations add constraint riwaq_delegations_permission_check check (
  permission in ('timetable', 'rooms', 'exams', 'assignments', 'materials', 'notes', 'resources', 'study_moderation', 'services', 'events', 'announcements', 'review', 'reports', 'campus_hours', 'campus_lecture', 'campus_makeup', 'campus_lab', 'campus_room', 'campus_exam', 'campus_assignment', 'campus_chapter', 'campus_file', 'campus_paper', 'campus_quiz', 'campus_term', 'campus_resource', 'campus_archive', 'campus_qa', 'campus_summary', 'campus_session', 'campus_service', 'campus_deadline', 'campus_quality', 'campus_missing', 'campus_term_request')
);

-- Preserve the effective rights held before this migration. Revoked entries
-- are never recreated when the upgrade is run again.
do $$
begin
  if exists (select 1 from public.riwaq_schema_migrations where migration_key='v69_campus_grants') then
    return;
  end if;

  insert into public.riwaq_delegations (
    user_id,permission,university_id,department_id,stage_id,shift,group_code,
    enabled,can_view,can_create,can_update,can_hide,can_delete,expires_at
  )
  select d.user_id,'campus_' || m.kind,d.university_id,d.department_id,d.stage_id,d.shift,d.group_code,
    d.enabled,d.can_view,d.can_create,d.can_update,d.can_hide,d.can_delete,d.expires_at
  from public.riwaq_delegations d
  join (values
        ('hours','timetable'),
        ('lecture','timetable'),
        ('makeup','timetable'),
        ('lab','timetable'),
        ('room','rooms'),
        ('exam','exams'),
        ('assignment','assignments'),
        ('chapter','materials'),
        ('file','notes'),
        ('paper','resources'),
        ('quiz','resources'),
        ('term','resources'),
        ('resource','resources'),
        ('archive','resources'),
        ('qa','study_moderation'),
        ('summary','study_moderation'),
        ('session','study_moderation'),
        ('service','services'),
        ('deadline','services'),
        ('quality','study_moderation'),
        ('missing','study_moderation'),
        ('term','study_moderation')
  ) as m(kind,old_permission) on d.permission=m.old_permission
  where not (m.kind='term' and m.old_permission='study_moderation')
  on conflict do nothing;

  -- In v68 dictionary proposals were moderated separately from dictionary content.
  insert into public.riwaq_delegations (
    user_id,permission,university_id,department_id,stage_id,shift,group_code,
    enabled,can_view,can_create,can_update,can_hide,can_delete,expires_at
  )
  select user_id,'campus_term_request',university_id,department_id,stage_id,shift,group_code,
    enabled,can_view,can_create,can_update,can_hide,can_delete,expires_at
  from public.riwaq_delegations where permission='study_moderation'
  on conflict do nothing;

  delete from public.riwaq_delegations where permission in ('services','study_moderation');
  insert into public.riwaq_schema_migrations(migration_key) values ('v69_campus_grants');
end;
$$;

create or replace function public.riwaq_feature_module_v68(p_kind text)
returns text language sql immutable set search_path = '' as $$
  select case when p_kind in ('hours', 'lecture', 'makeup', 'lab', 'room', 'exam', 'assignment', 'chapter', 'file', 'paper', 'quiz', 'term', 'resource', 'archive', 'qa', 'summary', 'session', 'service', 'deadline', 'footer') then 'campus_' || p_kind end;
$$;

create or replace function public.riwaq_request_permission_v69(p_kind text)
returns text language sql immutable set search_path = '' as $$
  select case when p_kind='term' then 'campus_term_request'
    when p_kind in ('qa', 'summary', 'session', 'term', 'quality', 'missing') then 'campus_' || p_kind end;
$$;
revoke all on function public.riwaq_request_permission_v69(text) from public;
grant execute on function public.riwaq_request_permission_v69(text) to authenticated;

drop policy if exists riwaq68_requests_read on public.riwaq_study_requests;
create policy riwaq68_requests_read on public.riwaq_study_requests for select to authenticated using (
  author_id=auth.uid() or public.riwaq_can(public.riwaq_request_permission_v69(kind),
    university_id,department_id,stage_id,shift,group_code)
);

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
    if not public.riwaq_can_action(public.riwaq_request_permission_v69(item.kind),'hide',item.university_id,item.department_id,item.stage_id,item.shift,item.group_code) then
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
    or (p_publish and not public.riwaq_can_action('campus_file','hide',s.university_id,s.academic_department_id,s.academic_stage_id,s.study_shift,s.group_code))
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
    IF jsonb_array_length(p_rules) NOT BETWEEN 1 AND 40 THEN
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

commit;
