export function originHeaders(request: Request) {
  const requestOrigin = request.headers.get('origin');
  const entries = (Deno.env.get('RIWAQ_ALLOWED_ORIGINS') || '').split(',')
    .map((value) => { try { return new URL(value.trim()).origin; } catch { return ''; } })
    .filter(Boolean);
  let normalizedOrigin = '';
  try { normalizedOrigin = requestOrigin ? new URL(requestOrigin).origin : ''; } catch { normalizedOrigin = ''; }

  // Fail closed: a missing allowlist or missing Origin must never become wildcard CORS.
  if (!entries.length || !normalizedOrigin || !entries.includes(normalizedOrigin)) return null;
  return {
    'Access-Control-Allow-Origin': normalizedOrigin,
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Cache-Control': 'no-store',
    'Vary': 'Origin',
  };
}

export async function readObject(request: Request, limit = 8192) {
  const contentType = request.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/json') {
    throw new Response(null, { status: 415 });
  }
  if (!request.body) throw new Response(null, { status: 400 });
  if (Number(request.headers.get('content-length')) > limit) throw new Response(null, { status: 413 });
  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let text = '';
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new Response(null, { status: 413 });
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    const result = JSON.parse(text);
    if (!result || Array.isArray(result) || typeof result !== 'object') {
      throw new Response(null, { status: 400 });
    }
    return result as Record<string, unknown>;
  } catch (error) {
    if (error instanceof Response) throw error;
    throw new Response(null, { status: 400 });
  } finally {
    reader.releaseLock();
  }
}

export function audit(event: string, outcome: string) {
  // No credentials, request bodies, email addresses, IPs or push endpoints.
  console.info(JSON.stringify({ event, outcome }));
}
