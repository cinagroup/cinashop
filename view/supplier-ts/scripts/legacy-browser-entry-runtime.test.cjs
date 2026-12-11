/* Exercise the actual Supplier router and Pinia permission store, using memory
 * history, isolated synthetic session storage and page-import sentinels. This
 * is a routing test: no application page, HTTP or production session is run. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const ts = require('typescript');
const vue = require('vue');
const pinia = require('pinia');
const vueRouter = require('vue-router');

const src = resolve(__dirname, '../src');
const entries = [
  ['/supplier/login', '/login', undefined, 'Login.vue'],
  ['/supplier/home/index', '/dashboard', 'supplier.dashboard.view', 'Dashboard.vue'],
  ['/supplier/order/list', '/orders', 'supplier.order.view', 'Orders.vue'],
  ['/supplier/order/refund', '/refunds', 'supplier.refund.view', 'Refunds.vue'],
  ['/supplier/capital/index', '/finance', 'supplier.finance.view', 'Finance.vue'],
  ['/supplier/finance/set', '/finance/accounts', 'supplier.finance.view', 'FinanceAccounts.vue'],
  ['/supplier/product/index', '/products', 'supplier.product.view', 'Products.vue'],
  ['/supplier/product/product_attr', '/product-specifications', 'supplier.product.view', 'ProductSpecifications.vue'],
  ['/supplier/product/product_reply', '/product-reviews', 'supplier.product.view', 'ProductReviews.vue'],
  ['/supplier/product/shipping_template', '/shipping-templates', 'supplier.shipping.view', 'ShippingTemplates.vue'],
  ['/supplier/setting/merchant', '/profile', 'supplier.profile.view', 'Profile.vue'],
  ['/supplier/setting/managers', '/administrators', 'supplier.admin.view', 'Administrators.vue'],
  ['/supplier/setting/document', '/printers', 'supplier.print.view', 'Printers.vue'],
];

const compile = file => ts.transpileModule(readFileSync(resolve(src, file), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  fileName: file,
}).outputText;
const source = Object.fromEntries(['router.ts', 'stores/auth.ts', 'utils/supplierSession.ts'].map(file => [file, compile(file)]));

function createRuntime(t, { token = '', permissions = [], previewMode = false, browserLocation, normalizeInitialHistory = false } = {}) {
  const previousWindow = global.window;
  const previousStorage = global.localStorage;
  const values = new Map([
    ['supplier-token', token],
    ['supplier-user', JSON.stringify({ id: 7, supplier_id: 20 })],
    ['supplier-permissions', JSON.stringify(permissions)],
  ]);
  const io = [], writes = [], imported = new Set();
  global.window = new EventTarget();
  if (browserLocation) global.window.location = new URL(browserLocation, 'https://supplier.invalid');
  global.localStorage = {
    getItem: key => values.get(key) ?? null,
    setItem(key, value) { writes.push(key); values.set(key, String(value)); },
    removeItem(key) { writes.push(key); values.delete(key); },
  };
  const store = pinia.createPinia();
  pinia.setActivePinia(store);
  const loaded = new Map();
  const pages = new Map();
  function mockRequire(id) {
    if (id === 'vue') return vue;
    if (id === 'pinia') return pinia;
    if (id === 'vue-router') return { ...vueRouter, createWebHistory: () => {
      // Simulate createWebHistory's initial history.replaceState with missing
      // history.state: its normalized pathname+search+hash omits bare delimiters.
      if (normalizeInitialHistory && window.location) {
        const { pathname, search, hash, href } = window.location;
        window.location = new URL(pathname + search + hash, href);
      }
      return vueRouter.createMemoryHistory();
    } };
    if (id === '@/stores/auth') return load('stores/auth.ts');
    if (id === '@/utils/supplierSession') return load('utils/supplierSession.ts');
    if (id === '@/api/supplier') return {
      previewMode, login: (...args) => { io.push(['login', args]); throw new Error('Unexpected login'); },
      logout: (...args) => { io.push(['logout', args]); throw new Error('Unexpected logout'); },
    };
    if (id.endsWith('.vue') && id.startsWith('@/')) {
      imported.add(id);
      if (!pages.has(id)) pages.set(id, { __esModule: true, default: { name: id, render: () => null } });
      return pages.get(id);
    }
    throw new Error('Unexpected Supplier router dependency ' + id);
  }
  function load(file) {
    if (loaded.has(file)) return loaded.get(file);
    const exports = {};
    loaded.set(file, exports);
    new Function('require', 'exports', source[file])(mockRequire, exports);
    return exports;
  }
  t.after(() => {
    pinia.disposePinia(store);
    if (previousWindow === undefined) delete global.window; else global.window = previousWindow;
    if (previousStorage === undefined) delete global.localStorage; else global.localStorage = previousStorage;
    assert.deepEqual(io, []);
    assert.deepEqual(writes, []);
  });
  const router = load('router.ts').default;
  return {
    router, imported,
    go: async path => {
      await router.push(path);
      return router.currentRoute.value;
    },
  };
}

for (const [legacy, canonical, permission, page] of entries) {
  test('actual Supplier cold entry ' + legacy, { concurrency: false }, async t => {
    const r = createRuntime(t, { token: 'synthetic', permissions: permission ? [permission] : [] });
    const actual = await r.go(legacy);
    const expected = r.router.resolve(canonical);
    assert.equal(actual.fullPath, canonical);
    assert.deepEqual(actual.query, {});
    assert.equal(actual.hash, '');
    assert.equal(actual.matched.at(-1), expected.matched.at(-1));
    assert.equal(actual.meta.permission, permission);
    assert.equal(actual.redirectedFrom.path, legacy);
    assert.ok(r.imported.has('@/pages/' + page));
    assert.equal(r.router.getRoutes().filter(record => record.path === legacy).length, 1);
  });
}

test('actual Supplier guest guard targets canonical pages and does not preserve unresolved selectors', { concurrency: false }, async t => {
  const r = createRuntime(t);
  for (const [legacy, canonical, permission] of entries) {
    const actual = await r.go(legacy);
    assert.equal(actual.path, '/login', legacy);
    assert.deepEqual(actual.query, permission ? { redirect: canonical } : {}, legacy);
    assert.equal(actual.hash, '', legacy);
  }
});

test('actual Supplier role guard remains equivalent to canonical navigation', { concurrency: false }, async t => {
  const r = createRuntime(t, { token: 'synthetic', permissions: ['supplier.dashboard.view'] });
  for (const [legacy, canonical, permission] of entries) {
    if (!permission || permission === 'supplier.dashboard.view') continue;
    assert.equal((await r.go(legacy)).path, '/dashboard', legacy);
    assert.equal((await r.go(canonical)).path, '/dashboard', canonical);
  }
  assert.deepEqual([...r.imported].filter(id => id.startsWith('@/pages/') && !['@/pages/Login.vue','@/pages/Dashboard.vue'].includes(id)), []);
});

test('actual Supplier account without view permissions cannot enter any protected legacy destination', { concurrency: false }, async t => {
  const r = createRuntime(t, { token: 'synthetic' });
  for (const [legacy, , permission] of entries) {
    if (permission) assert.equal((await r.go(legacy)).path, '/login', legacy);
  }
});

const malformedSelectors = ['?', '#', '?preview=1', '?id=1', '?type=0', '?supplier_id=9', '?id=1&id=2', '#details'];
test('exact Supplier historical paths carrying undocumented queries or fragments fail closed', { concurrency: false }, async t => {
  const r = createRuntime(t, { token: 'synthetic', permissions: entries.flatMap(([, , permission]) => permission || []) });
  for (const [legacy] of entries) {
    for (const suffix of malformedSelectors) {
      const actual = await r.go(legacy + suffix);
      assert.equal(actual.path, '/404', legacy + suffix);
      assert.deepEqual(actual.query, {});
      assert.equal(actual.hash, '');
      assert.equal(actual.meta.notFound, true, legacy + suffix);
    }
  }
  assert.deepEqual([...r.imported].filter(id => id.startsWith('@/pages/') && !['@/pages/Login.vue', '@/pages/NotFound.vue'].includes(id)), []);
});

test('case, escapes, extra segments and unsupported Supplier selectors are not silently redirected', { concurrency: false }, async t => {
  const r = createRuntime(t, { token: 'synthetic', permissions: entries.flatMap(([, , permission]) => permission || []) });
  const invalid = [
    ...entries.flatMap(([legacy]) => [legacy + '/', legacy + '/edit', legacy.replace('/supplier/', '/SUPPLIER/'), legacy.replace('/supplier/', '/%73upplier/')]),
    '/supplier//product/index',
    '/supplier/./product/index',
    '/supplier/product//index',
    '/%2Fsupplier/product/index',
    '/supplier/product/%69ndex',
    '/supplier/product/index%2f',
    '/supplier/product/INDEX',
    '/supplier/product/edit_product/1',
    '/supplier/bill/index/1',
    '/supplier/order/distribution?ids=1',
    '/supplier/setting/document/content',
    '/supplier',
    '/SUPPLIER',
    '/supplier%2forder/list',
    '/%252fsupplier/product/index',
    '/%2573upplier/product/index',
    '/supplier%xx/product/index',
    '/supplier%2fproduct/index?preview=1#foo',
  ];
  for (const path of invalid) {
    const actual = await r.go(path);
    assert.equal(actual.meta.notFound, true, path);
    assert.equal(actual.fullPath, '/404', path);
    assert.deepEqual(actual.query, {}, path);
    assert.equal(actual.hash, '', path);
  }
  assert.deepEqual([...r.imported].filter(id => id.startsWith('@/pages/') && !['@/pages/Login.vue', '@/pages/NotFound.vue'].includes(id)), []);
});

test('malformed Supplier legacy paths stay on the no-data not-found route for guests and in preview mode', { concurrency: false }, async t => {
  for (const previewMode of [false, true]) {
    // Each isolated runtime must be disposed before reusing global browser stubs.
    await t.test(String(previewMode), { concurrency: false }, async sub => {
      const r = createRuntime(sub, { previewMode });
      for (const path of ['/supplier/order/list?', '/supplier/order/list#', '/supplier/order/list/', '/supplier/order/list?preview=1']) {
        assert.equal((await r.go(path)).meta.notFound, true, path);
      }
      assert.deepEqual([...r.imported].filter(id => id.startsWith('@/pages/') && !['@/pages/Login.vue', '@/pages/NotFound.vue'].includes(id)), []);
    });
  }
});

test('existing canonical product review and order routes keep their documented behavior', { concurrency: false }, async t => {
  const r = createRuntime(t, { token: 'synthetic', permissions: ['supplier.product.view', 'supplier.order.view'] });
  const review = await r.go('/product-reviews?product_id=71');
  assert.equal(review.path, '/product-reviews');
  assert.deepEqual(review.query, { product_id: '71' });
  assert.equal(review.meta.permission, 'supplier.product.view');
  const picking = await r.go('/orders/picking-sheet?ids=71,72');
  assert.equal(picking.path, '/orders/picking-sheet');
  assert.deepEqual(picking.query, { ids: '71,72' });
  assert.equal(picking.meta.permission, 'supplier.order.view');
});

test('cold browser locations with bare query or hash delimiters cannot enter an exact legacy page', { concurrency: false }, async t => {
  // createWebHistory composes pathname+search+hash; browser URL.search/hash
  // are empty for bare delimiters. The original browser href still has them.
  for (const suffix of ['?', '#', '?#']) {
    await t.test(suffix, { concurrency: false }, async sub => {
      const legacy = '/supplier/order/list';
      const r = createRuntime(sub, { token: 'synthetic', permissions: ['supplier.order.view'], browserLocation: legacy + suffix });
      const location = window.location;
      assert.ok(location.href.endsWith(suffix));
      assert.equal(location.pathname + location.search + location.hash, legacy);
      const actual = await r.go(location.pathname + location.search + location.hash);
      assert.equal(actual.path, '/404');
      assert.equal(actual.meta.notFound, true);
      assert.ok(!r.imported.has('@/pages/Orders.vue'));
    });
  }
});

test('unrelated unknown URLs retain the original dashboard fallback and guard', { concurrency: false }, async t => {
  await t.test('authenticated', { concurrency: false }, async sub => {
    const r = createRuntime(sub, { token: 'synthetic', permissions: ['supplier.dashboard.view'] });
    for (const [old, fallback] of [
      ['/this/is/not/a/page', '/dashboard'],
      ['/suppliers/order/list', '/dashboard'],
      ['/product/not-a-page', '/dashboard'],
      ['/supplierx/order/list', '/dashboard'],
      ['/unrelated?still=1#keep', '/dashboard?still=1#keep'],
    ]) {
      const actual = await r.go(old);
      assert.equal(actual.fullPath, fallback, old);
      assert.equal(actual.meta.permission, 'supplier.dashboard.view', old);
      assert.equal(actual.meta.notFound, undefined, old);
    }
  });
  await t.test('guest', { concurrency: false }, async sub => {
    const r = createRuntime(sub);
    const actual = await r.go('/this/is/not/a/page');
    assert.equal(actual.path, '/login');
    assert.deepEqual(actual.query, { redirect: '/dashboard' });
  });
});

test('only the thirteen reviewed static Supplier browser paths are registered', { concurrency: false }, t => {
  const r = createRuntime(t);
  const actual = r.router.getRoutes().filter(record => record.path.startsWith('/supplier/')).map(record => record.path).sort();
  assert.deepEqual(actual, entries.map(([legacy]) => legacy).sort());
});

test('initial web history replacement cannot erase a legacy delimiter or poison a subsequent clean entry', { concurrency: false }, async t => {
  for (const [legacy, canonical, permission, page] of entries) {
    await t.test(legacy, { concurrency: false }, async group => {
      for (const delimiter of ['?', '#', '?#']) {
        await group.test(delimiter, { concurrency: false }, async sub => {
          const raw = new URL(legacy + delimiter, 'https://supplier.invalid');
          const normalized = raw.pathname + raw.search + raw.hash;
          assert.equal(normalized, legacy);
          assert.ok(raw.href.endsWith(delimiter));
          const r = createRuntime(sub, {
            token: 'synthetic', permissions: permission ? [permission] : [],
            browserLocation: raw.href, normalizeInitialHistory: true,
          });
          assert.equal(window.location.href, new URL(legacy, raw.href).href);
          const invalid = await r.go(normalized);
          assert.equal(invalid.fullPath, '/404');
          assert.equal(invalid.meta.notFound, true);
          if (page !== 'Login.vue') assert.ok(!r.imported.has('@/pages/' + page));
          // This does not re-use the first entry's rejected browser location.
          window.location = new URL('/404', raw.href);
          const accepted = await r.go(legacy);
          assert.equal(accepted.path, canonical);
          assert.equal(accepted.meta.permission, permission);
          assert.deepEqual(accepted.query, {});
          assert.equal(accepted.hash, '');
          // Existing history state can preserve a bare delimiter in the live
          // browser. After consuming the initial snapshot this is independent.
          window.location = new URL(legacy + delimiter, raw.href);
          const liveInvalid = await r.go(normalized);
          assert.equal(liveInvalid.fullPath, '/404');
          assert.equal(liveInvalid.meta.notFound, true);
        });
      }
    });
  }
});

test('an initial delimiter snapshot is discarded when a different first navigation occurs', { concurrency: false }, async t => {
  const r = createRuntime(t, {
    token: 'synthetic', permissions: ['supplier.order.view', 'supplier.product.view'],
    browserLocation: '/supplier/order/list?', normalizeInitialHistory: true,
  });
  window.location = new URL('/products', window.location.href);
  assert.equal((await r.go('/products')).path, '/products');
  assert.equal((await r.go('/supplier/order/list')).path, '/orders');
});

test('an initial unrelated URL with a bare delimiter keeps the existing dashboard fallback', { concurrency: false }, async t => {
  const r = createRuntime(t, {
    token: 'synthetic', permissions: ['supplier.dashboard.view'],
    browserLocation: '/unrelated?', normalizeInitialHistory: true,
  });
  const actual = await r.go(window.location.pathname);
  assert.equal(actual.fullPath, '/dashboard');
  assert.equal(actual.meta.permission, 'supplier.dashboard.view');
});
