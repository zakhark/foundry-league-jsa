// node --test scripts/
const test = require('node:test');
const assert = require('node:assert');
const { getApiKey } = require('./blackbear');

test('getApiKey gives up on a key request that never answers', async (t) => {
  // A server that never replies: the request only ends when it's aborted.
  t.mock.method(globalThis, 'fetch', (url, { signal }) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason));
  }));
  const started = Date.now();
  await assert.rejects(getApiKey('channel', 50), { name: 'TimeoutError' });
  assert.ok(Date.now() - started < 1000);
});

test('getApiKey returns the key from the reply', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ data: { api_key: 'k123' } })));
  assert.strictEqual(await getApiKey('channel'), 'k123');
});

test('getApiKey fails on a reply without a key', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ data: {} })));
  await assert.rejects(getApiKey('channel'), /no key in the reply/);
});
