// Value Map's cap on requests to Checkmarx One (from MZ-01.01.31): a rolling count over 5 minutes, and each new request
// held back while the cap is reached. Every attempt the connection sends is counted, a retry or another page too.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { RequestMeter } from '../src/cxone/request-meter.js';
import { CxClient } from '../src/cxone/client.js';
import { REQUEST_CAP_DEFAULT, ValueMapStore, validCap } from '../src/value-map.js';

/** A clock moved by hand; sleeping moves it on. */
function clock(start = 1_000_000) {
  const c = { t: start, slept: [] };
  c.now = () => c.t;
  c.sleep = async (ms) => {
    c.slept.push(ms);
    c.t += ms;
  };
  return c;
}

test('under the cap a request goes at once; at the cap it waits until the oldest leaves the window', async () => {
  const c = clock();
  const m = new RequestMeter({ cap: () => 3, windowMs: 1000, now: c.now, sleep: c.sleep });
  await m.take();
  c.t += 100;
  await m.take();
  c.t += 100;
  await m.take();
  assert.equal(m.count(), 3);
  assert.deepEqual(c.slept, [], 'nothing waited');
  assert.equal(m.waitFor(), 800, 'the first, sent 200 ms ago, leaves the window in 800 ms');
  await m.take();
  assert.equal(c.slept.reduce((a, b) => a + b, 0), 800);
  assert.equal(m.count(), 3, 'the first left, the fourth came in');
  const s = m.state();
  assert.deepEqual([s.count, s.cap, s.waiting, s.held, s.heldSeconds], [3, 3, 0, 1, 1]);
});

test('a cap of 0 counts without holding anything back', async () => {
  const c = clock();
  const m = new RequestMeter({ cap: () => 0, windowMs: 1000, now: c.now, sleep: c.sleep });
  for (let i = 0; i < 50; i++) await m.take();
  assert.equal(m.count(), 50);
  assert.deepEqual(c.slept, []);
  c.t += 1000;
  assert.equal(m.count(), 0, 'all out of the window');
});

test('requests made together never go over the cap, and a raised cap lets the waiting ones go', async () => {
  let cap = 5;
  const sleeps = [];
  // Real waits, but short: requests waiting look again every second at most, here at once.
  const m = new RequestMeter({ cap: () => cap, windowMs: 60_000, sleep: () => new Promise((r) => sleeps.push(r)) });
  let sent = 0;
  const all = Array.from({ length: 8 }, () => m.take().then(() => (sent += 1)));
  await new Promise((r) => setImmediate(r));
  assert.equal(sent, 5);
  assert.equal(m.state().waiting, 3);
  assert.ok(m.state().waitingSince);
  cap = 7;
  sleeps.splice(0).forEach((r) => r());
  await new Promise((r) => setImmediate(r));
  assert.equal(sent, 7, 'two more went at once, the eighth still waits');
  cap = 0;
  sleeps.splice(0).forEach((r) => r());
  await Promise.all(all);
  assert.equal(sent, 8);
  assert.deepEqual([m.state().waiting, m.state().waitingSince, m.count()], [0, null, 8]);
});

test('the connection counts every attempt it sends, each page and each retry, before sending it', async () => {
  const client = new CxClient({ baseUrl: 'https://eu.ast.checkmarx.net' }, { getToken: async () => 'token', reset() {} });
  const taken = [];
  const sent = [];
  const meter = { take: async () => taken.push(sent.length) };
  const original = globalThis.fetch;
  let failOnce = true;
  globalThis.fetch = async (url) => {
    sent.push(String(url));
    const u = new URL(String(url));
    if (u.pathname === '/api/scans' && failOnce) {
      failOnce = false;
      return new Response('busy', { status: 503, statusText: 'Service Unavailable' });
    }
    const page = Number(u.searchParams.get('offset') ?? 0);
    return Response.json({ results: page < 2 ? [{ id: `a${page}` }, { id: `b${page}` }] : [] });
  };
  try {
    await client.request('/api/scans', { retries: 1, meter });
    assert.equal(sent.length, 2, 'one 503, then the retry');
    const rows = [];
    for await (const row of client.paginate('/api/results/', { itemsKey: 'results', limit: 2, offsetIsPage: true, parallel: 1, meter })) rows.push(row.id);
    assert.deepEqual(rows, ['a0', 'b0', 'a1', 'b1']);
    assert.equal(sent.length, 5, 'three pages');
    assert.deepEqual(taken, [0, 1, 2, 3, 4], 'each attempt counted before it was sent');
    // Without a meter, nothing changes.
    await client.request('/api/scans', { retries: 0 });
    assert.equal(taken.length, 5);
  } finally {
    globalThis.fetch = original;
  }
});

test('the cap is kept with the pause and the speed: 5,000 by default, 0 or 100 to 100,000', () => {
  assert.equal(REQUEST_CAP_DEFAULT, 5000);
  for (const ok of [0, 100, 5000, 100_000, '2500']) assert.equal(validCap(ok), Number(ok), String(ok));
  for (const bad of [-1, 50, 99, 100_001, 1.5, 'abc', '', null, undefined, true, NaN]) assert.equal(validCap(bad), null, String(bad));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'value-map-cap-'));
  const store = new ValueMapStore({ dir });
  assert.equal(store.control.cap, 5000);
  store.setControl({ cap: 1200 }, 'admin@acme.io');
  store.setControl({ cap: 7 }, 'admin@acme.io'); // not a cap one may set: the last one stays
  store.setControl({ paused: true }, 'admin@acme.io');
  store.flush();
  const again = new ValueMapStore({ dir });
  assert.deepEqual([again.control.cap, again.control.paused, again.control.speed], [1200, true, 'full']);
  again.setControl({ cap: 0 }, 'admin@acme.io');
  assert.equal(again.control.cap, 0, 'no cap');
  assert.match(again.readLog(), /"event":"request cap".*"cap":1200/);
});
