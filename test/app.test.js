// These tests send real HTTP requests to the real server. Don't mock Fastify or
// its plugins: the point is to notice when a dependency update changes behaviour.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { buildApp } from '../src/app.js';

let app;
let url;

beforeEach(async () => {
  app = buildApp();
  url = await app.listen({ host: '127.0.0.1', port: 0 });
});

afterEach(() => app.close());

const post = (body) =>
  fetch(`${url}/quotes`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

test('reports that it is healthy', async () => {
  const response = await fetch(`${url}/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok' });
});

test('adds a quote, then returns it by id and in the list', async () => {
  const created = await post({ text: 'Hello', author: 'Pat' });
  assert.equal(created.status, 201);
  const quote = await created.json();
  assert.deepEqual(quote, { id: 2, text: 'Hello', author: 'Pat' });

  assert.deepEqual(await (await fetch(`${url}/quotes/2`)).json(), quote);
  const list = await (await fetch(`${url}/quotes`)).json();
  assert.equal(list.length, 2);
  assert.deepEqual(list[1], quote);
});

test('returns 404 for a quote or a route that does not exist', async () => {
  assert.equal((await fetch(`${url}/quotes/999`)).status, 404);
  assert.equal((await fetch(`${url}/nope`)).status, 404);
});

test('rejects bad input', async () => {
  assert.equal((await post({ text: 'No author' })).status, 400);
  assert.equal((await post({ text: '', author: 'Pat' })).status, 400);
  assert.equal((await post({ text: 'x'.repeat(501), author: 'Pat' })).status, 400);
  assert.equal((await post('{not json')).status, 400);
  assert.equal((await fetch(`${url}/quotes/abc`)).status, 400);
  assert.equal((await (await fetch(`${url}/quotes`)).json()).length, 1);
});

test('drops fields it does not know', async () => {
  const response = await post({ text: 'Hello', author: 'Pat', id: 77, admin: true });
  assert.deepEqual(await response.json(), { id: 2, text: 'Hello', author: 'Pat' });
});

test('rejects bodies over the size limit', async () => {
  const response = await post({ text: 'x'.repeat(2 * 1024 * 1024), author: 'Pat' });
  assert.equal(response.status, 413);
});

test('sends the security headers from Helmet', async () => {
  const { headers } = await fetch(`${url}/health`);
  assert.match(headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal(headers.get('x-content-type-options'), 'nosniff');
  assert.equal(headers.get('x-frame-options'), 'SAMEORIGIN');
  assert.ok(headers.get('strict-transport-security'));
});
