import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../../view/supplier-ts');
const require = createRequire(resolve(root, 'package.json'));
const { parse, compileScript } = require('@vue/compiler-sfc');
const tags = new Set<string>();
let runtime: any, pinia: any, app: any, surface: EventTarget;

beforeAll(async () => {
  const output = await build({ absWorkingDir: root, stdin: { resolveDir: root, contents: `
    export { default as Orders } from './src/pages/Orders.vue';
    export { http } from './src/api/http';
    export { useAuthStore } from './src/stores/auth';
    export { messages } from 'element-plus';
    export { createPinia, disposePinia } from 'pinia';
    export { createRenderer, h, nextTick, provide, inject } from 'vue';
    export { createRouter, createMemoryHistory, RouterView } from 'vue-router';
  ` }, alias: { '@': resolve(root, 'src') },
  define: { 'import.meta.env.DEV': 'false', 'import.meta.env.VITE_API_BASE_URL': '"/supplierapi"', '__VUE_OPTIONS_API__': 'true',
    '__VUE_PROD_DEVTOOLS__': 'false', '__VUE_PROD_HYDRATION_MISMATCH_DETAILS__': 'false' },
  plugins: [{ name: 'actual-orders-sheet-info', setup(builder) {
    builder.onLoad({ filter: /\.vue$/ }, ({ path }) => {
      const { descriptor } = parse(readFileSync(path, 'utf8'), { filename: path });
      for (const match of descriptor.template.content.matchAll(/<(el-[a-z-]+)/g)) tags.add(match[1]);
      return { contents: compileScript(descriptor, { id: 'sheet-info', inlineTemplate: true }).content, loader: 'ts' };
    });
    builder.onResolve({ filter: /^element-plus$/ }, () => ({ path: 'dialogs', namespace: 'fixture' }));
    builder.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: `
      export const messages = [], ElMessage = { success:m=>messages.push(m), warning:m=>messages.push(m), error:m=>messages.push(m) };
      export const ElMessageBox = { close(){}, confirm:async()=>{} };` }));
  } }], bundle: true, write: false, platform: 'browser', format: 'esm' });
  runtime = await import(`data:text/javascript;base64,${Buffer.from(output.outputFiles[0].text).toString('base64')}`);
}, 30000);

const permissions = ['supplier.order.view', 'supplier.order.manage', 'supplier.waybill.manage', 'supplier.config.view'];
const sheet = { id: '2', express_temp_id: 'LOCAL-TPL', to_name: '测试仓', to_tel: '01000000', to_add: '本地仓库地址' };
const order = (id: number, product_type = 0) => ({ id, order_id: `LOCAL-${id}`, real_name: '测试客户', user_phone: '000000',
  total_num: 2, pay_price: '10.00', paid: 1, status: 0, pay_type: 'yue', refund_status: 0, shipping_type: 1, product_type,
  delivery_type: '', remark: '', add_time: 1700000000, pay_time: 1700000001 });
const gate = () => { let resolve!: (data: unknown) => void; return { promise: new Promise(r => { resolve = r; }), resolve }; };
beforeEach(() => {
  const values = new Map<string, string>();
  surface = new EventTarget(); vi.stubGlobal('window', surface);
  vi.stubGlobal('localStorage', { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => values.set(k, v), removeItem: (k: string) => values.delete(k) });
  localStorage.setItem('supplier-token', 'fixture-a');
  localStorage.setItem('supplier-user', '{"id":20,"supplier_id":7}');
  localStorage.setItem('supplier-permissions', JSON.stringify(permissions));
  pinia = runtime.createPinia(); runtime.messages.length = 0;
});
afterEach(() => { app?.unmount(); app = null; runtime.disposePinia(pinia); vi.unstubAllGlobals(); });

type Node = { tag?: string; text?: string; children: Node[]; props: Record<string, any>; parent?: Node };
function contents(node: Node): string { return [node.text ?? '', ...node.children.map(contents)].join(''); }
function nodes(node: Node): Node[] { return [node, ...node.children.flatMap(nodes)]; }
async function flush() { for (let i = 0; i < 30; i++) await runtime.nextTick(); }
async function mount(reply: () => unknown = () => ({ status: 200, data: sheet })) {
  const calls: any[] = [], host: Node = { children: [], props: {} };
  runtime.http.defaults.adapter = async (config: any) => {
    calls.push(config);
    const data = config.url === '/order/sheet_info' ? await reply() : { status: 200, data:
      config.url === '/order/list' ? { list: [order(25), order(32), order(40, 3)], count: 3 } :
      config.url === '/order/express_list' ? [{ id: 1, name: '手选快递', code: 'A' }, { id: 2, name: '默认快递', code: 'B' }] :
      config.url.startsWith('/order/split_cart_info/') ? [{ id: 1, cart_id: 'local-cart', product_name: '测试商品', cart_num: 2, surplus_num: 2 }] :
      { duplicate: false, job: { id: 71, status: 'PENDING' } } };
    return { config, data, status: 200, statusText: 'fixture', headers: {} };
  };
  const renderer = runtime.createRenderer({
    createElement: (tag: string) => ({ tag, children: [], props: {} }), createText: (text: string) => ({ text, children: [], props: {} }),
    createComment: () => ({ children: [], props: {} }), parentNode: (n: Node) => n.parent,
    nextSibling: (n: Node) => n.parent?.children[n.parent.children.indexOf(n) + 1] ?? null,
    insert(n: Node, p: Node, anchor?: Node) {
      if (n.parent) n.parent.children = n.parent.children.filter(item => item !== n);
      n.parent = p; const at = anchor ? p.children.indexOf(anchor) : -1; p.children.splice(at < 0 ? p.children.length : at, 0, n);
    },
    remove(n: Node) { if (n.parent) n.parent.children = n.parent.children.filter(item => item !== n); },
    patchProp(n: Node, key: string, _: unknown, value: unknown) { n.props[key] = value; },
    setText(n: Node, text: string) { n.text = text; }, setElementText(n: Node, text: string) { n.text = text; n.children = []; },
  });
  const router = runtime.createRouter({ history: runtime.createMemoryHistory(), routes: [{ path: '/orders', component: runtime.Orders }, { path: '/away', component: { render: () => null } }] });
  app = renderer.createApp({ render: () => runtime.h(runtime.RouterView) }); app.use(pinia); app.use(router);
  for (const tag of tags) {
    if (tag === 'el-table' || tag === 'el-table-column') continue;
    app.component(tag, { inheritAttrs: false, setup(_: unknown, { slots, attrs }: any) {
      return () => (tag === 'el-dialog' || tag === 'el-drawer') && !attrs.modelValue ? null
        : runtime.h(tag, attrs, [slots.default?.(), slots.footer?.()]);
    } });
  }
  app.component('el-table', { props: ['data'], setup(p: any, { slots }: any) {
    runtime.provide('rows', () => p.data); return () => runtime.h('table', {}, slots.default?.());
  } });
  app.component('el-table-column', { setup(_: unknown, { slots }: any) {
    const rows = runtime.inject('rows'); return () => runtime.h('column', {}, rows().map((row: any) => slots.default?.({ row })));
  } });
  app.directive('loading', {}); await router.push('/orders'); app.mount(host); await flush();
  const find = (tag: string) => nodes(host).filter(n => n.tag === tag);
  const carrier = () => find('el-select').find(n => n.props.placeholder === '请选择')!.props;
  async function click(label: string, index = 0) {
    find('el-button').filter(n => contents(n).trim() === label)[index].props.onClick({ stopPropagation() {} }); await flush();
  }
  async function choose(value: string) {
    const group = find('el-radio-group').find(g => nodes(g).some(n => n.props.value === value));
    group!.props['onUpdate:modelValue'](value); await flush();
  }
  async function select(id: number) { carrier()['onUpdate:modelValue'](id); carrier().onChange(id); await flush(); }
  return { click, choose, select, carrier, find, router, auth: runtime.useAuthStore(pinia), text: () => contents(host),
    reads: () => calls.filter(c => c.url === '/order/sheet_info'), writes: () => calls.filter(c => c.method !== 'get') };
}

it.each(['whole', 'split'])('checks the sender and preselects the carrier for %s without resending settings', async mode => {
  const f = await mount();
  await f.click('发货'); expect(f.reads()).toHaveLength(0);
  if (mode === 'split') { await f.choose('partial'); f.find('el-checkbox')[0].props.onChange(true); await flush(); }
  await f.choose('waybill');
  expect(f.reads()).toHaveLength(1);
  expect(f.reads()[0]).toMatchObject({ method: 'get', baseURL: '/supplierapi', url: '/order/sheet_info' });
  expect(f.reads()[0].params).toBeUndefined(); expect(f.reads()[0].data).toBeUndefined();
  expect(f.carrier().modelValue).toBe(2);
  for (const field of [sheet.express_temp_id, sheet.to_name, sheet.to_tel, sheet.to_add]) expect(f.text()).toContain(field);
  expect(f.writes()).toHaveLength(0); await f.click('创建签发任务');
  expect(f.writes()).toHaveLength(1);
  expect(f.writes()[0]).toMatchObject({ method: 'post', url: '/order/waybill/25' });
  expect(JSON.parse(f.writes()[0].data)).toEqual({ carrier_id: 2, fulfillment_mode: mode, request_key: expect.stringMatching(/^[a-f0-9-]{36}$/),
    ...(mode === 'split' ? { cart_ids: [{ cart_id: 'local-cart', cart_num: 1 }] } : {}) });
  expect(f.text()).not.toContain(sheet.to_name);
});

it('permits direct issuing without config.view and never fetches sender data', async () => {
  localStorage.setItem('supplier-permissions', JSON.stringify(permissions.slice(0, -1)));
  const f = await mount(); await f.click('发货'); await f.choose('waybill'); await f.select(1); await f.click('创建签发任务');
  expect(f.reads()).toHaveLength(0); expect(f.writes()).toHaveLength(1);
  expect(JSON.parse(f.writes()[0].data).carrier_id).toBe(1);
});

it.each(['supplier.order.view', 'supplier.waybill.manage', 'no snapshot'])('skips sheet reads with missing %s', async missing => {
  if (missing === 'no snapshot') localStorage.removeItem('supplier-permissions');
  else localStorage.setItem('supplier-permissions', JSON.stringify(permissions.filter(p => p !== missing)));
  const f = await mount(); await f.click('发货');
  if (missing === 'no snapshot') await f.choose('waybill');
  else expect(f.find('el-radio-button').some(n => n.props.value === 'waybill')).toBe(false);
  expect(f.reads()).toHaveLength(0);
});

it('does not read for virtual delivery or retain the default when returning to manual express', async () => {
  const f = await mount(); await f.click('发货', 2); expect(f.text()).toContain('虚拟交付');
  await f.click('取消'); expect(f.reads()).toHaveLength(0);
  await f.click('发货'); await f.choose('waybill'); expect(f.carrier().modelValue).toBe(2);
  await f.choose('express'); expect(f.text()).not.toContain(sheet.to_name); expect(f.carrier().modelValue).toBe('');
});

it('preserves a user choice made before or during the request across method and scope switches', async () => {
  const pending = gate(), f = await mount(() => pending.promise);
  await f.click('发货'); await f.choose('waybill'); await f.select(1);
  pending.resolve({ status: 200, data: sheet }); await flush();
  expect(f.carrier().modelValue).toBe(1); expect(f.text()).toContain(sheet.to_name);
  await f.choose('express'); await f.choose('partial'); await f.choose('waybill');
  expect(f.carrier().modelValue).toBe(1); expect(f.reads()).toHaveLength(2);
});

it('does not add an unavailable carrier to the current directory', async () => {
  const f = await mount(() => ({ status: 200, data: { ...sheet, id: '9' } }));
  await f.click('发货'); await f.choose('waybill'); expect(f.carrier().modelValue).toBe('');
  expect(f.text()).toContain('默认快递公司不可用'); await f.click('创建签发任务'); expect(f.writes()).toHaveLength(0);
});

it.each([{ status: 403, msg: 'PRIVATE' }, { status: 200, data: { ...sheet, id: '2e0' } },
  { status: 200, data: { ...sheet, to_tel: null } }, { status: 200, data: { ...sheet, extra: 'PRIVATE' } }])(
  'shows a safe fallback for unreadable or malformed defaults %#', async body => {
    const f = await mount(() => body); await f.click('发货'); await f.choose('waybill');
    expect(f.text()).toContain('无法读取面单配置'); expect(f.carrier().modelValue).toBe('');
    expect([f.text(), ...runtime.messages].join('')).not.toMatch(/PRIVATE|测试仓/);
    await f.select(1); await f.click('创建签发任务'); expect(f.writes()).toHaveLength(1);
  });

it.each(['method', 'order', 'route', 'permission', 'tenant', 'session'])('discards a late response after %s changes', async kind => {
  const pending = gate(); let first = true;
  const f = await mount(() => first ? (first = false, pending.promise) : { status: 200, data: { ...sheet, id: '1', to_name: '新仓' } });
  await f.click('发货'); await f.choose('waybill'); expect(f.reads()).toHaveLength(1);
  if (kind === 'method') { await f.choose('express'); await f.choose('waybill'); }
  if (kind === 'order') { await f.click('取消'); await f.click('发货', 1); await f.choose('waybill'); }
  if (kind === 'route') await f.router.push('/away');
  if (kind === 'permission') f.auth.permissions = permissions.slice(0, -1);
  if (kind === 'tenant') { f.auth.user.supplier_id = 8; f.auth.user.supplier_id = 7; }
  if (kind === 'session') surface.dispatchEvent(new Event('supplier-session-changed'));
  expect(f.reads()[0].signal.aborted).toBe(true);
  pending.resolve({ status: 200, data: sheet }); await flush();
  expect(f.text()).not.toContain(sheet.to_name); expect(f.writes()).toHaveLength(0);
  if (kind === 'method' || kind === 'order') { expect(f.text()).toContain('新仓'); expect(f.carrier().modelValue).toBe(1); }
});

it('removes rendered sender data and automatic carrier on permission loss', async () => {
  const f = await mount(); await f.click('发货'); await f.choose('waybill');
  expect(f.text()).toContain(sheet.to_name);
  f.auth.permissions = permissions.slice(0, -1); await flush();
  expect(f.text()).not.toContain(sheet.to_name); expect(f.carrier().modelValue).toBe('');
});
