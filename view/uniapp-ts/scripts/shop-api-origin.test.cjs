const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { runtime } = require('./uni-store-runtime.cjs');

for (const [platform, origin, formType] of [
  ['H5', '', 'h5'],
  ['MP-WEIXIN', 'https://api.shop.cinaseek.si', 'routine'],
  ['APP-PLUS', 'https://api.shop.cinaseek.si', 'app'],
]) {
  test(platform + ' requests site configuration from the correct origin', async t => {
    const calls = [];
    const app = runtime({
      platform,
      authenticated: false,
      send(request) {
        calls.push([request.url, request.method, request.header['Form-type']]);
        return { data: { ok: true } };
      },
    });
    t.after(() => app.stop());
    const api = app.load(path.resolve(__dirname, '../src/utils/request.ts'));
    assert.equal(api.API_BASE, origin);
    assert.deepEqual(await api.baseRequest('/site_config', 'GET'), { ok: true });
    assert.deepEqual(calls, [[origin + '/api/site_config', 'GET', formType]]);
  });
}
