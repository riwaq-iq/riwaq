// Riwaq v100: save contact requests to the private in-site support inbox.
// No Resend, SMTP, Cloudflare, or external CAPTCHA dependency.
import { createClient } from 'npm:@supabase/supabase-js@2';

const origins = (Deno.env.get('RIWAQ_ALLOWED_ORIGINS') || '')
  .split(',').map((x) => { try { return new URL(x.trim()).origin; } catch { return ''; } }).filter(Boolean);

function cors(origin: string | null) {
  let normalized = '';
  try { normalized = origin ? new URL(origin).origin : ''; } catch { normalized = ''; }
  const ok = origins.length > 0 && !!normalized && origins.includes(normalized);
  return {
    ok,
    headers: {
      'Access-Control-Allow-Origin': ok ? normalized : 'null',
      'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Vary': 'Origin',
    },
  };
}
const reply = (status: number, body: Record<string, unknown>, headers: Record<string, string>) =>
  new Response(JSON.stringify(body), { status, headers });

async function sha256(value: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (req) => {
  const c = cors(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return new Response('ok', { headers: c.headers });
  if (!c.ok) return reply(403, { error: 'origin_not_allowed' }, c.headers);
  if (req.method !== 'POST') return reply(405, { error: 'method_not_allowed' }, c.headers);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) return reply(500, { error: 'service_not_configured' }, c.headers);

  let body: {
    name?: string; email?: string; phone?: string; category?: string; subject?: string;
    message?: string; website?: string;
  };
  try {
    const raw = await req.text();
    if (new TextEncoder().encode(raw).byteLength > 8192)
      return reply(413, { error: 'request_too_large' }, c.headers);
    body = JSON.parse(raw);
  } catch {
    return reply(400, { error: 'invalid_request' }, c.headers);
  }

  // Hidden honeypot field. Bots that fill it receive a generic success response.
  if (String(body.website || '').trim()) return reply(200, { ok: true }, c.headers);

  const name = String(body.name || '').trim().slice(0, 80);
  const email = String(body.email || '').trim().toLowerCase().slice(0, 254);
  const phone = String(body.phone || '').trim().slice(0, 24);
  const category = String(body.category || 'استفسار').trim().slice(0, 40);
  const subject = String(body.subject || '').trim().slice(0, 120);
  const message = String(body.message || '').trim().slice(0, 5000);
  if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
      || !/^\+?[0-9][0-9\s().-]{7,19}$/.test(phone)
      || subject.length < 3 || message.length < 10)
    return reply(400, { error: 'invalid_fields' }, c.headers);

  const forwarded = req.headers.get('x-forwarded-for') || req.headers.get('x-real-ip') || '';
  const ip = forwarded ? forwarded.split(',')[0].trim().slice(0, 100) : `email:${email}`;
  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // v99 already creates this database-backed limiter; only a one-way hash is stored.
  const keyHash = await sha256(`riwaq-contact-v100:${ip}`);
  const { data: allowed, error: rateError } = await admin.rpc('riwaq_contact_rate_limit', {
    p_key_hash: keyHash, p_limit: 5, p_window_seconds: 3600,
  });
  if (rateError || allowed !== true)
    return reply(rateError ? 503 : 429, { error: rateError ? 'rate_limit_unavailable' : 'rate_limited' }, c.headers);

  const { error } = await admin.from('riwaq_contact_messages').insert({
    name, email, phone, category, subject, message,
  });
  if (error) {
    console.error('contact inbox insert failed', error.message);
    return reply(503, { error: 'message_store_unavailable' }, c.headers);
  }

  // Email notification is optional: the message is already safely stored in the private inbox.
  let emailNotified = false;
  const resendKey = Deno.env.get('RESEND_API_KEY');
  const mailTo = Deno.env.get('RIWAQ_CONTACT_TO');
  const mailFrom = Deno.env.get('RIWAQ_CONTACT_FROM');
  if (resendKey && mailTo && mailFrom) {
    try {
      const notification = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: mailFrom,
          to: [mailTo],
          reply_to: email,
          subject: `[رواق / ${category}] ${subject}`,
          text: `الاسم: ${name}\nالبريد: ${email}\nالهاتف: ${phone}\nالنوع: ${category}\n\n${message}`, 
        }),
      });
      const result = await notification.json().catch(() => ({}));
      emailNotified = notification.ok && Boolean(result.id);
      if (!emailNotified) console.error('Resend delivery failed', notification.status, result);
    } catch (mailError) {
      console.error('Resend unavailable; message remains in inbox', String(mailError));
    }
  }
  // Optional Google Apps Script fallback, only if Resend is not configured.
  if (!emailNotified && !(resendKey && mailTo && mailFrom)) {
    const mailUrl = Deno.env.get('RIWAQ_GMAIL_SCRIPT_URL');
    const mailToken = Deno.env.get('RIWAQ_GMAIL_SCRIPT_TOKEN');
    if (mailUrl && mailToken) {
      try {
        const notification = await fetch(mailUrl, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token: mailToken, name, email, phone, category, subject, message }),
        });
        const result = await notification.json().catch(() => ({}));
        emailNotified = notification.ok && result.ok === true;
      } catch (mailError) {
        console.error('Gmail notification unavailable; message remains in inbox', String(mailError));
      }
    }
  }
  return reply(200, { ok: true, saved: true, email_notified: emailNotified }, c.headers);
});
