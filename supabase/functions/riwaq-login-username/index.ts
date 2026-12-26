// رِواق: username sign-in bridge. Deploy with --no-verify-jwt; this function is called before login.
// Required secrets: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, RIWAQ_ALLOWED_ORIGINS.
import { createClient } from 'npm:@supabase/supabase-js@2';
const allowedOrigins = (Deno.env.get('RIWAQ_ALLOWED_ORIGINS') || '').split(',').map(x => { try { return new URL(x.trim()).origin; } catch { return ''; } }).filter(Boolean);
function headers(origin: string | null) {
  let normalizedOrigin = '';
  try { normalizedOrigin = origin ? new URL(origin).origin : ''; } catch { normalizedOrigin = ''; }
  const accepted = allowedOrigins.length === 0 || (normalizedOrigin !== '' && allowedOrigins.includes(normalizedOrigin));
  return { accepted, headers: {
    'Access-Control-Allow-Origin': allowedOrigins.length ? (accepted ? normalizedOrigin : 'null') : '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store', 'Vary': 'Origin'
  }};
}
Deno.serve(async req => {
  const cors = headers(req.headers.get('origin'));
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors.headers });
  if (!cors.accepted) return new Response(JSON.stringify({ error: 'origin_not_allowed' }), { status: 403, headers: cors.headers });
  if (req.method !== 'POST') return new Response(JSON.stringify({ error: 'method_not_allowed' }), { status: 405, headers: cors.headers });
  const url = Deno.env.get('SUPABASE_URL'), anon = Deno.env.get('SUPABASE_ANON_KEY'), service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anon || !service) return new Response(JSON.stringify({ error: 'server_not_configured' }), { status: 500, headers: cors.headers });
  let payload: { username?: string; password?: string };
  try { payload = await req.json(); } catch { return new Response(JSON.stringify({ error: 'invalid_request' }), { status: 400, headers: cors.headers }); }
  const username = String(payload.username || '').trim();
  const password = String(payload.password || '');
  if (!/^[A-Za-z0-9_.-]{4,30}$/.test(username) || password.length < 1 || password.length > 256) return new Response(JSON.stringify({ error: 'invalid_credentials' }), { status: 400, headers: cors.headers });
  try {
    const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });
    const ip = req.headers.get('cf-connecting-ip') || req.headers.get('x-real-ip') || (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown-client';
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`riwaq-login-v99:${ip}`));
    const ipHash = [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, '0')).join('');
    const { data: allowed, error: rateError } = await admin.rpc('riwaq_contact_rate_limit', { p_key_hash: ipHash, p_limit: 15, p_window_seconds: 900 });
    if (rateError || allowed !== true) return new Response(JSON.stringify({ error: 'invalid_credentials' }), { status: 429, headers: cors.headers });
    const { data: email, error: lookupError } = await admin.rpc('riwaq_auth_email_for_username', { p_username: username });
    if (lookupError) { console.error('username lookup failed', lookupError.message); return new Response(JSON.stringify({ error: 'login_unavailable' }), { status: 503, headers: cors.headers }); }
    if (typeof email !== 'string' || !email) return new Response(JSON.stringify({ error: 'invalid_credentials' }), { status: 401, headers: cors.headers });
    const authResponse = await fetch(`${url}/auth/v1/token?grant_type=password`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', apikey: anon },
      body: JSON.stringify({ email, password })
    });
    if (!authResponse.ok) return new Response(JSON.stringify({ error: 'invalid_credentials' }), { status: 401, headers: cors.headers });
    const session = await authResponse.json();
    if (!session?.access_token || !session?.refresh_token) return new Response(JSON.stringify({ error: 'invalid_credentials' }), { status: 401, headers: cors.headers });
    return new Response(JSON.stringify({ access_token: session.access_token, refresh_token: session.refresh_token, expires_in: session.expires_in, token_type: session.token_type }), { status: 200, headers: cors.headers });
  } catch (error) { console.error('username login failed', String(error)); return new Response(JSON.stringify({ error: 'login_unavailable' }), { status: 500, headers: cors.headers }); }
});
