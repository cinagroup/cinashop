import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { afterEach, expect, it, vi } from 'vitest';

async function mount(side: 'admin' | 'uniapp', name: string, props: object) {
  const root = resolve(import.meta.dirname, '../../view/' + side + '-ts');
  const require = createRequire(resolve(root, 'package.json'));
  const { parse, compileScript, compileTemplate } = require('@vue/compiler-sfc');
  const filename = resolve(root, 'src/components/' + name + '.vue');
  const parent = side === 'admin' ? 'finance/ExtractReview' : 'user/withdrawalReceipt';
  expect(readFileSync(resolve(root, 'src/pages/' + parent + '.vue'), 'utf8')).toContain('<' + name);
  const { descriptor, errors } = parse(readFileSync(filename, 'utf8'), { filename });
  expect(errors).toEqual([]);
  const script = compileScript(descriptor, { id: name });
  expect(compileTemplate({ source: descriptor.template.content, filename, id: name,
    compilerOptions: { bindingMetadata: script.bindings } }).errors).toEqual([]);
  const bundle = await build({ absWorkingDir: root, bundle: true, platform: 'node', format: 'cjs',
    alias: { '@': resolve(root, 'src') }, write: false, external: ['vue','pinia','axios','vue-router'],
    define: { 'import.meta.env.DEV': 'false' },
    stdin: { loader: 'ts', resolveDir: root, contents: script.content +
      "\nexport { useAuthStore } from '@/stores/auth';" +
      (side === 'admin' ? "export { default as http } from '@/utils/request';" : '') } });
  const mod = { exports: {} as any };
  new Function('require','module','exports',bundle.outputFiles[0].text)(require,mod,mod.exports);
  const { default: component, http, useAuthStore } = mod.exports;
  const { createRenderer, reactive, proxyRefs } = require('vue');
  const renderer = createRenderer({ createComment: () => ({}), insert() {}, remove() {}, parentNode: () => null, nextSibling: () => null });
  let panel: any;
  const emit = vi.fn();
  const app = renderer.createApp({ setup() {
    panel = proxyRefs(component.setup(reactive(props), { expose() {}, emit }));
    return () => null;
  } });
  if (side === 'admin') app.provide(require('vue-router').routeLocationKey, reactive({ fullPath: '/finance/extract' }));
  app.use(require('pinia').createPinia());
  const auth = useAuthStore();
  if (side === 'admin') {
    auth.userInfo = { id: 81, level: 1 };
    auth.uniqueAuth = ['extract.manage'];
  }
  app.mount({});
  return { app, auth, panel, emit, http };
}
afterEach(() => vi.unstubAllGlobals());
const confirmation = 'a'.repeat(150), id = 11, expires = () => Math.floor(Date.now()/1000) + 600;
const details = { real_name: '某某', extract_number: '1234567890123456', bank_name: '乙银行', bank_address: '某支行', qrcode_url: '' };

it('keeps a correction separate from applying for a withdrawal and clears the opaque code on owner change', async () => {
  const requestId = 'original-withdrawal-123', calls: any[] = [];
  let confirm = false;
  const clipboard = vi.fn();
  vi.stubGlobal('uni', {
    getStorageSync: (name: string) => name === 'uni_token' ? 'session' : name === 'uni_uid' ? 7 : '',
    showModal: (modal: any) => modal.success({ confirm }), setClipboardData: clipboard,
    request: (config: any) => {
      calls.push(config);
      const data = config.method === 'GET'
        ? { owner_uid:7, brokerage_amount:'100.00', withdrawable_amount:'100.00', frozen_amount:'0.00',
          min_amount:'1.00', max_amount:'1000.00', fee_rate:'2.5', freeze_days:0, banks:['乙银行'], channels:['bank'], wechat_mode:'manual' }
        : { owner_uid:7, id, confirmation, expires:expires() };
      config.success({ statusCode:200, data:{ status:200, data } });
      return { abort() {} };
    },
  });
  const { panel, app, auth } = await mount('uniapp','WithdrawalConsent',{ id, channel:'bank', requestId });
  try {
    await panel.open();
    expect(calls).toHaveLength(1);
    panel.details = { ...details };
    await panel.issue();
    expect(calls).toHaveLength(1);
    confirm = true;
    await Promise.all([panel.issue(), panel.issue()]);
    expect(calls).toHaveLength(2);
    expect(calls[1]).toMatchObject({ method:'POST', url:'/api/extract/cash?view=withdrawal_correction',
      header:{ 'Authori-zation':'Bearer session' } });
    expect(calls[1].data).toEqual({ id, request_id:requestId, confirmed:true, details });
    expect(panel.details.extract_number).toBe('');
    expect(panel.code).toBe(confirmation);
    expect(clipboard).not.toHaveBeenCalled();
    panel.copy();
    auth.uid = 8;
    panel.copy();
    expect(clipboard).toHaveBeenCalledTimes(1);
    expect(panel.code).toBe('');
  } finally { app.unmount(); }
});
it('requires an independent grant, invalidates changed previews and sends the reviewed request once', async () => {
  vi.stubGlobal('localStorage',{ getItem:(key:string) => key === 'admin_token' ? 'session' : null });
  const { panel, app, auth, emit, http } = await mount('admin','WithdrawalCorrection',{ id });
  const revision = 'c'.repeat(64), approval = 'd'.repeat(64), calls: any[] = [];
  http.defaults.adapter = async (config:any) => {
    const key = config.headers['Idempotency-Key'], mode = config.headers['X-Admin-Confirmed'];
    calls.push({ key, mode, url:http.getUri(config), body:config.data && JSON.parse(config.data) });
    const data = config.method === 'get' ? { id, current:details, revision, extract_type:'bank', net:'9.75' } :
      mode === 'extract-correction-preview' ? { id, request_id:key, proposed:details, approval, expires:expires() } :
      { id, request_id:key, committed:true, replayed:false };
    return { config, status:200, data:{ status:200, data } };
  };
  try {
    await panel.open();
    expect(calls).toHaveLength(0);
    auth.uniqueAuth.push('extract_correction.manage');
    await panel.open();
    expect(calls[0].url).toBe('/adminapi/finance/extract/11/edit');
    panel.code = confirmation;
    await panel.review();
    await panel.save();
    expect(calls).toHaveLength(2);
    panel.confirmed = true;
    panel.code += 'A';
    expect(panel.proposal).toBeUndefined();
    expect(panel.confirmed).toBe(false);
    await panel.review();
    panel.confirmed = true;
    await Promise.all([panel.save(),panel.save()]);
    expect(calls).toHaveLength(4);
    expect(calls[2].key).not.toBe(calls[1].key);
    expect(calls[3]).toEqual({ key:calls[2].key, mode:'extract-correction-save', url:'/adminapi/finance/extract/11',
      body:{ revision, confirmation:confirmation + 'A', approval } });
    expect(emit).toHaveBeenCalledWith('saved');
    expect(panel.code).toBe('');
    await panel.open();
    panel.code = confirmation;
    await panel.review();
    auth.uniqueAuth = [];
    expect(panel.visible).toBe(false);
    expect(panel.form).toBeUndefined();
    expect(panel.code).toBe('');
  } finally { app.unmount(); }
});

it('disables correction when the channel is unavailable and allows a fresh attempt after closing', async () => {
  const request = vi.fn((config: any) => {
    config.success({ statusCode: 400, data: { status: 400 } });
    return { abort() {} };
  });
  vi.stubGlobal('uni', { getStorageSync: (k: string) => k === 'uni_token' ? 'session' : k === 'uni_uid' ? 7 : '', request });
  const { panel, app } = await mount('uniapp','WithdrawalConsent',{ id, channel:'bank', requestId:'original-withdrawal-123' });
  try {
    await panel.open();
    expect(panel.enabled).toBe(false);
    expect(panel.message).toContain('暂不可更正');
    panel.details = { ...details };
    expect(panel.ready).toBe(false);
    await panel.issue();
    expect(request).toHaveBeenCalledTimes(1);
    panel.reset();
    await panel.open();
    expect(request).toHaveBeenCalledTimes(2);
  } finally { app.unmount(); }
});
