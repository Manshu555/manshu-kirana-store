/**
 * Cloudflare Pages Function: same-origin proxy for /api/* -> Render API (§15.3).
 * Keeps auth cookies first-party so Safari/Chrome never treat them as third-party.
 */
export async function onRequest(context) {
  const { request, env } = context;
  const apiOrigin = String(env.API_ORIGIN || '').replace(/\/$/, '');
  if (!apiOrigin) {
    return new Response(JSON.stringify({ success: false, message: 'API_ORIGIN is not configured' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  }

  const incomingUrl = new URL(request.url);
  const targetUrl = `${apiOrigin}${incomingUrl.pathname}${incomingUrl.search}`;

  const headers = new Headers(request.headers);
  headers.delete('host');
  const clientIp = request.headers.get('CF-Connecting-IP');
  if (clientIp) headers.set('X-Client-IP', clientIp);
  if (env.PROXY_SHARED_SECRET) headers.set('X-Proxy-Secret', env.PROXY_SHARED_SECRET);

  const init = {
    method: request.method,
    headers,
    redirect: 'manual',
  };
  if (!['GET', 'HEAD'].includes(request.method)) {
    init.body = request.body;
  }

  const upstream = await fetch(targetUrl, init);
  const resHeaders = new Headers(upstream.headers);
  resHeaders.set('Cache-Control', 'no-store');

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: resHeaders,
  });
}
