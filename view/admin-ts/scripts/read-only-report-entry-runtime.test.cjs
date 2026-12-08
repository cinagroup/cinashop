const test = require('node:test');
const assert = require('node:assert/strict');
const { createRuntime, session, menu, all } = require('./helpers/exception-page-runtime.cjs');

const bill = '/admin/supplier/bill/index';
const orderStatistics = '/admin/supplier/orderStatistics/index';
const divisionStatistics = '/admin/agent/statistics';
const entries = [
  { old: bill, path: '/supplier/bills', name: 'supplier-bills', page: '@/pages/supplier/SupplierBills.vue', title: '供应商账单' },
  ...['-1', '0', '1'].map(status => ({ old: bill + '/' + status, path: '/supplier/bills', name: 'supplier-bills', page: '@/pages/supplier/SupplierBills.vue', title: '供应商账单', status })),
  { old: orderStatistics, path: '/supplier/order-statistics', name: 'supplier-order-statistics', page: '@/pages/supplier/SupplierOrderStatistics.vue', title: '供应商订单统计' },
  { old: divisionStatistics, path: '/division/statistics', name: 'division-statistics', page: '@/pages/agent/DivisionStatistics.vue', title: '事业部统计' },
];

function scenario(title, run) {
  test(title, { concurrency: false }, async t => {
    const make = async options => {
      const runtime = await createRuntime(options);
      t.after(() => runtime.finish());
      return runtime;
    };
    await run(make);
  });
}
function visible(r) {
  return all(r.tree, n => n.tag === 'main' && n.props['data-unrelated-page'])
    .map(n => n.props['data-unrelated-page']);
}
function quiet(r) {
  assert.deepEqual(r.events.io, []);
  assert.deepEqual(r.events.storageWrites, []);
  assert.deepEqual(r.events.routerErrors, []);
  assert.deepEqual(r.events.appErrors, []);
}
function verifyDestination(r, entry) {
  const actual = r.router.currentRoute.value;
  const canonical = r.router.resolve(entry.path);
  assert.equal(actual.path, entry.path, entry.old);
  assert.equal(actual.name, entry.name, entry.old);
  assert.equal(actual.fullPath, entry.path + (entry.status === undefined ? '' : '?status=' + entry.status), entry.old);
  assert.deepEqual(actual.query, entry.status === undefined ? {} : { status: entry.status }, entry.old);
  assert.equal(actual.hash, '', entry.old);
  assert.equal(actual.matched.at(-1), canonical.matched.at(-1), entry.old);
  assert.deepEqual(actual.meta, canonical.meta, entry.old);
  assert.equal(r.document.title, entry.title + ' - CinaShop 管理后台', entry.old);
  assert.deepEqual(visible(r), [entry.page], entry.old);
}

for (const entry of entries) {
  scenario('actual Admin cold-entry report redirect preserves ' + entry.old, async make => {
    const r = await make({ path: entry.old, token: 'actor-A', session: session([menu(entry.path)]) });
    verifyDestination(r, entry);
    quiet(r);
  });
}
scenario('actual Admin navigation replaces bill status without stale filters across all report destinations', async make => {
  const r = await make({ path: '/supplier/bills?status=1', token: 'actor-A' });
  for (const entry of [entries[0], entries[2], entries[1], entries[3], entries[4], entries[5], entries[0]]) {
    await r.go(entry.old);
    verifyDestination(r, entry);
  }
  quiet(r);
});
scenario('existing Admin guest guard requires login for all six historical and three canonical destinations', async make => {
  const r = await make({ path: entries[0].old });
  assert.equal(r.router.currentRoute.value.name, 'login');
  for (const path of [...entries.map(entry => entry.old), ...new Set(entries.map(entry => entry.path))]) {
    await r.go(path);
    assert.equal(r.router.currentRoute.value.path, '/login', path);
    assert.equal(r.router.currentRoute.value.name, 'login', path);
  }
  quiet(r);
});
scenario('undocumented report flags and fragments fail closed before entering a report page', async make => {
  const r = await make({ path: '/supplier/bills?status=1', token: 'actor-A' });
  const invalid = [
    ...entries.flatMap(({ old }) => [old + '?', old + '#', old + '?status=1', old + '?status=0&status=1', old + '?unknown=x', old + '#details']),
    bill + '/0?status=0&status=0', bill + '/-1?type=-1', bill + '/1?supplier_id=9',
    orderStatistics + '?supplier_id=9', divisionStatistics + '?time=2026/09/01-2026/09/28',
  ];
  for (const path of invalid) {
    await r.go(path);
    assert.equal(r.router.currentRoute.value.path, '/404', path);
    assert.equal(r.router.currentRoute.value.name, '404', path);
    assert.deepEqual(visible(r), [], path);
  }
  quiet(r);
});
scenario('encoded, case-varied, extra or unsupported old path segments are not additional report routes', async make => {
  const r = await make({ path: '/supplier/bills?status=1', token: 'actor-A' });
  const invalid = [
    ...entries.flatMap(({ old }) => [old + '/', old + '/edit', old.replace('/admin/', '/ADMIN/')]),
    bill + '/2', bill + '/-0', bill + '/01', bill + '/+1', bill + '/1.0',
    bill + '/%31', bill + '/%2D1', bill + '/%200', bill + '//1',
    '/admin/supplier/bill/%69ndex/1', '/admin/supplier/orderstatistics/index',
    '/admin/agent/Statistics', orderStatistics + '/1', divisionStatistics + '/1',
    '/admin/supplier/capital/index', '/admin/supplier/menu/list',
  ];
  for (const path of invalid) {
    await r.go(path);
    assert.equal(r.router.currentRoute.value.name, 'not-found', path);
    assert.equal(r.router.currentRoute.value.path, path, path);
    assert.deepEqual(visible(r), [], path);
  }
  quiet(r);
});
