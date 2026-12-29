// Real requests against a server with a tiny limit, so an update to @fastify/rate-limit
// that stops counting, blocking or resetting fails here.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { buildApp } from '../src/app.js';

async function start(t, options) {
  const app = buildApp(options);
  t.after(() => app.close());
  const url = await app.listen({ host: '127.0.0.1', port: 0 });
  return (path, init) => fetch(url + path, init);
}

const from = (ip) => ({ headers: { 'x-forwarded-for': ip } });

test('allows 100 requests a minute by default', async (t) => {
  const request = await start(t);
  const { headers } = await request('/quotes');
  assert.equal(headers.get('x-ratelimit-limit'), '100');
  assert.equal(headers.get('x-ratelimit-remaining'), '99');
  assert.equal(headers.get('x-ratelimit-reset'), '60');
});

test('blocks a client over the limit, then lets it back in after Retry-After', async (t) => {
  const request = await start(t, { rateLimit: { max: 2, timeWindow: 1000 } });
  assert.equal((await request('/quotes')).status, 200);
  assert.equal((await request('/quotes')).status, 200);

  const blocked = await request('/quotes');
  assert.equal(blocked.status, 429);
  assert.equal((await blocked.json()).error, 'Too Many Requests');
  assert.equal(blocked.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(blocked.headers.get('retry-after'), '1');

  await sleep(1000);
  assert.equal((await request('/quotes')).status, 200);
});

test('shares one allowance across routes, bad input and unknown URLs', async (t) => {
  const request = await start(t, { rateLimit: { max: 3 } });
  const badPost = { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{not json' };
  assert.equal((await request('/quotes/1')).status, 200);
  assert.equal((await request('/quotes', badPost)).status, 400);
  assert.equal((await request('/nope')).status, 404);

  assert.equal((await request('/quotes/1')).status, 429);
  assert.equal((await request('/quotes', badPost)).status, 429);
  assert.equal((await request('/nope')).status, 429);
});

test('never limits the health check', async (t) => {
  const request = await start(t, { rateLimit: { max: 1 } });
  await request('/quotes');
  assert.equal((await request('/quotes')).status, 429);
  assert.equal((await request('/health')).status, 200);
  assert.equal((await request('/health')).status, 200);
});

// Trusting a proxy is how one machine can stand in for several clients here.
test('counts each client separately', async (t) => {
  const request = await start(t, { trustProxy: true, rateLimit: { max: 1 } });
  assert.equal((await request('/quotes', from('192.0.2.1'))).status, 200);
  assert.equal((await request('/quotes', from('192.0.2.1'))).status, 429);
  assert.equal((await request('/quotes', from('192.0.2.2'))).status, 200);
});

test('a client cannot dodge the limit by faking its address', async (t) => {
  const request = await start(t, { rateLimit: { max: 1 } });
  assert.equal((await request('/quotes', from('192.0.2.1'))).status, 200);
  assert.equal((await request('/quotes', from('192.0.2.2'))).status, 429);
});
