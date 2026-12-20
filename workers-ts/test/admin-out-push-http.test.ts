import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { outAccount, systemAdmin, systemRole, systemMenus, systemLog } from '@/models/schema';
import { assertDelegablePermissions, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

import type { OutPushEnv } from '@/services/admin/OutPushTarget';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async orig => ({ ...await orig<typeof import('@/lib/di')>(), createAdminDatabaseSession: session }));
const root = '/adminapi/setting/system_out/', info = root+'info/7', probe = root+'text_out_url', save = root+'set_up/7';
const grant = 'external_push.manage', account = 'external_account.manage', manage = 'external_api.manage';
const base = manage + ',' + account, full = base + ',' + grant, other = full + ',user.view';
const denied = [full + ',order.view', base, grant, account+','+grant, manage+','+grant, base+',9841,9842'];
const owner = 'client-example', origin = 'https://partner.example.test';
const target = { id:7, appid:owner, client_id:'private-account', client_secret:'private-password+&/',
  token_url:origin+'/token', callbacks:{ user_update_push:origin+'/users', order_pay_push:origin+'/payments' } };
const ok = () => Response.json({ token_type:'Bearer', access_token:'private-access-token', expires_in:30 });
const network = vi.fn<typeof fetch>();
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async () => {
  vi.stubGlobal('fetch',network);
  f = await adminLegacyHttp([outAccount,systemLog],[full,other,...denied]);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({ divisionId:1 }).where(eq(systemAdmin.id,8102));
  await f.db.insert(systemMenus).values(['text_out_url','set_up/<id>'].map((path,i) => ({
    id:9841+i,authType:2,access:1,type:1,methods:i?'PUT':'POST',uniqueAuth:grant,apiUrl:'setting/system_out/'+path,
  })));
},30000);
afterAll(async () => { await f?.close(); vi.unstubAllGlobals(); });
beforeEach(async () => {
  network.mockReset().mockImplementation(async () => ok());
  (f.env as OutPushEnv).OUT_PUSH_TARGETS = JSON.stringify([target]);
  await f.exec('TRUNCATE out_account, system_log');
  await f.db.update(systemRole).set({ rules:full }).where(eq(systemRole.id,8100));
  await f.db.insert(outAccount).values([{ id:7,appid:owner,appsecret:'private-hash',rules:'[9]' },
    { id:8,appid:'another-shop',pushOpen:1,pushPassword:'private-password',pushTokenUrl:'https://private-host/path',status:2 }]);
});
async function call(url:string, body?:unknown, role:string|null=full, headers:Record<string,string>={}) {
  const method = body===undefined ? 'GET' : url.startsWith(root+'set_up/') ? 'PUT' : 'POST';
  const res = await f.request(url,role,method,typeof body==='string'?body:JSON.stringify(body),headers);
  expect(res.headers.get('cache-control')).toContain('no-store');
  const text = await res.text();
  expect(text).not.toMatch(/private-|partner\.example|push_password|client_secret|out_account|system_log|access_token|Authorization/iu);
  const result = JSON.parse(text);
  if(result.status!==200)expect(result.data).toBeNull();
  return result;
}
async function prepare(id=7) {
  const result = await call(root+'info/'+id);
  expect(result.status).toBe(200);
  const { request_id,revision,expires_at } = result.data.push_editor;
  return { id, request_id, revision, expires_at };
}
const state = () => f.db.select().from(outAccount).orderBy(outAccount.id);
const logs = () => f.db.select().from(systemLog).orderBy(systemLog.id);
const enable = { push_open:1,events:['order_pay_push'] };

it('verifies only the provisioned target, records selected callbacks and replays both receipts',async()=>{
  expect((await call(info)).data.push_editor).toMatchObject({push_open:0,delivery_active:false,
    available:['user_update_push','order_pay_push'],selected:[]});
  const form = await prepare(), body = {...form,...enable}, before = await state();
  expect((await call(save,body)).status).toBe(409);
  const tested = await call(probe,form);
  expect(tested).toMatchObject({status:200,data:{id:7,verified:true,replayed:false,request_id:form.request_id}});
  expect((await call(probe,form)).data.replayed).toBe(true);
  expect(network).toHaveBeenCalledExactlyOnceWith(target.token_url,expect.objectContaining({method:'POST',redirect:'manual',
    body:'grant_type=client_credentials',headers:expect.objectContaining({Authorization:'Basic '+btoa('private-account:private-password%2B%26%2F')})}));
  expect(await state()).toEqual(before);
  expect((await call(save,{...body,events:['order_create_push']})).status).toBe(409);
  const saved = await call(save,body);
  expect(saved).toMatchObject({status:200,data:{push_open:1,replayed:false,delivery_active:false}});
  expect((await call(save,body)).data.replayed).toBe(true);
  expect((await call(save,{...body,events:['user_update_push']})).status).toBe(409);
  expect((await call(info)).data.push_editor.selected).toEqual(['order_pay_push']);
  expect(await state()).toEqual([{...before[0],pushOpen:1,pushTokenUrl:target.token_url,orderPayPush:target.callbacks.order_pay_push},before[1]]);
  const audit = await logs();
  expect(audit.map(x=>x.type)).toEqual(['out_push_claim','out_push_probe','out_push_save']);
  expect(JSON.stringify(audit)).not.toMatch(/private-|partner\.example|private-account|client-example/);
  expect(network).toHaveBeenCalledTimes(1);
  await f.db.update(outAccount).set({status:2}).where(eq(outAccount.id,7));
  expect((await call(save,body)).status).toBe(409);
});

it('allows turning off an imported account without reading or overwriting legacy credentials',async()=>{
  delete (f.env as OutPushEnv).OUT_PUSH_TARGETS;
  const before = await state(), form = await prepare(8);
  expect((await call(probe,form)).status).toBe(503);
  expect((await call(root+'set_up/8',{...form,push_open:0,events:[]})).status).toBe(200);
  expect(await state()).toEqual([before[0],{...before[1],pushOpen:0}]);
  expect(network).not.toHaveBeenCalled();
});

it('isolates authority, actor, account, path, body and server configuration',async()=>{
  expect(requiredAdminPermission('POST',probe)).toBe(grant);
  expect(requiredAdminPermission('PUT',save)).toBe(grant);
  expect(()=>assertDelegablePermissions(new Set(base.split(',')),[grant])).toThrow();
  const form = await prepare(), before = await state();
  for(const role of [null,'customer',...denied]) {
    expect((await call(info,undefined,role)).data?.push_editor).toBeUndefined();
    expect((await call(probe,form,role)).status).not.toBe(200);
    expect((await call(save,{...form,...enable},role)).status).not.toBe(200);
  }
  for(const key of ['origin','sec-fetch-site','x-tenant-id','x-supplier-id','x-http-method-override','if-match'])
    expect((await call(probe,form,full,{[key]:'other'})).status).not.toBe(200);
  for(const patch of [{id:8},{push_token_url:origin},{push_password:'extra'},{expires_at:1},{revision:'a'.repeat(64)}])
    expect((await call(probe,{...form,...patch})).status).not.toBe(200);
  for(const path of [save+'?x=1',root+'set_up/8',root+'set_up/07',root+'set_up/%37'])
    expect((await call(path,{...form,push_open:0,events:[]})).status).not.toBe(200);
  expect((await call(probe,'{"id":7,'+JSON.stringify(form).slice(1))).status).not.toBe(200);
  expect((await call(probe,form,other)).status).toBe(409);
  for(const patch of [{appid:'mismatch'},{client_secret:'rotated-private-password'},{token_url:'http://foo.test/token'},
    {token_url:'https://127.0.0.1/token'},{token_url:'https://other.test/a'},{token_url:origin+'/token?x=1'}]){
    (f.env as OutPushEnv).OUT_PUSH_TARGETS=JSON.stringify([{...target,...patch}]);
    expect((await call(probe,form)).status).toBe(409);
  }
  expect(await state()).toEqual(before);
  expect(await logs()).toEqual([]);
  expect(network).not.toHaveBeenCalled();
});

it.each(['redirect','wrong token type','duplicate','oversize','transport','expiry'])('rejects %s and never retries automatically',async failure=>{
  const form = await prepare(), before = await state();
  network.mockImplementationOnce(async()=>{
    if(failure==='transport')throw Error('private-failure');
    if(failure==='redirect')return Response.redirect(origin+'/other');
    if(failure==='oversize')return Response.json({access_token:'x'.repeat(16385),token_type:'Bearer'});
    if(failure==='duplicate')return new Response('{"token_type":"Bearer","access_token":"a","access_token":"b"}',{headers:{'Content-Type':'application/json'}});
    return Response.json({token_type:failure==='expiry'?'Bearer':'other',access_token:'secret',expires_in:failure==='expiry'?0:60});
  });
  expect((await call(probe,form)).status).toBe(502);
  expect((await call(probe,form)).status).toBe(502);
  expect((await call(save,{...form,...enable})).status).toBe(409);
  expect(network).toHaveBeenCalledTimes(1);
  expect(await state()).toEqual(before);
});

it('rechecks authority after external I/O and fails closed for unknown results',async()=>{
  const form = await prepare();
  network.mockImplementationOnce(async()=>{
    await f.db.update(systemRole).set({rules:base}).where(eq(systemRole.id,8100));
    return ok();
  });
  expect((await call(probe,form)).status).not.toBe(200);
  await f.db.update(systemRole).set({rules:full}).where(eq(systemRole.id,8100));
  expect((await call(probe,form)).status).toBe(409);
  expect((await call(save,{...form,...enable})).status).toBe(409);
  expect(network).toHaveBeenCalledTimes(1);
  expect(await logs()).toHaveLength(1);
});

it.each(["UPDATE out_account SET appsecret='tamper' WHERE id=7","UPDATE out_account SET order_pay_push='tamper' WHERE id=7",'RETURN NULL'])('rolls back interference during save %s',async change=>{
  const form = await prepare(), before = await state();
  expect((await call(probe,form)).status).toBe(200);
  await f.exec(`CREATE FUNCTION alter_push() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN ${change}; RETURN NEW; END$$;
    CREATE TRIGGER alter_push BEFORE INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION alter_push()`);
  try { expect((await call(save,{...form,...enable})).status).not.toBe(200); }
  finally { await f.exec('DROP TRIGGER alter_push ON system_log; DROP FUNCTION alter_push()'); }
  expect(await state()).toEqual(before);
  expect(await logs()).toHaveLength(2);
});

it('refuses to probe without complete audit visibility and rejects a changed URL before commit',async()=>{
  const form = await prepare(), before = await state();
  await f.exec('ALTER TABLE system_log ENABLE ROW LEVEL SECURITY');
  try { expect((await call(probe,form)).status).toBe(503); }
  finally { await f.exec('ALTER TABLE system_log DISABLE ROW LEVEL SECURITY'); }
  expect(network).not.toHaveBeenCalled();
  expect((await call(probe,form)).status).toBe(200);
  await f.exec(`CREATE FUNCTION change_target() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN NEW.push_token_url='private-host'; RETURN NEW; END$$;
    CREATE TRIGGER change_target BEFORE UPDATE ON out_account FOR EACH ROW EXECUTE FUNCTION change_target()`);
  try { expect((await call(save,{...form,...enable})).status).toBe(409); }
  finally { await f.exec('DROP TRIGGER change_target ON out_account; DROP FUNCTION change_target()'); }
  expect(await state()).toEqual(before);
  expect(await logs()).toHaveLength(2);
});

it('binds the two historical settings calls to the reviewed desktop client',()=>{
  const proof = JSON.parse(readFileSync('audit/pc-base-author-source-binding-20261028.json','utf8'));
  const js = proof.PHP_sources.find((row:{file:string})=>row.file==='view/admin/src/api/setting.js').raw_utf8;
  expect(createHash('sha256').update(js).digest('hex')).toBe('e1f1fe9d8889821e5b9b3ae95dd843168d142620a3fd783868f980474cb011f3');
  const lines=js.split('\n').map((line:string)=>line.trim());
  expect(lines.slice(875,882)).toEqual(['export function setUpPush(data) {','return request({',
    'url: `setting/system_out/set_up/${data.id}`,','method: "put",','data,','});','}']);
  expect(lines.slice(888,895)).toEqual(['export function textOutUrl(data) {','return request({',
    'url: `setting/system_out/text_out_url`,','method: "post",','data,','});','}']);
});

it('exercises the Vue editor through Axios, including both lost responses and a session change', async () => {
  const admin = resolve(import.meta.dirname, '../../view/admin-ts');
  const require = createRequire(resolve(admin, 'package.json'));
  const { parse, compileScript, compileTemplate } = require('@vue/compiler-sfc');
  const filename = resolve(admin, 'src/components/OutPushSettings.vue');
  const { descriptor, errors } = parse(readFileSync(filename, 'utf8'), { filename });
  expect(errors).toEqual([]);
  const script = compileScript(descriptor, { id: 'storage-creation' });
  expect(compileTemplate({ source: descriptor.template.content, filename, id: 'storage-creation',
    compilerOptions: { bindingMetadata: script.bindings } }).errors).toEqual([]);
  const bundle = await build({ absWorkingDir: admin, bundle: true, platform: 'node', format: 'cjs',
    alias: { '@': resolve(admin, 'src') }, write: false, external: ['axios', 'vue'],
    define: { 'import.meta.env.DEV': 'false' },
    stdin: { loader: 'ts', resolveDir: resolve(filename, '..'), contents: script.content + "\nexport { default as http } from '@/utils/request';" } });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', bundle.outputFiles[0].text)(require, module, module.exports);
  const { default: component, http } = module.exports as {
    default: { setup(props: object, context: object): any };
    http: { getUri(config: unknown): string; defaults: { adapter?: (config: any) => Promise<unknown> } };
  };
  const { createRenderer } = require('vue');
  const renderer = createRenderer({
    createComment: () => ({}), insert() {}, remove() {}, parentNode: () => null, nextSibling: () => null,
  });

  let view: ReturnType<typeof component.setup>;
  const emit = vi.fn();
  const app = renderer.createApp({ setup() { view = component.setup({}, { expose() {}, emit }); return () => null; } });
  let token = 'fixture-session';
  vi.stubGlobal('localStorage',{ getItem:(key:string) => key==='admin_token' ? token : JSON.stringify({
    userInfo:{ id:8100, level:1, division_id:0 }, uniqueAuth:full.split(','), menus:[],
  }) });
  vi.stubGlobal('window',new EventTarget());
  const requests: string[] = [], writes: string[] = [];
  http.defaults.adapter = async config => {
    const url = http.getUri(config);
    requests.push(config.method+' '+url);
    expect(config.headers['Authori-zation']).toBe('Bearer fixture-session');
    const data = await call(url,config.data);
    if(config.method !== 'get') {
      writes.push(config.data);
      if(writes.length === 1 || writes.length === 3) throw Error('Synthetic lost receipt');
    }
    return { config, data, status:200, headers:{} };
  };
  try {
    app.mount({});
    const row = {id:7,appid:owner};
    await view.open(row);
    expect(view.editor.value?.available).toEqual(['user_update_push','order_pay_push']);
    await view.verify();
    expect(view.verified.value).toBe(false);
    await view.verify();
    expect(view.verified.value).toBe(true);
    await view.submit(['order_pay_push']);
    expect(view.pending.value).toEqual(['order_pay_push']);
    await view.submit(['user_update_push']);
    expect(writes[1]).toEqual(writes[0]);
    expect(writes[3]).toEqual(writes[2]);
    expect((await state())[0]).toMatchObject({pushOpen:1,orderPayPush:target.callbacks.order_pay_push,userUpdatePush:''});
    expect(emit).toHaveBeenCalledExactlyOnceWith('saved');
    expect(network).toHaveBeenCalledTimes(1);
    await view.open(row);
    token='different';
    await view.submit([]);
    expect(view.opened.value).toBe(false);
    expect(requests).toEqual(['get '+info,'post '+probe,'post '+probe,'put '+save,'put '+save,'get '+info]);
  } finally {
    app.unmount();
    vi.unstubAllGlobals();
  }
});
