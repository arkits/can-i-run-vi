// Serves the static site from ./public and proxies PortWatch Lab's community scores so the
// bouncer always judges against the latest builds. Falls back to the bundled snapshot.
const UPSTREAM = 'https://portwatch-vi.xyz/data/community.json';
// Same-origin Sentry tunnel (browser SDK `tunnel: '/t/e'`) so blockers don't drop error reports.
// Fixed to this project's envelope endpoint: it can't relay to any other host or project.
const SENTRY_ENVELOPE = 'https://o425745.ingest.us.sentry.io/api/4512536381161472/envelope/';
const TUNNEL_MAX_BYTES = 1 << 20;

const json = (body, source, maxAge) => new Response(body, {
  headers: {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': `public, max-age=${maxAge}`,
    'x-data-source': source,
  },
});

async function community(req, env) {
  try {
    const res = await fetch(UPSTREAM, { cf: { cacheTtl: 300, cacheEverything: true }, headers: { 'user-agent': 'can-i-run-vi (Cloudflare Worker)' } });
    if (res.ok && (res.headers.get('content-type') || '').includes('json')) {
      const text = await res.text();
      const data = JSON.parse(text);
      if (data && data.builds) return json(text, 'live', 120);
    }
  } catch { /* fall through to the snapshot */ }
  const snap = await env.ASSETS.fetch(new Request(new URL('/data/community.json', req.url)));
  return json(await snap.text(), 'snapshot', 60);
}

async function tunnel(req, env) {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: { allow: 'POST' } });
  // Per-client limit protects the Sentry quota from floods (wrangler.jsonc "ratelimits").
  if (env.TUNNEL_LIMIT) {
    const { success } = await env.TUNNEL_LIMIT.limit({ key: req.headers.get('cf-connecting-ip') || 'unknown' });
    if (!success) return new Response('Too many requests', { status: 429 });
  }
  if (+(req.headers.get('content-length') || 0) > TUNNEL_MAX_BYTES) return new Response('Too large', { status: 413 });
  const body = await req.arrayBuffer();
  if (body.byteLength > TUNNEL_MAX_BYTES) return new Response('Too large', { status: 413 });
  // Only the body and content type go upstream: no cookies, auth or client IP headers.
  const res = await fetch(SENTRY_ENVELOPE, {
    method: 'POST', body,
    headers: { 'content-type': req.headers.get('content-type') || 'application/x-sentry-envelope' },
  });
  return new Response(res.body, { status: res.status, headers: { 'content-type': res.headers.get('content-type') || 'application/json' } });
}

export default {
  async fetch(req, env) {
    const { pathname } = new URL(req.url);
    if (pathname === '/api/community') return community(req, env);
    if (pathname === '/t/e') return tunnel(req, env);
    if (pathname.startsWith('/api/')) return new Response('Not found', { status: 404 });
    return env.ASSETS.fetch(req);
  },
};
