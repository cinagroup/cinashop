import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../../view/admin-ts');
const { parse, compileScript } = createRequire(resolve(root, 'package.json'))('@vue/compiler-sfc');
const grants = ['service.view', 'service_directory.view', 'user.view', 'service_record.view', 'service_dialogue.view'];
const version = 'b'.repeat(64);
const agent = { id: 13, online: 1, nickname: '客服甲' };
const row = { service_id: 13, id: 17, version, mssage_num: 2 };
const message = { id: 101, direction: 'customer', msn_type: 1, msn: '请问商品何时发货', redacted: false };
const page = (item: unknown) => ({ page: 1, limit: 20, count: 1, list: [item] });
let runtime: any;

beforeAll(async () => {
  const buildResult = await build({
    absWorkingDir: root, stdin: { resolveDir: root, contents: `
      export { default as Page } from './src/components/ServiceConversationReview.vue';
      export { default as request } from './src/utils/request';
      export { createRenderer } from 'vue';
    ` },
    alias: { '@': resolve(root, 'src') }, define: { 'import.meta.env.DEV': 'false' },
    bundle: true, write: false, platform: 'browser', format: 'esm',
    plugins: [{ name: 'review-page', setup(builder) {
      builder.onLoad({ filter: /\.vue$/ }, ({ path }) => ({
        contents: compileScript(parse(readFileSync(path, 'utf8'), { filename: path }).descriptor, { id: 'review' }).content,
        loader: 'ts',
      }));
    } }],
  });
  runtime = await import('data:text/javascript;base64,' + Buffer.from(buildResult.outputFiles[0].text).toString('base64'));
});
afterEach(() => vi.unstubAllGlobals());

async function mount(keys = grants) {
  const storage = new Map([['admin_token', 'synthetic-token'], ['admin_session', JSON.stringify({
    userInfo: { id: 5, level: 1, division_id: 0 }, uniqueAuth: keys, menus: [],
  })]]);
  const browser = new EventTarget();
  vi.stubGlobal('window', browser);
  vi.stubGlobal('StorageEvent', class extends Event {});
  vi.stubGlobal('localStorage', { getItem: (name: string) => storage.get(name) ?? null });
  const calls: any[] = [];
  let dialogue = async (): Promise<unknown> => ({ service_id: 13, record_id: 17, ...page(message) });
  runtime.request.defaults.adapter = async (config: any) => {
    calls.push(config);
    const data = config.url === '/app/wechat/kefu' ? page(agent) :
      config.url === '/app/wechat/kefu/record/13' ? page(row) : await dialogue();
    return { config, data: { status: 200, msg: 'ok', data }, status: 200, statusText: 'OK', headers: {} };
  };
  const renderer = runtime.createRenderer({
    createElement: () => ({}), createText: () => ({}), createComment: () => ({}), insert() {}, remove() {},
    parentNode: () => null, nextSibling: () => null, patchProp() {}, setText() {}, setElementText() {},
  });
  let view: any;
  const app = renderer.createApp({ setup(props: unknown, context: unknown) {
    view = runtime.Page.setup(props, context);
    return () => null;
  } });
  app.mount({});
  await vi.waitFor(() => expect(view.busy.value).toBe(false));
  return { browser, view, calls, storage, respond: (fn: typeof dialogue) => { dialogue = fn; }, close: () => app.unmount() };
}

it('loads actual agents, records and versioned dialogue in order without invoking chat, read or send actions', async () => {
  const { browser, view, calls, close } = await mount();
  try {
    expect(view.agents.value).toEqual([agent]);
    view.unread.value = true;
    await view.loadRecords(agent, 1);
    expect(view.records.value).toEqual([row]);
    await view.loadMessages(view.records.value[0], 1);
    expect(view.messages.value).toEqual([message]);
    expect(calls.map(c => c.url)).toEqual(['/app/wechat/kefu', '/app/wechat/kefu/record/13', '/app/wechat/kefu/chat_list']);
    expect(calls.every(c => c.method === 'get' && c.headers['Authori-zation'] === 'Bearer synthetic-token')).toBe(true);
    expect(calls[1].params).toEqual({ page: 1, unread: 1 });
    expect(calls[2].params).toEqual({ page: 1, service_id: 13, record_id: 17 });
    expect(calls[2].headers['If-Match']).toBe('"' + version + '"');
    browser.dispatchEvent(new Event('admin-session-changed'));
    for (const field of ['agents', 'records', 'messages']) expect(view[field].value).toEqual([]);
  } finally { close(); }
});

it('rejects transcript reads without a distinct grant and rejects wrong or unmasked media responses', async () => {
  const limited = await mount(grants.slice(0, -1));
  try {
    expect(limited.view.canRead.value).toBe(false);
    await limited.view.loadMessages(row, 1);
    expect(limited.calls).toHaveLength(1);
    expect(limited.view.messages.value).toEqual([]);
  } finally { limited.close(); }
  const { view, respond, close } = await mount();
  try {
    for (const data of [{ ...page(message), record_id: 19 }, { ...page({ ...message, msn_type: 3 }), record_id: 17 }]) {
      respond(async () => ({ service_id: 13, ...data }));
      await view.loadMessages(row, 1);
      expect(view.messages.value).toEqual([]);
      expect(view.error.value).toContain('重新选择');
    }
  } finally { close(); }
});

it('ignores a late conversation after changing records or replacing the current token', async () => {
  const { view, calls, respond, close, storage } = await mount();
  try {
    for (const logout of [false, true]) {
      let release!: (data: unknown) => void;
      respond(() => new Promise(resolve => { release = resolve; }));
      const pending = view.loadMessages(row, 1);
      await vi.waitFor(() => expect(release).toBeTypeOf('function'));
      const signal = calls.at(-1).signal;
      if (logout) storage.set('admin_token', 'other');
      else await view.loadRecords(agent, 1);
      expect(signal.aborted).toBe(!logout);
      release({ service_id: 13, record_id: 17, ...page(message) });
      await pending;
      expect(view.messages.value).toEqual([]);
    }
  } finally { close(); }
});
