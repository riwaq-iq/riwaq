// Deploy with the v60 SQL migration and the project's VAPID secrets.
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { sendNotification, setVapidDetails } from 'npm:web-push@4.0.0';

import { audit, originHeaders, readObject } from '../_shared/guard.ts';

const action = 'send_push';
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
const sources = ['notification', 'event', 'overlay'];
const destinations: Record<string, string> = {
  notification: 'index.html#riwaq-notifications',
  event: 'index.html#rv46-event',
  overlay: 'index.html',
};
const overlayPages = new Map([
  ['my-study', 'my-study.html'],
  ['profile', 'settings.html#account'],
  ['help', 'help.html'],
  ['student-tools', 'student-tools.html'],
]);

function isPushEndpoint(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.port || url.username || url.password) return false;
    const host = url.hostname;
    return (
      host === 'fcm.googleapis.com' ||
      host === 'updates.push.services.mozilla.com' ||
      host === 'web.push.apple.com' ||
      host.endsWith('.push.apple.com') ||
      host.endsWith('.notify.windows.com') ||
      host === 'push.opera.com'
    );
  } catch {
    return false;
  }
}

type Recipient = { id: string; endpoint: string; p256dh: string; auth_key: string };

Deno.serve(async (request) => {
  const cors = originHeaders(request);
  if (!cors) return new Response(null, { status: 403 });
  const respond = (status: number, data: unknown) => new Response(JSON.stringify(data), {
    status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' },
  });
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (request.method !== 'POST') return respond(405, { error: 'استخدم طلب POST.' });

  const url = Deno.env.get('SUPABASE_URL');
  const anon = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const publicKey = Deno.env.get('VAPID_PUBLIC_KEY');
  const privateKey = Deno.env.get('VAPID_PRIVATE_KEY');
  const subject = Deno.env.get('VAPID_SUBJECT');
  if (!url || !anon || !serviceKey || !publicKey || !privateKey || !subject) {
    return respond(503, { error: 'إعدادات إرسال الهاتف غير مكتملة.' });
  }
  const token = request.headers.get('Authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!token) return respond(401, { error: 'سجّل الدخول أولًا.' });

  try {
    const client = createClient(url, anon, {
      global: { headers: { Authorization: 'Bearer ' + token } },
      auth: { persistSession: false },
    });
    const identity = await client.auth.getUser(token);
    if (identity.error || !identity.data.user) {
      audit(action, 'invalid_session');
      return respond(401, { error: 'الجلسة غير صالحة.' });
    }
    const owner = await client.rpc('riwaq_is_owner');
    if (owner.error || owner.data !== true) {
      audit(action, 'denied');
      return respond(403, { error: 'الإرسال متاح للمالك فقط.' });
    }

    const payload = await readObject(request);
    if (payload?.action === 'scope_version') return respond(200, { scope_version: 60 });
    const source = String(payload?.source || '');
    const id = String(payload?.id || '');
    if (!sources.includes(source) || !uuid.test(id))
      return respond(400, { error: 'اختر منشورًا صالحًا.' });

    const service = createClient(url, serviceKey, { auth: { persistSession: false } });
    const limit = await service.rpc('riwaq_edge_rate_v80', {
      p_actor: identity.data.user.id, p_action: action,
    });
    if (limit.error) throw limit.error;
    if (!limit.data) {
      audit(action, 'rate_limited');
      return respond(429, { error: 'بلغت حد محاولات الإرسال. حاول بعد دقيقة.' });
    }
    const publication = await service.rpc('riwaq_phone_publication_v60', {
      p_source: source,
      p_id: id,
    });
    if (publication.error) throw publication.error;
    if (!publication.data)
      return respond(409, { error: 'يمكن الإرسال بعد النشر الفعلي وقبل انتهاء المنشور.' });
    const record = publication.data;
    const scope = {
      p_kind: record.kind,
      p_university: record.university_id,
      p_department: record.department_id,
      p_stage: record.stage_id,
      p_shift: record.shift,
      p_group: record.group_code,
      p_room: record.room_id,
      p_schedule: record.schedule_change === true,
      p_subject: record.study_subject_id || null,
    };
    const recipients: Recipient[] = [];
    for (let start = 0; ; start += 250) {
      const page = await service.rpc('riwaq_push_recipients_v68', scope).range(start, start + 249);
      if (page.error) throw page.error;
      recipients.push(...(page.data || []));
      if ((page.data || []).length < 250) break;
    }
    if (!recipients.length) return respond(200, { sent: 0, failed: 0, filtered: 0 });

    setVapidDetails(subject, publicKey, privateKey);
    const claim = await service
      .from('riwaq_phone_dispatches')
      .insert({ source, publication_id: id });
    if (claim.error?.code === '23505') return respond(200, { already_sent: true });
    if (claim.error) throw claim.error;

    const message = JSON.stringify({
      title: String(record.title || 'رِواق الجامعي').slice(0, 100),
      body: String(record.body || record.poll_question || record.title).slice(0, 250),
      url: source === 'notification' && record.schedule_change
        ? (record.schedule_slot_id && uuid.test(record.schedule_slot_id)
            ? 'index.html#schedule-slot-' + record.schedule_slot_id : 'index.html#student-schedule-section')
        : source === 'notification' && record.study_note_id && uuid.test(record.study_note_id)
          ? 'reader.html?note=' + record.study_note_id
          : (source === 'overlay' && overlayPages.get(record.page_key)) || destinations[source],
    });
    let sent = 0;
    let failed = 0;
    const failureReasons: Record<string, number> = {};
    const providerDetails: Record<string, number> = {};
    const markFailure = (reason: string) => {
      failureReasons[reason] = (failureReasons[reason] || 0) + 1;
      failed++;
    };
    for (let start = 0; start < recipients.length; start += 12) {
      await Promise.all(
        recipients.slice(start, start + 12).map(async (recipient) => {
          if (!isPushEndpoint(recipient.endpoint)) {
            markFailure('invalid_endpoint');
            return;
          }
          try {
            await sendNotification(
              {
                endpoint: recipient.endpoint,
                keys: { p256dh: recipient.p256dh, auth: recipient.auth_key },
              },
              message,
              { TTL: 3600, timeout: 8000 },
            );
            sent++;
          } catch (error) {
            const detail = error as { statusCode?: number; name?: string; body?: unknown; message?: string };
            const code = Number(detail?.statusCode || 0);
            markFailure(code ? `provider_${code}` : `provider_${String(detail?.name || 'unknown').slice(0, 40)}`);
            // Provider response text distinguishes VAPID/authentication errors from stale subscriptions.
            const raw = typeof detail?.body === 'string' ? detail.body : String(detail?.message || detail?.name || 'unknown');
            const safe = raw.replace(/[\r\n\t]+/g, ' ').replace(/https?:\/\/[^\s]+/g, '[endpoint]').slice(0, 240);
            const diagnostic = `${code || 'no_status'}:${safe}`;
            providerDetails[diagnostic] = (providerDetails[diagnostic] || 0) + 1;
            if (code === 404 || code === 410) {
              await service.from('riwaq_push_subscriptions').delete().eq('id', recipient.id);
            }
          }
        }),
      );
    }
    const log = service.from('riwaq_phone_dispatches');
    if (sent) {
      await log
        .update({ sent, failed, finished_at: new Date().toISOString() })
        .eq('source', source)
        .eq('publication_id', id);
    } else {
      await log.delete().eq('source', source).eq('publication_id', id);
    }
    audit(action, sent > 0 ? 'sent' : 'all_failed');
    if (failed) console.warn(JSON.stringify({ event: 'push_delivery_failures', failure_reasons: failureReasons, provider_details: providerDetails }));
    return respond(200, { sent, failed, filtered: recipients.length, failure_reasons: failureReasons });
  } catch (error) {
    if (error instanceof Response) {
      audit(action, 'invalid_payload');
      return respond(error.status, { error: 'بيانات الطلب أو حجمها غير صالح.' });
    }
    audit(action, 'internal_error');
    return respond(500, { error: 'تعذّر إكمال الإرسال. تحقّق من إعدادات الخدمة.' });
  }
});
