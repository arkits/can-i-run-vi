import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

const post = (body, headers = {}) => new Request('https://can-i-run-vi.arkits.workers.dev/t/e', {
  method: 'POST', body, headers: { 'content-type': 'text/plain;charset=UTF-8', ...headers },
});

test('tunnel forwards envelopes to the fixed Sentry project only, without client headers', async () => {
  let seen;
  globalThis.fetch = async (url, init) => { seen = { url, init }; return new Response('{"id":"x"}', { status: 200 }); };
  const res = await worker.fetch(post('{"dsn":"https://evil@example.com/1"}\n{}', { cookie: 'a=b', authorization: 'x', 'cf-connecting-ip': '1.2.3.4' }), {});
  assert.equal(res.status, 200);
  assert.equal(seen.url, 'https://o425745.ingest.us.sentry.io/api/4512536381161472/envelope/');
  assert.deepEqual(Object.keys(seen.init.headers), ['content-type']);
});

test('tunnel rejects other methods, oversized bodies and rate-limited clients', async () => {
  globalThis.fetch = async () => { throw new Error('must not forward'); };
  const get = await worker.fetch(new Request('https://x.dev/t/e'), {});
  assert.equal(get.status, 405);
  const big = await worker.fetch(post('x'.repeat((1 << 20) + 1)), {});
  assert.equal(big.status, 413);
  const keys = [];
  const env = { TUNNEL_LIMIT: { limit: async ({ key }) => { keys.push(key); return { success: false }; } } };
  const limited = await worker.fetch(post('{}', { 'cf-connecting-ip': '1.2.3.4' }), env);
  assert.equal(limited.status, 429);
  assert.deepEqual(keys, ['1.2.3.4']);
});
