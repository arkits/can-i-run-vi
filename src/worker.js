// Serves the static site from ./public and proxies PortWatch Lab's community scores so the
// bouncer always judges against the latest builds. Falls back to the bundled snapshot.
const UPSTREAM = 'https://portwatch-vi.xyz/data/community.json';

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

export default {
  async fetch(req, env) {
    const { pathname } = new URL(req.url);
    if (pathname === '/api/community') return community(req, env);
    if (pathname.startsWith('/api/')) return new Response('Not found', { status: 404 });
    return env.ASSETS.fetch(req);
  },
};
