const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function setup(fetch) {
  let request, expire, cleared = false;
  const context = {
    Headers, Request, Response, AbortController, URL, fetch,
    localStorage: { getItem: () => null },
    setTimeout(fn, ms) { assert.equal(ms, 30000); expire = fn; return 1; },
    clearTimeout() { cleared = true; },
    supabase: { createClient(url, key, options) { request = options.global.fetch; return {}; } },
  };
  vm.runInNewContext(fs.readFileSync('supabase-config.js', 'utf8'), context);
  context.MaslogConfig.getClient();
  return { request, expire: () => expire(), cleared: () => cleared };
}

test('stalled database request aborts and clears its timer', async () => {
  const harness = setup((url, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason));
  }));
  const pending = harness.request('https://example.com');
  harness.expire();
  await assert.rejects(pending, /Check My Bookings/);
  assert.equal(harness.cleared(), true);
});

test('successful database responses preserve data and clear the timer', async () => {
  const harness = setup(async () => new Response('{"id":12}', {
    status: 201, headers: { 'content-type': 'application/json' },
  }));
  const response = await harness.request('https://example.com');
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { id: 12 });
  assert.equal(harness.cleared(), true);
});
