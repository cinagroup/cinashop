'use strict';

// Run with node --test. CINASHOP_DEPENDENCY_FIXTURE may point at an isolated
// npm fixture for bounded validation; without it, use the real package roots.
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createRequire } = require('node:module');
const path = require('node:path');
const test = require('node:test');

const fixture = process.env.CINASHOP_DEPENDENCY_FIXTURE;
const uni = createRequire(fixture ? path.join(fixture, 'package.json') : path.resolve(__dirname, '../../../view/uniapp-ts/package.json'));
const worker = createRequire(fixture ? path.join(fixture, 'package.json') : path.resolve(__dirname, '../../package.json'));
const jsdomRequire = createRequire(uni.resolve('jsdom'));
const miniflareRequire = createRequire(worker.resolve('miniflare'));
const ws7 = jsdomRequire('ws');
const ws8 = miniflareRequire('ws');

test('actual parent resolution selects the approved patched packages', () => {
  assert.equal(uni('terser/package.json').version, '5.51.3');
  assert.equal(jsdomRequire('ws/package.json').version, '7.5.14');
  assert.equal(miniflareRequire('ws/package.json').version, '8.23.0');
});

test('Terser respects source-map content opt-out and opt-in', async () => {
  const { minify } = uni('terser');
  const inputMap = JSON.stringify({ version: 3, sources: ['original.js'], names: [], mappings: 'AAAA', sourcesContent: ['synthetic-original-source'] });
  const input = { 'input.js': 'console.log(42);' };
  const hidden = await minify(input, { sourceMap: { content: inputMap, includeSources: false } });
  const published = await minify(input, { sourceMap: { content: inputMap, includeSources: true } });
  assert.ok(hidden.code.includes('console.log'));
  assert.ok(!JSON.stringify(JSON.parse(hidden.map)).includes('synthetic-original-source'));
  assert.ok(JSON.stringify(JSON.parse(published.map)).includes('synthetic-original-source'));
});

for (const [name, WS] of [['jsdom ws 7', ws7], ['miniflare ws 8', ws8]]) {
  test(`${name} exchanges a finite ping/pong`, { timeout: 5000 }, async () => {
    const server = new WS.Server({ host: '127.0.0.1', port: 0 });
    await once(server, 'listening');
    const client = new WS(`ws://127.0.0.1:${server.address().port}`);
    try {
      await once(client, 'open');
      const response = once(client, 'pong');
      client.ping('ok');
      assert.equal((await response)[0].toString(), 'ok');
    } finally {
      client.terminate();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  test(`${name} closes after bounded pending automatic pongs`, { timeout: 5000 }, async () => {
    const server = new WS.Server({ host: '127.0.0.1', port: 0, maxPendingAutoPongs: 1 });
    server.on('connection', (socket) => {
      // Model a blocked write without allocating buffers or flooding the peer.
      socket.pong = () => {};
    });
    await once(server, 'listening');
    const client = new WS(`ws://127.0.0.1:${server.address().port}`);
    try {
      await once(client, 'open');
      const closed = once(client, 'close');
      client.ping('a');
      client.ping('b');
      await closed;
      assert.equal(client.readyState, WS.CLOSED);
    } finally {
      client.terminate();
      await new Promise((resolve) => server.close(resolve));
    }
  });
}
