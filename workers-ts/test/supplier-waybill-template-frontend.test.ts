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
    export { default as Settings } from './src/pages/Settings.vue';
    export { http } from './src/api/http';
    export { useAuthStore } from './src/stores/auth';
    export { messages } from 'element-plus';
    export { createPinia, disposePinia } from 'pinia';
    export { createRenderer, h, nextTick } from 'vue';
  ` }, alias: { '@': resolve(root, 'src') },
  define: { 'import.meta.env.DEV': 'false', 'import.meta.env.VITE_API_BASE_URL': '"/supplierapi"', '__VUE_OPTIONS_API__': 'true',
    '__VUE_PROD_DEVTOOLS__': 'false', '__VUE_PROD_HYDRATION_MISMATCH_DETAILS__': 'false' },
  plugins: [{ name: 'actual-settings-waybill-templates', setup(builder) {
    builder.onLoad({ filter: /\.vue$/ }, ({ path }) => {
      const { descriptor } = parse(readFileSync(path, 'utf8'), { filename: path });
      for (const match of descriptor.template.content.matchAll(/<(el-[a-z-]+)/g)) tags.add(match[1]);
      return { contents: compileScript(descriptor, { id: 'waybill-templates', inlineTemplate: true }).content, loader: 'ts' };
    });
    builder.onResolve({ filter: /^element-plus$/ }, () => ({ path: 'dialogs', namespace: 'fixture' }));
    builder.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: `
      export const messages = [], ElMessage = { success:m=>messages.push(m), warning:m=>messages.push(m), error:m=>messages.push(m) };
      export const ElMessageBox = { close(){}, confirm:async()=>{} };` }));
  } }], bundle: true, write: false, platform: 'browser', format: 'esm' });
  runtime = await import(`data:text/javascript;base64,${Buffer.from(output.outputFiles[0].text).toString('base64')}`);
}, 30000);

const permissions = ['supplier.order.view', 'supplier.waybill.manage', 'supplier.config.view', 'supplier.config.manage'];
const configUrl = '/config/store/store_electronic_sheet', directory = '/order/express_list', catalog = '/order/express/temp';
const carrier = 'store_config_export_id', printer = 'store_config_export_siid', template = 'store_config_export_temp_id';
const defaults = { [carrier]: '2', [printer]: 'PRINTER001', [template]: 'MANUAL', store_config_export_to_name: '测试仓', store_config_export_open: 1 };
const configView = (values = defaults) => ({ groups: [{ key: 'store_electronic_sheet', label: '电子面单',
  fields: Object.entries(values).map(([key, value]) => ({ key, value, label: key, input_type: typeof value === 'string' ? 'text' : 'switch', configured: true })) }] });
const companies = [{ id: 1, name: '本地快递', code: 'LO-1' }, { id: 2, name: '默认快递', code: 'BX_2' }];
const sample = { title: '标准模板', temp_id: 'STD-01', pic: 'https://example.invalid/PRIVATE.png' };
const alternate = { title: '简易模板', temp_id: '0002', pic: '' };
const ok = (data: unknown) => ({ status: 200, data });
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
async function flush() { for (let i = 0; i < 50; i++) await runtime.nextTick(); }
async function mount(replies: Record<string, () => unknown> = {}) {
  let saved = { ...defaults };
  const calls: any[] = [], host: Node = { children: [], props: {} };
  runtime.http.defaults.adapter = async (config: any) => {
    calls.push(config);
    if (config.url === '/config') saved = JSON.parse(config.data).values;
    const data = replies[config.url] ? await replies[config.url]() : ok(
      config.url === configUrl ? configView(saved) : config.url === directory ? companies :
      config.url === catalog ? { data: [sample, alternate] } : { updated: 5 });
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
  app = renderer.createApp(runtime.Settings);
  app.use(pinia);
  for (const tag of tags) app.component(tag, { inheritAttrs: false, setup(_: unknown, { slots, attrs }: any) {
    return () => runtime.h(tag, attrs, slots.default?.());
  } });
  app.directive('loading', {}); app.mount(host); await flush();
  const find = (tag: string) => nodes(host).filter(n => n.tag === tag);
  const button = (label: string) => find('el-button').find(n => contents(n).trim() === label)?.props;
  const input = (key: string) => nodes(find('el-form-item').find(n => n.props.label === key)!).find(n => n.tag === 'el-input')!.props;
  const change = (key: string, value: string) => input(key)['onUpdate:modelValue'](value);
  async function click(label: string) { button(label)!.onClick(); await flush(); }
  return { calls, click, change, button, input, find, auth: runtime.useAuthStore(pinia), text: () => contents(host),
    urls: () => calls.map(c => c.url), writes: () => calls.filter(c => c.method !== 'get') };
}

it('resolves the edited carrier only on demand, applies only the chosen template ID and waits for an explicit save', async () => {
  const f = await mount();
  f.change(carrier, '1'); f.change(template, 'TYPED'); await flush();
  expect(f.urls()).toEqual([configUrl]);
  await f.click('查询模板');
  expect(f.urls()).toEqual([configUrl, directory, catalog]);
  const [, list, lookup] = f.calls;
  expect(list.params).toBeUndefined();
  expect(lookup).toMatchObject({ method: 'get', baseURL: '/supplierapi', url: catalog });
  expect(lookup.params).toEqual({ com: 'LO-1' }); expect(lookup.data).toBeUndefined();
  expect(f.input(template).modelValue).toBe('TYPED');
  expect(f.find('img')).toHaveLength(0); expect(f.find('el-image')).toHaveLength(0);
  expect(f.text()).not.toContain('PRIVATE');
  for (const row of [sample, alternate]) {
    expect(f.text()).toContain(row.title); expect(f.text()).toContain(row.temp_id);
  }
  f.find('button')[1].props.onClick(); await flush();
  expect(f.input(template).modelValue).toBe('0002');
  expect(f.writes()).toHaveLength(0);
  await f.click('保存电子面单');
  expect(f.urls()).toEqual([configUrl, directory, catalog, '/config', configUrl]);
  expect(JSON.parse(f.writes()[0].data)).toEqual({ type: 'store_electronic_sheet', values: { ...defaults, [carrier]: '1', [template]: '0002' } });
  expect(f.text()).not.toContain(sample.title);
});

it('keeps settings read-only without a management grant and revokes a stale save handler', async () => {
  const f = await mount();
  const stale = f.button('保存电子面单')!.onClick;
  f.auth.permissions = permissions.filter(p => p !== 'supplier.config.manage');
  await flush();
  expect(f.text()).toContain('仅可查看');
  expect(f.button('保存电子面单')).toBeUndefined();
  expect(f.find('el-form')[0].props.disabled).toBe(true);
  await stale(); await flush();
  expect(f.writes()).toHaveLength(0);
});

it('requires a saved printer before lookup, even when changing between two nonempty numbers', async () => {
  const f = await mount(); await f.click('查询模板');
  const stale = f.find('button')[0].props.onClick;
  f.change(printer, 'PRINTER002'); await flush();
  expect(f.text()).not.toContain(sample.title);
  expect(f.button('查询模板')?.disabled).toBe(true);
  expect(f.text()).toContain('请先保存云打印机编号');
  stale(); await f.click('查询模板');
  expect(f.input(template).modelValue).toBe('MANUAL');
  expect(f.urls()).toEqual([configUrl, directory, catalog]);
  await f.click('保存电子面单'); await f.click('查询模板');
  expect(f.calls.at(-1).params).toEqual({ com: 'BX_2' });
  expect(f.text()).toContain(sample.title);
  f.change(printer, ''); await flush();
  expect(f.text()).toContain('请先保存云打印机编号');
  await f.click('保存电子面单'); await f.click('查询模板');
  expect(f.calls.at(-1).params).toEqual({ com: 'BX_2' });
  expect(f.text()).toContain(sample.title);
});

it.each([...permissions, 'no snapshot'])('hides the picker when the session lacks %s', async missing => {
  if (missing === 'no snapshot') localStorage.removeItem('supplier-permissions');
  else localStorage.setItem('supplier-permissions', JSON.stringify(permissions.filter(p => p !== missing)));
  const f = await mount();
  expect(f.button('查询模板')).toBeUndefined();
  if (missing !== 'supplier.config.view') {
    f.change(template, 'HAND'); await flush();
    expect(f.input(template).modelValue).toBe('HAND');
  }
  expect(f.urls().filter(url => url === directory || url === catalog)).toHaveLength(0);
});

it.each(['', '2e0', '02', '-1', '2147483648'])('rejects malformed carrier IDs before querying %s', async id => {
  const f = await mount(); f.change(carrier, id); await f.click('查询模板');
  expect(f.urls()).toEqual([configUrl]); expect(f.input(template).modelValue).toBe('MANUAL');
});

it.each([
  { data: [] }, { data: [...companies, companies[1]] }, { data: [...companies, { ...companies[1], id: 3 }] },
  { data: [{ ...companies[1], code: 'bad&code' }] }, { data: [{ ...companies[1], code: '' }] }
])('stops at the directory for an unavailable or ambiguous carrier %#', async reply => {
  const f = await mount({ [directory]: () => ok(reply.data) }); await f.click('查询模板');
  expect(f.urls()).toEqual([configUrl, directory]); expect(f.text()).toContain('请核对公司 ID');
});

it.each([
  { status: 403, msg: 'PRIVATE' }, ok([sample]), ok({ data: [sample, sample] }),
  ok({ data: [{ ...sample, extra: 'PRIVATE' }] }), ok({ data: [sample, { ...alternate, temp_id: 2 }] }),
  ok({ data: [{ ...sample, pic: 'http://example.invalid/PRIVATE' }] })
])('keeps manual editing and hides malformed or denied catalog responses %#', async payload => {
  const f = await mount({ [catalog]: () => payload }); await f.click('查询模板');
  expect(f.text()).toContain('模板查询失败');
  expect([f.text(), ...runtime.messages].join('')).not.toMatch(/PRIVATE|标准模板/);
  f.change(template, 'MANUAL-2'); await flush();
  expect(f.input(template).modelValue).toBe('MANUAL-2'); expect(f.writes()).toHaveLength(0);
});

it('allows another explicit query after an empty catalog without clearing input', async () => {
  let first = true;
  const f = await mount({ [catalog]: () => ok({ data: first ? (first = false, []) : [sample] }) });
  await f.click('查询模板'); expect(f.text()).toContain('暂无可选模板');
  await f.click('查询模板'); expect(f.text()).toContain(sample.title);
  expect(f.input(template).modelValue).toBe('MANUAL');
});

it.each(['carrier', 'printer', 'permission', 'tenant', 'session', 'save', 'unmount'])('drops pending lookup on %s changes', async key => {
  const pending = gate();
  const f = await mount({ [catalog]: () => pending.promise });
  await f.click('查询模板');
  expect(f.calls[2].url).toBe(catalog);
  if (key === 'carrier') { f.change(carrier, '1'); f.change(carrier, '2'); }
  if (key === 'printer') { f.change(printer, ''); f.change(printer, 'PRINTER001'); }
  if (key === 'permission') f.auth.permissions = permissions.slice(0, -1);
  if (key === 'tenant') { f.auth.user.supplier_id = 8; f.auth.user.supplier_id = 7; }
  if (key === 'session') surface.dispatchEvent(new Event('supplier-session-changed'));
  if (key === 'save') await f.click('保存电子面单');
  if (key === 'unmount') { app.unmount(); app = null; }
  expect(f.calls[2].signal.aborted).toBe(true);
  pending.resolve(ok({ data: [sample] })); await flush();
  expect(f.text()).not.toContain(sample.title); expect(f.writes()).toHaveLength(key === 'save' ? 1 : 0);
});

it('drops a late directory before sending a catalog request and protects the latest result', async () => {
  const pending = gate(); let first = true;
  const f = await mount({ [directory]: () => first ? (first = false, pending.promise) : ok(companies) });
  await f.click('查询模板'); f.change(carrier, '1'); await f.click('查询模板');
  pending.resolve(ok(companies)); await flush();
  expect(f.calls[1].signal.aborted).toBe(true);
  expect(f.urls()).toEqual([configUrl, directory, directory, catalog]);
  expect(f.calls.at(-1).params).toEqual({ com: 'LO-1' });
  const stale = f.find('button')[0].props.onClick;
  f.auth.permissions = permissions.slice(1); await flush();
  expect(f.text()).not.toContain(sample.title); expect(f.button('查询模板')).toBeUndefined();
  stale(); await flush(); expect(f.input(template).modelValue).toBe('MANUAL');
});

it('rejects a saved configuration that arrives after a tenant switch', async () => {
  const pending = gate(); let first = true;
  const f = await mount({ [configUrl]: () => first ? (first = false, ok(configView())) : pending.promise });
  await f.click('保存电子面单'); expect(f.button('查询模板')).toBeUndefined();
  f.auth.user.supplier_id = 8;
  pending.resolve(ok(configView())); await flush();
  expect(f.find('el-input')).toHaveLength(0); expect(f.button('查询模板')).toBeUndefined();
});
