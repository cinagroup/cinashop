import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { afterEach, expect, it, vi } from 'vitest';

async function mount() {
  const root = resolve(import.meta.dirname, '../../view/admin-ts'), name = 'LevelTasks';
  const props = { level: 3, disabled: false };
  const require = createRequire(resolve(root, 'package.json'));
  const { parse, compileScript, compileTemplate } = require('@vue/compiler-sfc');
  const filename = resolve(root, 'src/components/LevelTasks.vue');
  expect(readFileSync(resolve(root,'src/pages/level/LevelList.vue'),'utf8')).toContain('<LevelTasks');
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
  auth.uniqueAuth = ['level.view','level_task.view'];
  app.mount({});
  return { app, auth, panel, emit, http, confirm, error };
}
afterEach(() => vi.unstubAllGlobals());

it('binds every task write to the reviewed ordinary level and cancels on account change',async () => {
  vi.stubGlobal('localStorage',{getItem:(key:string) => key === 'admin_token' ? 'session' : null});
  const confirm = vi.fn(() => true);
  vi.stubGlobal('window',{confirm});
  const { panel, auth, app, http } = await mount();
  const values = {id:4,level_id:3,task_type:'ConsumptionFrequency',number:5,sort:1,is_show:1,is_must:1,illustrate:''};
  const row = {...values,name:'消费5次',active:0,archived:0};
  const version = 'a'.repeat(64), calls: any[] = [];
  http.defaults.adapter = async (config:any) => {
    calls.push(config);
    const data = config.method === 'get' ? {level_id:3,version,values:{...row},list:[{...row}],count:1} :
      {id:4,level_id:3,committed:true};
    return { config, status:200, data:{status:200,data} };
  };
  try {
    panel.open();
    await vi.waitFor(() => expect(panel.data?.count).toBe(1));
    expect(panel.manage).toBe(false);
    await panel.change(panel.data.list[0],'remove');
    expect(calls).toHaveLength(1);
    auth.uniqueAuth = ['level.view','level.manage','level_task.view','level_task.manage'];
    panel.open();
    await vi.waitFor(() => expect(panel.data?.count).toBe(1));
    const old = panel.data.list[0];
    await panel.edit(4);
    expect(calls.at(-1).params).toEqual({id:4,level_id:3});
    panel.form.values.sort=9;
    confirm.mockReturnValueOnce(false);
    await panel.save();
    expect(calls.at(-1).method).toBe('get');
    await Promise.all([panel.save(),panel.save()]);
    await panel.change(old,'remove');
    for (const action of ['sort','show','must','remove']) await panel.change(panel.data.list[0],action);
    const writes = calls.filter(x => x.method !== 'get');
    expect(writes.map(x => [x.method,x.url,x.headers['X-Admin-Confirmed']])).toEqual([
      ['post','/user/user_level/save_task','level-task-save'],
      ['put','/user/user_level/set_task/4','level-task-field'],
      ['put','/user/user_level/set_task_show/4/0','level-task-show'],
      ['put','/user/user_level/set_task_must/4/0','level-task-must'],
      ['delete','/user/user_level/delete_task/4','level-task-remove'],
    ]);
    expect(JSON.parse(writes[0].data)).toEqual({...values,sort:9});
    expect(JSON.parse(writes[1].data)).toEqual({field:'sort',value:2});
    expect(writes.slice(2).every(x => x.data===undefined)).toBe(true);
    expect(writes.every(x => x.headers['If-Match']==='"'+version+'"')).toBe(true);
    auth.userInfo.id=82;
    expect(panel.opened).toBe(false);
    expect(panel.data).toBeNull();
    expect(calls[1].signal.aborted).toBe(true);
  } finally { app.unmount(); }
});
