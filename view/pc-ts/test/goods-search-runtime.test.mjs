import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer, transformWithEsbuild } from 'vite';
import { parse, compileScript } from '@vue/compiler-sfc';
import { createRenderer, defineComponent, h, markRaw, nextTick } from 'vue';
import { createRouter, createMemoryHistory, RouterView } from 'vue-router';

const root = fileURLToPath(new URL('../', import.meta.url)).replace(/\/$/, '');
const descriptors = new Map();
const storage = () => {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, String(value)), removeItem: key => values.delete(key) };
};
let server, api, auth, Search;
before(async () => {
  for (const [key, value] of Object.entries({ sessionStorage: storage(), localStorage: storage(),
    window: { location: { pathname: '/search', search: '', hash: '', replace() {} } } })) {
    descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  server = await createServer({ root, configFile: false, envFile: false, logLevel: 'error',
    resolve: { alias: { '@': root + '/src' } }, optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false, watch: null },
    plugins: [{ name: 'actual-pc-search-template', async load(id) {
      if (!id.startsWith(root) || !id.endsWith('.vue')) return;
      const { descriptor, errors } = parse(await readFile(id, 'utf8'), { filename: id });
      assert.deepEqual(errors, []);
      const source = compileScript(descriptor, { id: 'actual-pc-search', inlineTemplate: true }).content;
      return (await transformWithEsbuild(source, id, { loader: 'ts' })).code;
    } }] });
  api = (await server.ssrLoadModule('/src/utils/request.ts')).default;
  auth = await server.ssrLoadModule('/src/utils/auth.ts');
  Search = (await server.ssrLoadModule('/src/pages/goods/GoodsSearch.vue')).default;
});
after(async () => {
  await server?.close();
  for (const [key, desc] of descriptors) {
    if (desc) Object.defineProperty(globalThis, key, desc); else delete globalThis[key];
  }
});

const node = (tag, value = '') => markRaw({ tag, text: value, props: {}, children: [], parent: null });
const renderer = createRenderer({
  createElement: tag => node(tag), createText: value => node('#text', value), createComment: value => node('#comment', value),
  insert(child, parent, anchor = null) {
    if (child.parent) child.parent.children = child.parent.children.filter(item => item !== child);
    child.parent = parent; const index = anchor ? parent.children.indexOf(anchor) : -1;
    parent.children.splice(index < 0 ? parent.children.length : index, 0, child);
  },
  remove(child) { if (child.parent) child.parent.children = child.parent.children.filter(item => item !== child); child.parent = null; },
  parentNode: child => child?.parent, nextSibling: child => child?.parent?.children[child.parent.children.indexOf(child) + 1] ?? null,
  patchProp(el, key, _old, value) { el.props[key] = value; }, setText(el, value) { el.text = value; },
  setElementText(el, value) { el.text = value; el.children = []; }
});
const all = el => [el, ...el.children.flatMap(all)];
const words = el => all(el).map(row => row.text).join(' ');
const hasClass = (el, name) => String(el.props.class ?? '').split(/\s+/).includes(name);
const flush = async () => { for (let i = 0; i < 15; i++) { await nextTick(); await new Promise(setImmediate); } };
const gate = () => { let resolve; const promise = new Promise(yes => { resolve = yes; }); return { promise, resolve }; };
const item = (id, name) => ({ id, store_name: name, image: '/fixture/product.svg', price: '12.30', sales: 1, stock: 2 });
const page = (list, count = list.length) => ({ status: 200, msg: 'ok', data: { list, count } });
const failure = { status: 400, msg: 'fixture unavailable', data: null };
const hotwords = { status: 200, msg: 'ok', data: [{ keyword: 'hot word' }] };
const synthetic = (word, index = 1) => page([item(index, word || 'blank browse')]);
const requestPage = (c, query = c.params.keyword) => synthetic(query, c.params.page);
async function mount(path = '/search', answer = () => undefined) {
  auth.setAuth('synthetic-search-a', 11);
  const calls = [], warnings = [], errors = [];
  api.defaults.adapter = async config => {
    const record = { method: config.method, url: config.url, params: { ...config.params },
      token: config.headers.get('Authori-zation') ?? '' };
    calls.push(record);
    const custom = await answer(record);
    const data = custom ?? (record.url === '/products' ? requestPage(record) : record.url === '/search/hot_keyword'
      ? hotwords : (() => { throw Error('unexpected ' + record.url); })());
    return { data, status: 200, statusText: 'fixture', headers: {}, config };
  };
  const Blank = defineComponent({ render: () => h('p', {}, 'other route') });
  const router = createRouter({ history: createMemoryHistory(), routes: [
    { path: '/search', component: Search }, { path: '/goods/:id', component: Blank }, { path: '/away', component: Blank }
  ] });
  const tree = node('root'), app = renderer.createApp({ render: () => h(RouterView) });
  app.component('ElEmpty', defineComponent({ props: ['description'], render() { return h('p', {}, this.description); } }));
  app.config.warnHandler = message => warnings.push(message);
  app.config.errorHandler = error => errors.push(error);
  app.use(router); await router.push(path); app.mount(tree); await flush();
  let alive = true;
  return {
    calls, router, tree, text: () => words(tree),
    cards: () => all(tree).filter(row => hasClass(row, 'goods-card')),
    chips: () => all(tree).filter(row => hasClass(row, 'hot-word')),
    control: label => all(tree).find(el => el.tag === 'button' && words(el).trim() === label),
    click: async el => { assert.ok(el, 'expected actual rendered control'); assert.ok(!el.props.disabled, 'control is disabled'); await el.props.onClick?.(); await flush(); },
    close() { if (alive) { alive = false; app.unmount(); } },
    finish() {
      this.close();
      assert.deepEqual(warnings, []);
      assert.deepEqual(errors.map(String), []);
      assert.ok(calls.every(c => c.method === 'get' && ['/products', '/search/hot_keyword'].includes(c.url)));
    }
  };
}
const productCalls = r => r.calls.filter(c => c.url === '/products');
const hotCalls = r => r.calls.filter(c => c.url === '/search/hot_keyword');
const productParams = r => productCalls(r).map(c => c.params);

test('initial blank browse and hotword selection preserve existing actual request, image and navigation', async () => {
  const r = await mount();
  try {
    assert.deepEqual(productParams(r), [{ keyword: '', page: 1, limit: 24 }]);
    assert.equal(hotCalls(r).length, 1);
    assert.equal(r.cards().length, 1);
    assert.ok(all(r.tree).some(row => row.tag === 'img' && row.props.loading === 'lazy'));
    await r.click(r.chips()[0]);
    assert.equal(r.router.currentRoute.value.fullPath, '/search?keyword=hot+word');
    assert.deepEqual(productParams(r), [{ keyword: '', page: 1, limit: 24 }, { keyword: 'hot word', page: 1, limit: 24 }]);
    assert.equal(hotCalls(r).length, 1);
    await r.click(r.cards()[0]);
    assert.equal(r.router.currentRoute.value.path, '/goods/1');
  } finally { r.finish(); }
});

test('actual pagination uses exact keyword and explicit page navigation only', async () => {
  const many = Array.from({ length: 24 }, (_, i) => item(i + 1, 'first ' + i));
  const r = await mount('/search?keyword=tea', c => c.url === '/products' ? c.params.page === 1
    ? page(many, 25) : page([item(25, 'last tea')], 25) : undefined);
  try {
    assert.equal(r.cards().length, 24);
    assert.equal(productCalls(r).length, 1);
    assert.ok(r.control('上一页').props.disabled);
    await r.click(r.control('下一页'));
    assert.equal(r.cards().length, 1);
    assert.match(r.text(), /last tea/);
    assert.ok(r.control('下一页').props.disabled);
    assert.deepEqual(productParams(r), [{ keyword: 'tea', page: 1, limit: 24 }, { keyword: 'tea', page: 2, limit: 24 }]);
    await r.click(r.control('上一页'));
    assert.equal(r.cards().length, 24);
    assert.equal(productCalls(r).at(-1).params.page, 1);
  } finally { r.finish(); }
});

test('late success for A cannot replace B, and unrelated query changes do not read', async () => {
  const old = gate();
  const r = await mount('/search?keyword=A', c => c.url === '/products' && c.params.keyword === 'A' ? old.promise : undefined);
  try {
    await r.router.push('/search?keyword=B'); await flush();
    assert.equal(r.cards().length, 1);
    assert.match(r.text(), /B/);
    old.resolve(synthetic('OLD-ONLY A')); await flush();
    assert.doesNotMatch(r.text(), /OLD-ONLY A/);
    await r.router.push('/search?keyword=B&other=1#anchor'); await flush();
    assert.equal(productCalls(r).length, 2);
    assert.equal(r.cards().length, 1);
  } finally { old.resolve(failure); r.finish(); }
});

test('new keyword and failed page remove stale rows; retry requires a deliberate click', async () => {
  const failed = gate(); let failB = true;
  const r = await mount('/search?keyword=A', c => c.url === '/products' && c.params.keyword === 'B' && failB ? failed.promise : undefined);
  try {
    assert.equal(r.cards().length, 1);
    const prior = r.cards()[0];
    await r.router.push('/search?keyword=B'); await flush();
    assert.equal(r.cards().length, 0);
    // Even a retained VNode click callback cannot navigate the stale item.
    await prior.props.onClick?.(); await flush();
    assert.equal(r.router.currentRoute.value.path, '/search');
    failed.resolve(failure); await flush();
    assert.equal(r.cards().length, 0);
    assert.match(r.text(), /搜索失败/);
    assert.equal(productCalls(r).length, 2);
    failB = false; await r.click(r.control('重新搜索'));
    assert.equal(r.cards().length, 1);
    assert.match(r.text(), /B/);
    assert.deepEqual(productCalls(r).at(-1).params, { keyword: 'B', page: 1, limit: 24 });
  } finally { failed.resolve(failure); r.finish(); }
});

test('failed page2 retries page2 and never leaves page1 cards actionable', async () => {
  const many = Array.from({ length: 24 }, (_, i) => item(i + 1, 'first ' + i)); let fail = true;
  const r = await mount('/search?keyword=x', c => c.url === '/products' ? c.params.page === 1
    ? page(many, 25) : fail ? failure : page([item(25, 'page two')], 25) : undefined);
  try {
    await r.click(r.control('下一页'));
    assert.equal(r.cards().length, 0);
    assert.equal(productCalls(r).length, 2);
    fail = false; await r.click(r.control('重新搜索'));
    assert.match(r.text(), /page two/);
    assert.deepEqual(productParams(r).map(p => p.page), [1, 2, 2]);
  } finally { r.finish(); }
});

test('account generation and repeated-token replacement invalidate pending and visible results without implicit history reads', async () => {
  const old = gate(); let initial = true;
  const r = await mount('/search?keyword=tea', c => {
    if (c.url === '/products' && initial) { initial = false; return old.promise; }
    return c.url === '/products' ? synthetic(c.token) : undefined;
  });
  try {
    auth.setAuth('synthetic-search-b', 22); await flush();
    assert.equal(productCalls(r).length, 1);
    assert.equal(hotCalls(r).length, 1);
    old.resolve(synthetic('OLD ACTOR')); await flush();
    assert.equal(r.cards().length, 0);
    assert.doesNotMatch(r.text(), /OLD ACTOR/);
    await r.click(r.control('重新搜索'));
    assert.match(r.text(), /synthetic-search-b/);
    assert.equal(productCalls(r).at(-1).token, 'Bearer synthetic-search-b');
    assert.equal(hotCalls(r).length, 1);
    auth.setAuth('synthetic-search-b', 22); await flush();
    assert.equal(r.cards().length, 0);
    assert.equal(productCalls(r).length, 2);
    await r.click(r.control('重新搜索'));
    assert.equal(productCalls(r).length, 3);
    assert.equal(hotCalls(r).length, 1);
  } finally { old.resolve(failure); r.finish(); }
});

test('duplicate keyword fails closed, no product or hotword request until valid navigation', async () => {
  const r = await mount('/search?keyword=A&keyword=B');
  try {
    assert.equal(r.calls.length, 0);
    assert.equal(r.cards().length, 0);
    assert.match(r.text(), /搜索关键词无效/);
    await r.router.push('/search?keyword=C'); await flush();
    assert.deepEqual(productParams(r), [{ keyword: 'C', page: 1, limit: 24 }]);
    assert.equal(hotCalls(r).length, 1);
    await r.router.push('/search?keyword=C&keyword=C'); await flush();
    assert.equal(productCalls(r).length, 1);
    assert.equal(r.cards().length, 0);
  } finally { r.finish(); }
});

test('malformed responses and late off-page failures cannot become empty success or repopulate', async () => {
  const delayed = gate(); const r = await mount('/search?keyword=bad', c => c.url === '/products'
    ? c.params.keyword === 'bad' ? page([item(1, 'bad row'), item(1, 'bad duplicate')], 2) : delayed.promise : undefined);
  try {
    assert.equal(r.cards().length, 0);
    assert.match(r.text(), /搜索失败/);
    await r.router.push('/search?keyword=late'); await flush();
    await r.router.push('/away'); await flush();
    delayed.resolve(failure); await flush();
    assert.match(r.text(), /other route/); assert.equal(r.cards().length, 0);
    assert.equal(productCalls(r).length, 2);
  } finally { delayed.resolve(failure); r.finish(); }
});

test('page count must match actual cardinality, but a legitimate shrinking catalogue permits explicit previous-page recovery', async () => {
  const many = Array.from({ length: 24 }, (_, i) => item(i + 1, 'first ' + i));
  let initial = true, shrunk = false;
  const r = await mount('/search?keyword=tea', c => {
    if (c.url !== '/products') return;
    if (initial) return page([], 1);
    if (c.params.page === 2) { shrunk = true; return page([], 1); }
    return shrunk ? page([item(99, 'remaining tea')], 1) : page(many, 25);
  });
  try {
    assert.match(r.text(), /搜索失败/);
    assert.doesNotMatch(r.text(), /未找到相关商品/);
    assert.equal(r.cards().length, 0);
    initial = false; await r.click(r.control('重新搜索'));
    assert.equal(r.cards().length, 24);
    await r.click(r.control('下一页'));
    assert.equal(productCalls(r).length, 3);
    assert.equal(r.cards().length, 0);
    assert.match(r.text(), /未找到相关商品/);
    assert.ok(r.control('下一页').props.disabled);
    await r.click(r.control('上一页'));
    assert.match(r.text(), /remaining tea/);
    assert.equal(r.cards().length, 1);
    assert.deepEqual(productParams(r).map(p => p.page), [1, 1, 2, 1]);
  } finally { r.finish(); }
});

test('A to B to A route generation and malformed-route hotword generation stay distinct', async () => {
  const oldProduct = gate(), oldHot = gate(); let initialProduct = true, initialHot = true;
  const r = await mount('/search?keyword=A', c => {
    if (c.url === '/products' && initialProduct) { initialProduct = false; return oldProduct.promise; }
    if (c.url === '/search/hot_keyword' && initialHot) { initialHot = false; return oldHot.promise; }
    return c.url === '/products' ? synthetic('new ' + c.params.keyword) : hotwords;
  });
  try {
    await r.router.push('/search?keyword=B'); await flush();
    await r.router.push('/search?keyword=A'); await flush();
    oldProduct.resolve(synthetic('OLD A')); await flush();
    assert.match(r.text(), /new A/);
    assert.doesNotMatch(r.text(), /OLD A/);
    assert.equal(hotCalls(r).length, 1);
    await r.router.push('/search?keyword=x&keyword=y'); await flush();
    assert.equal(hotCalls(r).length, 1);
    await r.router.push('/search'); await flush();
    assert.equal(hotCalls(r).length, 2);
    oldHot.resolve({ status: 200, msg: 'ok', data: [{ keyword: 'OLD HOT' }] }); await flush();
    assert.match(r.text(), /hot word/);
    assert.doesNotMatch(r.text(), /OLD HOT/);
  } finally { oldProduct.resolve(failure); oldHot.resolve(failure); r.finish(); }
});

test('actual ordinary catalogue row contract keeps exact display price, stock/sales and permitted flags', async () => {
  const r = await mount('/search?keyword=price', c => c.url === '/products' ? page([{ ...item(90, 'actual row'),
    price: '9999999999.99', ot_price: '0.00', vip_price: '0', sales: 2147483647, stock: 0,
    is_vip: 1, is_vip_product: 1, cart_button: 0, unit_name: '件', star: '3.0', brand_name: 'brand',
    spec_type: 1, is_presale_product: 1, cart_num: 0, recommend_image: '', promotions: [], activity_frame: [],
    activity_background: [], diy_navigation: null
  }]) : undefined);
  try {
    assert.equal(r.cards().length, 1);
    assert.match(r.text(), /9999999999\.99/);
    assert.match(r.text(), /2147483647/);
    await r.click(r.cards()[0]);
    assert.equal(r.router.currentRoute.value.path, '/goods/90');
  } finally { r.finish(); }
});

test('pending public hotwords are not issued again on identity change; only explicit retry may restart them', async () => {
  const oldHot = gate(); let initialHot = true;
  const r = await mount('/search', c => {
    if (c.url === '/search/hot_keyword' && initialHot) { initialHot = false; return oldHot.promise; }
  });
  try {
    assert.equal(r.cards().length, 1);
    auth.setAuth('synthetic-search-b', 22); await flush();
    assert.equal(r.cards().length, 0);
    assert.equal(productCalls(r).length, 1);
    assert.equal(hotCalls(r).length, 1);
    oldHot.resolve({ status: 200, msg: 'ok', data: [{ keyword: 'OLD ACTOR HOT' }] }); await flush();
    assert.equal(r.chips().length, 0);
    await r.click(r.control('重新搜索'));
    assert.equal(productCalls(r).length, 2);
    assert.equal(hotCalls(r).length, 2);
    assert.match(r.text(), /hot word/);
    assert.doesNotMatch(r.text(), /OLD ACTOR HOT/);
  } finally { oldHot.resolve(failure); r.finish(); }
});
