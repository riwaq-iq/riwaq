import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { audit, originHeaders, readObject } from '../_shared/guard.ts';

const action = 'create_supervisor';
const auth = { persistSession: false, autoRefreshToken: false };

Deno.serve(async (request) => {
  const cors = originHeaders(request);
  if (!cors) return new Response(null, { status: 403 });
  const respond = (status: number, data: unknown) => new Response(JSON.stringify(data), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' },
  });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (request.method !== 'POST') return respond(405, { error: 'استخدم طلب POST.' });

  const url = Deno.env.get('SUPABASE_URL');
  const anon = Deno.env.get('SUPABASE_ANON_KEY');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anon || !key) return respond(503, { error: 'إعدادات الخدمة غير مكتملة.' });

  try {
    const token = request.headers.get('authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1];
    if (!token) return respond(401, { error: 'سجّل الدخول أولًا.' });
    const client = createClient(url, anon, {
      auth, global: { headers: { Authorization: 'Bearer ' + token } },
    });
    const identity = await client.auth.getUser(token);
    if (identity.error || !identity.data.user) {
      audit(action, 'invalid_session');
      return respond(401, { error: 'الجلسة غير صالحة.' });
    }
    const owner = await client.rpc('riwaq_is_owner');
    if (owner.error || owner.data !== true) {
      audit(action, 'denied');
      return respond(403, { error: 'العملية للمالك فقط.' });
    }

    const admin = createClient(url, key, { auth });
    const limit = await admin.rpc('riwaq_edge_rate_v80', {
      p_actor: identity.data.user.id, p_action: action,
    });
    if (limit.error) throw limit.error;
    if (!limit.data) {
      audit(action, 'rate_limited');
      return respond(429, { error: 'بلغت حد المحاولات. حاول بعد عشر دقائق.' });
    }
    const input = await readObject(request);
    const mode = typeof input.action === 'string' ? input.action : 'create';
    if (mode !== 'create') {
      if (mode === 'bulk_delete') {
        const rawUsers = Array.isArray(input.user_ids) ? input.user_ids as unknown[] : [];
        const rawGuests = Array.isArray(input.guest_ids) ? input.guest_ids as unknown[] : [];
        if (input.confirm !== 'DELETE' || rawUsers.length + rawGuests.length < 1 || rawUsers.length + rawGuests.length > 50)
          return respond(400, { error: 'تأكيد الحذف أو قائمة الحسابات غير صالحة. الحد الأقصى 50 سجلاً.' });
        const validId = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
        const userIds = [...new Set(rawUsers.filter(validId))];
        const guestIds = [...new Set(rawGuests.filter(validId))];
        if (userIds.length !== rawUsers.length || guestIds.length !== rawGuests.length ||
            new Set([...userIds, ...guestIds]).size !== userIds.length + guestIds.length)
          return respond(400, { error: 'تحتوي القائمة على معرّفات غير صالحة أو مكررة.' });
        const protectedRows = userIds.length
          ? await admin.from('riwaq_site_owner').select('user_id').in('user_id', userIds)
          : { data: [], error: null };
        if (protectedRows.error) throw protectedRows.error;
        const protectedIds = new Set((protectedRows.data || []).map(row => row.user_id));
        const results: Array<{ id: string; deleted: boolean; reason?: string }> = [];
        for (const id of userIds) {
          if (id === identity.data.user.id || protectedIds.has(id)) {
            results.push({ id, deleted: false, reason: 'حساب محمي' });
            continue;
          }
          const removed = await admin.auth.admin.deleteUser(id);
          results.push(removed.error
            ? { id, deleted: false, reason: 'تعذر الحذف أو الحساب غير موجود' }
            : { id, deleted: true });
        }
        for (const id of guestIds) {
          // This Edge Function has already authenticated the owner. Use the service-role
          // client for the tombstone + row deletion; owner RPCs cannot see auth.uid() here.
          const tombstone = await admin.from('riwaq_deleted_guest_ids')
            .upsert({ guest_id: id }, { onConflict: 'guest_id' });
          if (tombstone.error) {
            results.push({ id: 'guest:' + id, deleted: false, reason: 'تعذر إبطال معرّف الزائر. تحقق من ترحيل v129.' });
            continue;
          }
          const removed = await admin.from('riwaq_guest_visitors').delete()
            .eq('guest_id', id).select('guest_id').maybeSingle();
          if (removed.error || !removed.data) {
            await admin.from('riwaq_deleted_guest_ids').delete().eq('guest_id', id);
            results.push({ id: 'guest:' + id, deleted: false, reason: 'تعذر حذف حساب الزائر أو أنه غير موجود.' });
          } else {
            results.push({ id: 'guest:' + id, deleted: true });
          }
        }
        audit(action, 'bulk_delete_' + results.filter(row => row.deleted).length);
        return respond(200, { results, deleted_count: results.filter(row => row.deleted).length });
      }
      const targetId = typeof input.user_id === 'string' ? input.user_id : '';
      if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(targetId) || targetId === identity.data.user.id)
        return respond(400, { error: 'الحساب المحدد غير صالح.' });
      const protectedOwner = await admin.from('riwaq_site_owner').select('user_id').eq('user_id', targetId).maybeSingle();
      if (protectedOwner.error) throw protectedOwner.error;
      if (protectedOwner.data) return respond(403, { error: 'لا يمكن تعديل حساب مالك رواق من هذه الواجهة.' });
      if (mode === 'ensure_profile') {
        const authTarget = await admin.auth.admin.getUserById(targetId);
        if (authTarget.error || !authTarget.data.user) return respond(404, { error: 'الحساب غير موجود.' });
        const meta = authTarget.data.user.user_metadata || {};
        const ensured = await admin.from('profiles').upsert({
          id: targetId,
          email: authTarget.data.user.email || '',
          display_name: String(meta.display_name || meta.full_name || (authTarget.data.user.email || '').split('@')[0] || 'مستخدم رِواق').slice(0, 80),
          username: typeof meta.username === 'string' && meta.username.trim() ? meta.username.trim().toLowerCase() : null,
          job_title: typeof meta.job_title === 'string' ? meta.job_title.slice(0, 100) : '',
        }, { onConflict: 'id' });
        if (ensured.error) return respond(409, { error: 'تعذّر إنشاء الملف الشخصي لهذا الحساب.' });
        audit(action, 'profile_ensured');
        return respond(200, { updated: true, user_id: targetId });
      }
      if (mode === 'update') {
        const name = typeof input.display_name === 'string' ? input.display_name.trim() : '';
        const username = typeof input.username === 'string' ? input.username.trim().toLowerCase() : '';
        const job = typeof input.job_title === 'string' ? input.job_title.trim() : '';
        if (!name || name.length > 80 || job.length > 100 || (username && !/^[a-z0-9_.-]{3,30}$/.test(username)))
          return respond(400, { error: 'تحقق من الاسم واسم المستخدم والصفة الوظيفية.' });
        const currentAuth = await admin.auth.admin.getUserById(targetId);
        if (currentAuth.error || !currentAuth.data.user) return respond(404, { error: 'الحساب غير موجود في نظام تسجيل الدخول.' });
        const previousMetadata = currentAuth.data.user.user_metadata || {};
        const authUpdate = await admin.auth.admin.updateUserById(targetId, { user_metadata: { ...previousMetadata, display_name: name, username, job_title: job } });
        if (authUpdate.error) return respond(409, { error: 'تعذّر تحديث بيانات الحساب في نظام تسجيل الدخول.' });
        const updated = await admin.from('profiles').upsert({ id: targetId, email: currentAuth.data.user.email || '', display_name: name, username: username || null, job_title: job }, { onConflict: 'id' }).select('id').single();
        if (updated.error) {
          await admin.auth.admin.updateUserById(targetId, { user_metadata: previousMetadata });
          if (updated.error.code === '23505') return respond(409, { error: 'اسم المستخدم مستخدم من حساب آخر. لم يتم تغيير بيانات الحساب.' });
          return respond(409, { error: 'تعذّر تحديث ملف الحساب؛ أُعيدت بيانات تسجيل الدخول السابقة.' });
        }
        audit(action, 'profile_updated');
        return respond(200, { updated: true, user_id: targetId });
      }
      if (mode === 'update_study_path') {
        const departmentId = typeof input.department_id === 'string' ? input.department_id : '';
        const stageId = typeof input.stage_id === 'string' ? input.stage_id : '';
        const groupId = typeof input.group_id === 'string' ? input.group_id : '';
        const shift = input.shift === 'morning' || input.shift === 'evening' ? input.shift : '';
        const validId = (value: string) => /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
        if (!validId(departmentId) || !validId(stageId) || !validId(groupId) || !shift)
          return respond(400, { error: 'اختر القسم والمرحلة والدوام والمجموعة بصورة صحيحة.' });
        const [department, stage, group] = await Promise.all([
          admin.from('academic_departments').select('id,name,university_id,active').eq('id', departmentId).maybeSingle(),
          admin.from('academic_stages').select('id,name,department_id,active').eq('id', stageId).maybeSingle(),
          admin.from('academic_groups').select('id,code,stage_id,shift,active').eq('id', groupId).maybeSingle(),
        ]);
        if (department.error || stage.error || group.error)
          return respond(409, { error: 'تعذّر التحقق من بيانات المسار الدراسي.' });
        if (!department.data || department.data.active === false || !stage.data || stage.data.active === false ||
            stage.data.department_id !== departmentId || !group.data || group.data.active === false ||
            group.data.stage_id !== stageId || group.data.shift !== shift)
          return respond(400, { error: 'المجموعة أو المرحلة لا تتبع القسم والدوام المحددين.' });
        const updatedPath = await admin.from('profiles').update({
          university_id: department.data.university_id || null,
          academic_department_id: departmentId,
          academic_stage_id: stageId,
          academic_group_id: groupId,
          study_shift: shift,
          department: department.data.name,
          stage: stage.data.name,
          group_code: group.data.code,
        }).eq('id', targetId).select('id').single();
        if (updatedPath.error) return respond(409, { error: 'تعذّر حفظ المسار الدراسي لهذا الحساب.' });
        audit(action, 'study_path_updated');
        return respond(200, { updated: true, user_id: targetId });
      }
      if (mode === 'disable' || mode === 'enable') {
        const changed = await admin.auth.admin.updateUserById(targetId, { ban_duration: mode === 'disable' ? '876000h' : 'none' });
        if (changed.error) return respond(409, { error: 'تعذّر تغيير حالة الحساب.' });
        const profileState = await admin.from('profiles').upsert({ id: targetId, account_active: mode === 'enable' }, { onConflict: 'id' });
        if (profileState.error) {
          await admin.auth.admin.updateUserById(targetId, { ban_duration: mode === 'disable' ? 'none' : '876000h' });
          return respond(409, { error: 'تعذّر حفظ حالة الحساب؛ أُعيدت حالة تسجيل الدخول السابقة.' });
        }
        audit(action, mode === 'disable' ? 'account_disabled' : 'account_enabled');
        return respond(200, { updated: true, active: mode === 'enable', user_id: targetId });
      }
      if (mode === 'set_password') {
        const newPassword = typeof input.password === 'string' ? input.password : '';
        if (newPassword.length < 12 || new TextEncoder().encode(newPassword).length > 72)
          return respond(400, { error: 'كلمة المرور يجب ألا تقل عن 12 حرفاً ولا تزيد عن 72 بايت.' });
        const changedPassword = await admin.auth.admin.updateUserById(targetId, { password: newPassword });
        if (changedPassword.error) return respond(409, { error: 'تعذّر تغيير كلمة المرور.' });
        audit(action, 'password_changed');
        return respond(200, { updated: true, user_id: targetId });
      }
      if (mode === 'delete') {
        if (input.confirm !== 'DELETE') return respond(400, { error: 'تأكيد الحذف غير مكتمل.' });
        const removed = await admin.auth.admin.deleteUser(targetId);
        if (removed.error) return respond(409, { error: 'تعذّر حذف الحساب.' });
        audit(action, 'account_deleted');
        return respond(200, { deleted: true, user_id: targetId });
      }
      return respond(400, { error: 'نوع العملية غير مدعوم.' });
    }
    const name = typeof input.display_name === 'string' ? input.display_name.trim() : '';
    const job = typeof input.job_title === 'string' ? input.job_title.trim() : '';
    const username = typeof input.username === 'string' ? input.username.trim().toLowerCase() : '';
    const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
    const password = typeof input.password === 'string' ? input.password : '';
    const passwordBytes = new TextEncoder().encode(password).length;
    if (!name || name.length > 80 || job.length > 100 || password.length < 12 || passwordBytes > 72) {
      return respond(400, { error: 'أدخل الاسم وكلمة مرور من 12 حرفًا على الأقل وبحد أقصى 72 بايت.' });
    }
    if (username && !/^[a-z0-9_.-]{3,30}$/.test(username)) {
      return respond(400, { error: 'اسم المستخدم غير صالح.' });
    }
    if (email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      return respond(400, { error: 'أدخل بريدًا إلكترونيًا صالحًا.' });
    }
    // Keep the owner-driven provisioning contract. This creates a student, never a grant.
    const created = await admin.auth.admin.createUser({
      email, password, email_confirm: true, user_metadata: {display_name: name, username, job_title: job},
    });
    const id = created.data.user?.id;
    if (created.error || !id) return respond(409, { error: 'تعذّر إنشاء الحساب. تحقّق من البيانات.' });
    const updated = await admin.from('profiles')
      .upsert({ id, display_name: name, username: username || null, job_title: job, role: 'student', account_active: true }, { onConflict: 'id' });
    if (updated.error) {
      const cleanup = await admin.auth.admin.deleteUser(id);
      audit(action, cleanup.error ? 'cleanup_failed' : 'profile_rejected');
      return respond(409, { error: 'تعذّر تهيئة ملف الحساب. تأكّد من عدم تكرار اسم المستخدم.' });
    }
    audit(action, 'created');
    return respond(200, { id, display_name: name, username: username || null,
      requires_email_login: true, created: true });
  } catch (error) {
    if (error instanceof Response) {
      audit(action, 'invalid_payload');
      return respond(error.status, { error: 'بيانات الطلب أو حجمها غير صالح.' });
    }
    audit(action, 'internal_error');
    return respond(500, { error: 'تعذّر إكمال العملية.' });
  }
});
