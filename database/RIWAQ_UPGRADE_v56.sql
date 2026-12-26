-- Apply after the corrected v54 schema. Try it on a restored copy first.
BEGIN;
SET LOCAL lock_timeout = '15s';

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

COMMIT;
