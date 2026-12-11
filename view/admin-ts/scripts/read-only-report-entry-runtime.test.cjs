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

// These three separately documented legacy entries carry no filter/fragment
// authority. Keep the operation log distinct from the browser-local log.
const additionalEntries = [
  { old: '/admin/system/maintain/system_log/index', path: '/system/log', name: 'system-log', page: '@/pages/system/LogList.vue', title: '操作日志' },
  { old: '/admin/finance/finance/commission', path: '/finance/commissions', name: 'finance-commissions', page: '@/pages/finance/CommissionRecords.vue', title: '佣金记录' },
  { old: '/admin/finance/user_recharge/index', path: '/finance/recharges', name: 'finance-recharges', page: '@/pages/finance/RechargeOrders.vue', title: '充值订单' },
];

for (const entry of additionalEntries) {
  scenario('actual Admin cold-entry report redirect preserves ' + entry.old, async make => {
    const r = await make({ path: entry.old, token: 'actor-A', session: session([menu(entry.path)]) });
    verifyDestination(r, entry);
    quiet(r);
  });
}

scenario('additional historical report redirects select exactly their canonical routes without retaining previous query or fragment', async make => {
  const r = await make({ path: '/supplier/bills?status=1', token: 'actor-A' });
  for (const entry of [additionalEntries[0], additionalEntries[1], entries[2], additionalEntries[2], additionalEntries[0]]) {
    await r.go(entry.path + '?page=9#old-filter');
    await r.go(entry.old);
    verifyDestination(r, entry);
  }
  quiet(r);
});

scenario('guest guard remains identical for all additional historical and canonical report destinations', async make => {
  for (const entry of additionalEntries) {
    const r = await make({ path: entry.old });
    assert.equal(r.router.currentRoute.value.path, '/login', entry.old);
    assert.equal(r.router.currentRoute.value.name, 'login', entry.old);
    await r.go(entry.path);
    assert.equal(r.router.currentRoute.value.path, '/login', entry.path);
    assert.equal(r.router.currentRoute.value.name, 'login', entry.path);
    quiet(r);
  }
});

scenario('additional legacy entries reject all undocumented query and fragment input before rendering a report', async make => {
  const r = await make({ path: '/supplier/bills?status=1', token: 'actor-A' });
  const invalid = additionalEntries.flatMap(({ old }) => [
    old + '?', old + '#', old + '?page=2', old + '?status=1', old + '?page=1&page=2',
    old + '?keyword=sample', old + '?unknown=x', old + '#details',
  ]);
  for (const path of invalid) {
    await r.go(path);
    assert.equal(r.router.currentRoute.value.path, '/404', path);
    assert.equal(r.router.currentRoute.value.name, '404', path);
    assert.deepEqual(visible(r), [], path);
  }
  quiet(r);
});

scenario('additional legacy entries do not redirect encoded, case-varied, or extra path segments', async make => {
  const r = await make({ path: '/supplier/bills?status=1', token: 'actor-A' });
  const invalid = [
    ...additionalEntries.flatMap(({ old }) => [old + '/', old + '/1', old + '/edit', old.replace('/admin/', '/ADMIN/'), old.replace('/admin/', '/%61dmin/')]),
    '/admin/system/maintain/system_log/%69ndex',
    '/admin/finance/finance/%63ommission',
    '/admin/finance/user_recharge/%69ndex',
    '/admin/system/maintain/system_log/Index',
    '/admin/finance/finance/Commission',
    '/admin/finance/user_recharge/Index',
  ];
  for (const path of invalid) {
    await r.go(path);
    assert.equal(r.router.currentRoute.value.path, path, path);
    assert.equal(r.router.currentRoute.value.name, 'not-found', path);
    assert.deepEqual(visible(r), [], path);
  }
  quiet(r);
});

scenario('legacy operation log and existing browser-local log remain distinct destinations', async make => {
  const r = await make({ path: additionalEntries[0].old, token: 'actor-A' });
  verifyDestination(r, additionalEntries[0]);
  await r.go('/admin/system/log');
  assert.equal(r.router.currentRoute.value.name, 'browser-log');
  assert.deepEqual(visible(r), ['@/pages/system/BrowserLog.vue']);
  await r.go(additionalEntries[0].old);
  verifyDestination(r, additionalEntries[0]);
  quiet(r);
});

// Browser Location.search/hash hide a lone delimiter. On initial HTML5
// history setup the adapter may replace the URL with its normalized path
// before invoking the route redirect. Simulate that exact adapter input
// sequence around the actual router module (history itself is a memory port).
const { moduleLoader } = require('./helpers/exception-page-runtime.cjs');
test('cold browser delimiter loss fails closed for all nine reviewed entries and does not poison a subsequent clean entry', { concurrency: false }, async () => {
  for (const entry of [...entries, ...additionalEntries]) {
    for (const delimiter of ['?', '#']) {
      const window = new EventTarget();
      window.location = new URL(entry.old + delimiter, 'https://admin.invalid');
      const writes = [];
      const localStorage = {
        getItem: key => key === 'admin_token' ? 'actor-A' : null,
        setItem: (...args) => writes.push(args),
        removeItem: (...args) => writes.push(args),
      };
      window.localStorage = localStorage;
      const noIO = () => { throw Error('Unexpected request during Admin route resolution'); };
      const modules = moduleLoader({ window, document: { title: '' }, localStorage, StorageEvent: Event, fetch: noIO });
      const normalized = window.location.pathname + window.location.search + window.location.hash;
      assert.equal(normalized, entry.old, entry.old + delimiter);
      const router = modules.load('router/index.ts').default;
      try {
        // createWebHistory's initial state setup can erase the bare delimiter
        // before navigation, even when the original browser href had it.
        window.location = new URL(normalized, window.location.href);
        await router.push(normalized);
        assert.equal(router.currentRoute.value.path, '/404', entry.old + delimiter);
        assert.equal(router.currentRoute.value.name, '404', entry.old + delimiter);
        assert.equal(modules.lazy.has(entry.page), false, entry.old + delimiter);
        window.location = new URL('/404', window.location.href);
        await router.push(entry.old);
        assert.equal(router.currentRoute.value.path, entry.path, entry.old);
        assert.equal(router.currentRoute.value.name, entry.name, entry.old);
        assert.deepEqual(router.currentRoute.value.query, entry.status === undefined ? {} : { status: entry.status });
        // Existing-state history entries can keep the raw delimiter until
        // the redirect. This independently exercises the live location.
        window.location = new URL(entry.old + delimiter, window.location.href);
        await router.push(normalized);
        assert.equal(router.currentRoute.value.path, '/404', entry.old + delimiter);
        assert.equal(router.currentRoute.value.name, '404', entry.old + delimiter);
        assert.deepEqual(writes, []);
      } finally {
        router.options.history.destroy();
      }
    }
  }
});

// The city-delivery record menu is an independent, documented read surface.
// The existing city-delivery settings alias is not part of this redirect.
const cityRecordEntry = {
  old: '/admin/setting/city/delivery/record', path: '/setting/city-delivery-records',
  name: 'city-delivery-records', page: '@/pages/setting/CityDeliveryRecords.vue', title: '同城配送记录',
};
scenario('actual Admin cold-entry city-delivery record redirect selects the independent canonical page', async make => {
  const entry = cityRecordEntry;
  const r = await make({ path: entry.old, token: 'actor-A', session: session([menu(entry.path)]) });
  verifyDestination(r, entry);
  const registrations = r.router.getRoutes().filter(route => route.path === entry.old);
  assert.equal(registrations.length, 1);
  assert.equal(registrations[0].aliasOf, undefined);
  quiet(r);
});
scenario('actual Admin city-delivery record redirect removes prior filters but keeps the established settings entry distinct', async make => {
  const entry = cityRecordEntry;
  const r = await make({ path: entry.path + '?page=9#old-filter', token: 'actor-A' });
  await r.go(entry.old);
  verifyDestination(r, entry);
  await r.go('/admin/setting/city/delivery/setting');
  assert.equal(r.router.currentRoute.value.name, 'city-delivery-settings');
  assert.deepEqual(visible(r), ['@/pages/setting/CityDeliverySettings.vue']);
  await r.go(entry.old);
  verifyDestination(r, entry);
  quiet(r);
});
scenario('existing Admin guest guard remains identical for legacy and canonical city-delivery record destinations', async make => {
  const entry = cityRecordEntry;
  const r = await make({ path: entry.old });
  assert.equal(r.router.currentRoute.value.name, 'login');
  for (const path of [entry.old, entry.path]) {
    await r.go(path);
    assert.equal(r.router.currentRoute.value.path, '/login', path);
    assert.equal(r.router.currentRoute.value.name, 'login', path);
  }
  quiet(r);
});
scenario('city-delivery record legacy query and fragment selectors fail closed before rendering the read page', async make => {
  const entry = cityRecordEntry;
  const r = await make({ path: '/404', token: 'actor-A' });
  for (const suffix of ['?', '#', '?#', '?page=2', '?page=1&page=2', '?store_id=3',
    '?time=2026/10/01-2026/10/02', '?unknown=x', '#details']) {
    const path = entry.old + suffix;
    await r.go(path);
    assert.equal(r.router.currentRoute.value.fullPath, '/404', path);
    assert.equal(r.router.currentRoute.value.name, '404', path);
    assert.deepEqual(visible(r), [], path);
  }
  assert.equal(r.modules.lazy.has(entry.page), false);
  quiet(r);
});
scenario('city-delivery record legacy entry admits no additional or noncanonical old path segments', async make => {
  const entry = cityRecordEntry;
  const r = await make({ path: '/404', token: 'actor-A' });
  for (const path of [entry.old + '/', entry.old + '/1', entry.old + '/edit',
    entry.old.replace('/admin/', '/ADMIN/'), entry.old.replace('/admin/', '/%61dmin/'),
    '/admin/setting/city/delivery/%72ecord', '/admin/setting/city/delivery/Record',
    '/admin/setting/city/delivery//record', '/admin/setting/city/delivery/record%2f']) {
    // Distinct raw paths can decode to the same catch-all params in Vue
    // Router; begin each actual navigation from a different route.
    await r.go('/404');
    await r.go(path);
    assert.equal(r.router.currentRoute.value.path, path, path);
    assert.equal(r.router.currentRoute.value.name, 'not-found', path);
    assert.deepEqual(visible(r), [], path);
  }
  assert.equal(r.modules.lazy.has(entry.page), false);
  quiet(r);
});
test('city-delivery record cold browser delimiter loss fails closed and permits a later clean retry', { concurrency: false }, async () => {
  const entry = cityRecordEntry;
  for (const delimiter of ['?', '#', '?#']) {
    const window = new EventTarget();
    window.location = new URL(entry.old + delimiter, 'https://admin.invalid');
    const writes = [];
    const localStorage = {
      getItem: key => key === 'admin_token' ? 'actor-A' : null,
      setItem: (...args) => writes.push(args),
      removeItem: (...args) => writes.push(args),
    };
    window.localStorage = localStorage;
    const noIO = () => { throw Error('Unexpected request during Admin route resolution'); };
    const modules = moduleLoader({ window, document: { title: '' }, localStorage, StorageEvent: Event, fetch: noIO });
    const normalized = window.location.pathname + window.location.search + window.location.hash;
    assert.equal(normalized, entry.old, entry.old + delimiter);
    const router = modules.load('router/index.ts').default;
    try {
      // Missing history.state may normalize away bare markers at startup.
      window.location = new URL(normalized, window.location.href);
      await router.push(normalized);
      assert.equal(router.currentRoute.value.path, '/404', entry.old + delimiter);
      assert.equal(router.currentRoute.value.name, '404', entry.old + delimiter);
      assert.equal(modules.lazy.has(entry.page), false);
      window.location = new URL('/404', window.location.href);
      await router.push(entry.old);
      assert.equal(router.currentRoute.value.fullPath, entry.path);
      assert.equal(router.currentRoute.value.name, entry.name);
      assert.deepEqual(router.currentRoute.value.query, {});
      assert.equal(router.currentRoute.value.hash, '');
      // Initial state has been consumed; live existing-state URL is separate.
      window.location = new URL(entry.old + delimiter, window.location.href);
      await router.push(normalized);
      assert.equal(router.currentRoute.value.path, '/404', entry.old + delimiter);
      assert.equal(router.currentRoute.value.name, '404', entry.old + delimiter);
      assert.deepEqual(writes, []);
    } finally {
      router.options.history.destroy();
    }
  }
});
