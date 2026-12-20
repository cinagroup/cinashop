import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { afterEach, expect, it, vi } from 'vitest';

async function mount() {
  const root = resolve(import.meta.dirname, '../../view/admin-ts'), name = 'SmsReminders';
  const props = { locked:false };
  const require = createRequire(resolve(root, 'package.json'));
  const { parse, compileScript, compileTemplate } = require('@vue/compiler-sfc');
  const filename = resolve(root, 'src/components/SmsReminders.vue');
  expect(readFileSync(resolve(root,'src/pages/setting/NotificationList.vue'),'utf8')).toContain('<SmsReminders');
  const { descriptor, errors } = parse(readFileSync(filename, 'utf8'), { filename });
  expect(errors).toEqual([]);
  const script = compileScript(descriptor, { id: name });
  expect(compileTemplate({ source: descriptor.template.content, filename, id: name,
    compilerOptions: { bindingMetadata: script.bindings } }).errors).toEqual([]);
  const bundle = await build({ absWorkingDir: root, bundle: true, platform: 'node', format: 'cjs',
    alias: { '@': resolve(root, 'src') }, write: false, external: ['vue','pinia','axios','vue-router','element-plus','*.vue'],
    define: { 'import.meta.env.DEV': 'false' },
    stdin: { loader: 'ts', resolveDir: root, contents: script.content +
      "\nexport { useAuthStore } from '@/stores/auth';" +
      "export { default as http } from '@/utils/request';" } });
  const mod = { exports: {} as any };
  const confirm = vi.fn(async (_message:string) => {}), error = vi.fn();
  const load = (file:string) => file === 'element-plus' ? { ElMessageBox:{ confirm }, ElMessage:{ error, success:vi.fn() } }
    : file.endsWith('.vue') ? {} : require(file);
  new Function('require','module','exports',bundle.outputFiles[0].text)(load,mod,mod.exports);
  const { default: component, http, useAuthStore } = mod.exports;
  const { createRenderer, reactive, proxyRefs } = require('vue');
  const renderer = createRenderer({ createComment: () => ({}), insert() {}, remove() {}, parentNode: () => null, nextSibling: () => null });
  let panel: any;
  const emit = vi.fn();
  const app = renderer.createApp({ setup() {
    panel = proxyRefs(component.setup(reactive(props), { expose() {}, emit }));
    return () => null;
  } });
  app.use(require('pinia').createPinia());
  const auth = useAuthStore();
  auth.userInfo = {id:81,level:1};
  auth.uniqueAuth = ['notification.manage'];
  app.mount({});
  return { app, auth, panel, emit, http, confirm, error };
}
afterEach(() => vi.unstubAllGlobals());

it('requires the independent grant, sends only confirmed changes and retries the same request on a lost response',async()=>{
  vi.stubGlobal('localStorage',{getItem:(key:string) => key==='admin_token'?'session':null});
  const confirm=vi.fn(()=>false);
  vi.stubGlobal('window',{confirm});
  const {panel,app,emit,auth,http}=await mount();
  const calls:any[]=[], revision='f'.repeat(64);
  http.defaults.adapter=async (config:any)=>{
    calls.push(config);
    const data=config.method==='get' ? {revision,action:'serve/sms_config/save_basics',method:'POST',
      rules:[{field:'lower_order_switch',title:'付款',value:0,can_enable:true,marks:['order_pay_success']},
        {field:'deliver_goods_switch',title:'发货',value:null,can_enable:true,marks:['order_postage_success','order_deliver_success']}]}
      : {request_id:config.headers['Idempotency-Key'],revision:'a'.repeat(64),committed:true,cache_status:'cleared',replayed:true};
    if(calls.length===2) throw Error('lost response');
    return {config,status:200,data:{status:200,data}};
  };
  try{
    await panel.load();
    expect(calls).toHaveLength(0);
    auth.uniqueAuth=['notification.manage','sms_reminders.manage'];
    await panel.load();
    expect(calls[0].url).toBe('/serve/sms_config/edit_basics');
    expect(panel.modified).toEqual([]);
    panel.draft.lower_order_switch=1;
    await panel.submit();
    expect(calls).toHaveLength(1);
    confirm.mockReturnValue(true);
    await Promise.all([panel.submit(),panel.submit()]);
    expect(calls).toHaveLength(2);
    const key=panel.pending.key;
    expect(JSON.parse(calls[1].data)).toEqual({lower_order_switch:1});
    expect(calls[1].headers['If-Match']).toBe('"'+revision+'"');
    expect(calls[1].headers['X-Admin-Confirmed']).toBe('sms-reminders-save');
    panel.draft.lower_order_switch=0;
    await panel.submit();
    expect(calls[2].headers['Idempotency-Key']).toBe(key);
    expect(calls[2].data).toEqual(calls[1].data);
    expect(calls[2].url).toBe('/serve/sms_config/save_basics');
    expect(emit).toHaveBeenCalledWith('saved');
    expect(panel.pending).toBeUndefined();
    await panel.load();
    auth.userInfo.id=42;
    expect(calls.at(-1).signal.aborted).toBe(true);
    expect(panel.form).toBeUndefined();
    expect(panel.draft).toEqual({});
  }finally{app.unmount();}
});
