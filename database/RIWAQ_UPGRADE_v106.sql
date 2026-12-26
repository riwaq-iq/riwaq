-- رِواق v106: التحكم بإشعارات نشر الجدول + توسيع سجل التغييرات
-- نفّذ بعد v105 وبعد أخذ نسخة احتياطية. لا تعِد تشغيل ملفات SQL الأقدم.

create or replace function public.riwaq_publish_weekly_v106(
  p_group uuid, p_rows jsonb, p_expected jsonb, p_draft_revision uuid default null, p_notify boolean default true
) returns integer language plpgsql security definer set search_path = '' as $$
declare
  prior jsonb;
  changed integer;
  first_slot uuid;
  changes text;
  v_group record;
  actor uuid := auth.uid();
begin
  if not public.riwaq_group_access_v68(p_group,'publish') then
    raise exception 'تحتاج إذن نشر جدول هذه المجموعة.' using errcode = '42501';
  end if;
  lock table public.weekly_schedule_slots in share row exclusive mode;
  if p_draft_revision is not null then
    select author_id into actor from public.riwaq_weekly_drafts where group_id = p_group
      and revision = p_draft_revision and slots = p_rows and expected = p_expected for update;
    if not found then raise exception 'تغيّرت المسودة. افتحها من جديد.' using errcode = '40001'; end if;
    if actor is null then select user_id into actor from public.riwaq_site_owner limit 1; end if;
  end if;
  select g.code,g.shift,s.id stage_id,d.id department_id,d.university_id into strict v_group
    from public.academic_groups g join public.academic_stages s on s.id=g.stage_id
    join public.academic_departments d on d.id=s.department_id where g.id=p_group;
  select coalesce(jsonb_agg(to_jsonb(w) order by w.day_of_week,w.slot_order),'[]'::jsonb)
    into prior from public.weekly_schedule_slots w where w.academic_group_id = p_group;
  changed := public.riwaq_apply_weekly_v68(p_group,p_rows,p_expected,actor);
  if changed > 0 then
    insert into public.riwaq_weekly_versions(group_id,slots) values(p_group,prior);
    with old_slots as (
      select w.* from jsonb_populate_recordset(null::public.weekly_schedule_slots,prior) w
      where w.is_visible and w.slot_type='lecture'
    ), new_slots as (
      select w.* from public.weekly_schedule_slots w
      where w.academic_group_id=p_group and w.is_visible and w.slot_type='lecture'
    ), diff as (
      select n.id, coalesce(n.day_of_week,o.day_of_week) day_index, coalesce(n.slot_order,o.slot_order) slot_index,
        (case when n.id is null then 'أُلغيت ' when o.id is null then 'أُضيفت ' else '' end) ||
        coalesce(nullif(n.title,''),sn.name,nullif(o.title,''),so.name,'محاضرة') || ' · ' ||
        (array['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'])[
          coalesce(n.day_of_week,o.day_of_week)+1] ||
        case when o.id is null or n.id is null then ' · ' || left(coalesce(n.start_time,o.start_time)::text,5)
        else concat(
          case when n.day_of_week is distinct from o.day_of_week then
            ' · من يوم ' || (array['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'])[o.day_of_week+1] end,
          case when n.start_time is distinct from o.start_time then
            ' · من ' || left(o.start_time::text,5) || ' إلى ' || left(n.start_time::text,5) end,
          case when n.end_time is distinct from o.end_time then
            ' · وقت الانتهاء ' || left(o.end_time::text,5) || ' ← ' || left(n.end_time::text,5) end,
          case when n.room is distinct from o.room then
            ' · القاعة من ' || coalesce(nullif(o.room,''),'غير محددة') || ' إلى ' || coalesce(nullif(n.room,''),'غير محددة') end,
          case when (n.title,n.subject_id) is distinct from (o.title,o.subject_id) then ' · تغير عنوان المحاضرة' end,
          case when n.doctor_name is distinct from o.doctor_name then ' · تغير المدرّس' end
        ) end line
      from old_slots o full join new_slots n on o.id=n.id
      left join public.subjects sn on sn.id=n.subject_id left join public.subjects so on so.id=o.subject_id
      where o.id is null or n.id is null or
        (o.day_of_week,o.start_time,o.end_time,o.room,o.title,o.subject_id,o.doctor_name)
        is distinct from (n.day_of_week,n.start_time,n.end_time,n.room,n.title,n.subject_id,n.doctor_name)
    )
    select left(string_agg(line,E'\n' order by day_index,slot_index),4800),
      (array_agg(id order by day_index,slot_index) filter(where id is not null))[1]
      into changes,first_slot from diff;
    if changes is not null and coalesce(p_notify, true) then
      insert into public.riwaq_notifications(title,body,kind,university_id,department_id,stage_id,shift,
        group_code,published,publish_at,schedule_slot_id,schedule_change,schedule_revision)
      values('تم تحديث الجدول','المجموعة ' || v_group.code || E'\n' || changes,
        'notice',v_group.university_id,v_group.department_id,v_group.stage_id,v_group.shift,
        v_group.code,true,now(),first_slot,true,p_draft_revision);
    end if;
  end if;
  if p_draft_revision is not null then
    delete from public.riwaq_weekly_drafts where group_id=p_group and revision=p_draft_revision;
  end if;
  return changed;
end;
$$;

REVOKE ALL ON FUNCTION public.riwaq_publish_weekly_v106(uuid,jsonb,jsonb,uuid,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.riwaq_publish_weekly_v106(uuid,jsonb,jsonb,uuid,boolean) TO authenticated;


-- سجل التغييرات: يبقى append-only، والقراءة للمالك فقط كما في الإصدارات السابقة.
CREATE TABLE IF NOT EXISTS public.riwaq_audit_entries (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid, table_name text NOT NULL, operation text NOT NULL,
  record_id text, before_value jsonb, after_value jsonb,
  happened_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.riwaq_audit_entries ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS riwaq46_audit_owner_select ON public.riwaq_audit_entries;
CREATE POLICY riwaq46_audit_owner_select ON public.riwaq_audit_entries
  FOR SELECT TO authenticated USING (public.riwaq_is_owner());
GRANT SELECT ON public.riwaq_audit_entries TO authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.riwaq_audit_entries FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.riwaq_log_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE oldrow jsonb; newrow jsonb; identifier text;
BEGIN
  IF TG_OP <> 'INSERT' THEN oldrow := to_jsonb(OLD); END IF;
  IF TG_OP <> 'DELETE' THEN newrow := to_jsonb(NEW); END IF;
  identifier := COALESCE(newrow->>'id', oldrow->>'id', '');
  INSERT INTO public.riwaq_audit_entries(actor_id,table_name,operation,record_id,before_value,after_value)
  VALUES(auth.uid(),TG_TABLE_NAME,TG_OP,identifier,oldrow,newrow);
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT unnest(ARRAY[
    'riwaq_posts','riwaq_rooms','riwaq_delegations','subjects','notes',
    'schedule_events','weekly_schedule_slots','riwaq_universities','courses',
    'riwaq_celebrations','riwaq_notifications','academic_departments',
    'academic_stages','academic_groups','riwaq_overlays'
  ]) LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS riwaq46_audit_trigger ON public.%I',t);
      EXECUTE format('CREATE TRIGGER riwaq46_audit_trigger AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.riwaq_log_change()',t);
    END IF;
  END LOOP;
END $$;

COMMENT ON FUNCTION public.riwaq_publish_weekly_v106(uuid,jsonb,jsonb,uuid,boolean) IS
  'ينشر الجدول الأسبوعي مع خيار إنشاء إشعار للطلاب أو النشر بصمت.';
