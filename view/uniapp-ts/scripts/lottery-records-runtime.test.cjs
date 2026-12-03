const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { runtime, tick, deferred } = require('./uni-store-runtime.cjs');
const component = 'pages/activity/lotteryRecords.vue';
const row = (id, uid = 11) => ({ id, uid, type: 6, is_receive: 0, receive_time: '' });
const fullPage = () => Array.from({ length: 20 }, (_, i) => row(50 - i));

test('registered lottery history requests all pages, retries the same failed page and deduplicates shifted rows', async () => {
  const middle = deferred();
  let attempts = 0;
  const r = runtime({ component, platform: 'H5', send: call => {
    assert.equal(call.url, '/api/v2/lottery/record');
    assert.equal(call.header['Authori-zation'], 'Bearer synthetic-local-token');
    assert.equal(call.data.limit, 20);
    if (call.data.page === 1) return { data: fullPage() };
    assert.equal(call.data.page, 2);
    return ++attempts === 1 ? middle.promise : { data: [row(31), row(30)] };
  } });
  try {
    assert.ok(r.load(path.join(__dirname, '../src/pages.json')).default.pages.some(p => p.path + '.vue' === component));
    await r.start();
    const page = r.checkout;
    assert.equal(page.records.value.length, 20);
    const pending = r.hooks.onReachBottom();
    r.hooks.onReachBottom();
    await tick();
    assert.equal(attempts, 1);
    middle.resolve({ transport: 'offline' });
    await pending;
    assert.ok(page.error.value);
    assert.equal(page.records.value.length, 20);
    await r.hooks.onReachBottom();
    await r.hooks.onReachBottom();
    assert.deepEqual(r.calls.map(c => c.data.page), [1, 2, 2]);
    assert.deepEqual(page.records.value.map(r => r.id), [...fullPage().map(r => r.id), 30]);
    assert.equal(page.finished.value, true);
  } finally { r.stop(); }
});

test('refresh supersedes a slow second page, even when its response contains another owner', async () => {
  const stale = deferred();
  let first = true;
  const r = runtime({ component, platform: 'H5', send: call => {
    if (call.data.page === 2) return stale.promise;
    if (first) { first = false; return { data: fullPage() }; }
    return { data: [row(12)] };
  } });
  try {
    await r.start();
    const previous = r.hooks.onReachBottom();
    await r.hooks.onPullDownRefresh();
    stale.resolve({ data: [row(4, 33)] });
    await previous;
    assert.deepEqual(r.checkout.records.value.map(r => r.id), [12]);
    assert.equal(r.checkout.error.value, '');
    assert.equal(r.checkout.finished.value, true);
  } finally { r.stop(); }
});

test('account changes clear private records and claim data and suppress a late duplicate submission', async () => {
  const claim = deferred();
  const r = runtime({ component, platform: 'H5', send: call => {
    if (call.url.endsWith('/receive')) return claim.promise;
    return { data: call.header['Authori-zation'] === 'Bearer second' ? [row(2, 22)] : [row(1)] };
  } });
  try {
    await r.start();
    const page = r.checkout;
    page.openClaim(page.records.value[0]);
    Object.assign(page.claim, { name: '测试', phone: '13800000000', address: '测试地址' });
    const pending = page.submit();
    await page.submit();
    r.auth.setLogin('second', 22);
    assert.equal(page.claimRecord.value, null);
    assert.equal(page.claim.address, '');
    assert.deepEqual(page.records.value, []);
    await tick();
    claim.resolve({ data: null }); await pending;
    assert.deepEqual(page.records.value.map(r => r.id), [2]);
    assert.deepEqual(r.calls.map(c => c.url), ['/api/v2/lottery/record', '/api/v2/lottery/receive', '/api/v2/lottery/record']);
    assert.deepEqual(r.toasts, []);
    r.hooks.onHide(); assert.deepEqual(page.records.value, []);
  } finally { r.stop(); }
});

test('foreign rows are rejected as a batch and a guest never queries the member endpoint', async () => {
  const r = runtime({ component, platform: 'H5', authenticated: false,
    send: () => ({ data: [row(4, 22), row(6, 33)] }) });
  try {
    await r.start({ uid: 22 });
    assert.deepEqual(r.calls, []);
    r.auth.setLogin('authorized', 22);
    await tick();
    assert.deepEqual(r.checkout.records.value, []);
    assert.match(r.checkout.error.value, /中奖记录数据异常/);
  } finally { r.stop(); }
});
