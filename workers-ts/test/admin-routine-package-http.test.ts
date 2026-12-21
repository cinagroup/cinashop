import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { systemAdmin, systemConfig, systemLog, systemMenus, systemRole } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { WECHAT_ROUTINE_VIEW_SEED } from '@/services/admin/AdminWechatRoutinePermissionBinding';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { open } = vi.hoisted(() => ({open:vi.fn()}));
vi.mock('@/lib/di', async original => ({
  ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession:open,
}));

const root = '/adminapi/app/routine/', info = root+'info', download = root+'download';
const view = 'routine_package.view', grant = 'routine_package_download.manage';
const viewer = '1346,'+view, full = viewer+','+grant, other = full+',user.view', division = full+',order.view';
const denied = ['1346','1346,1347,1348','1346,315',view+','+grant,'wechat_routine.view,'+view+','+grant,division];
const appId = 'wx0123456789abcdef';
const digest = (data:string|Uint8Array) => createHash('sha256').update(data).digest('hex');
// Two ZIPs containing only a synthetic app.json, with live set to 0 and 1.
const files = [
  'UEsDBBQAAAAAAAAAIQBtzBaKJQAAACUAAAAIAAAAYXBwLmpzb257InBhZ2VzIjogWyJwYWdlcy9pbmRleCJdLCAibGl2ZSI6IDB9UEsBAhQDFAAAAAAAAAAhAG3MFoolAAAAJQAAAAgAAAAAAAAAAAAAAIABAAAAAGFwcC5qc29uUEsFBgAAAAABAAEANgAAAEsAAAAAAA==',
  'UEsDBBQAAAAAAAAAIQAs/Q2TJQAAACUAAAAIAAAAYXBwLmpzb257InBhZ2VzIjogWyJwYWdlcy9pbmRleCJdLCAibGl2ZSI6IDF9UEsBAhQDFAAAAAAAAAAhACz9DZMlAAAAJQAAAAgAAAAAAAAAAAAAAIABAAAAAGFwcC5qc29uUEsFBgAAAAABAAEANgAAAEsAAAAAAA==',
].map(s=>new Uint8Array(Buffer.from(s,'base64')));
const manifest = {app_id:appId,version:'2.1.0',packages:files.map((data,live)=>({live,sha256:digest(data),bytes:data.length}))};
const keys = manifest.packages.map(entry=>`routine-source/${appId}/${entry.live ? 'live' : 'standard'}/${entry.sha256}.zip`);
const head = vi.fn(async (key:string)=>({key,size:files[keys.indexOf(key)].length}));
function file(key:string,data=files[keys.indexOf(key)]) {
  return {key,size:files[keys.indexOf(key)].length,body:new ReadableStream({start(c){c.enqueue(data);c.close();}})};
}
const get = vi.fn(async (key:string)=>file(key));
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
const logs = ()=>f.db.select().from(systemLog);
const setManifest = (value:unknown) => Object.assign(f.env,{ROUTINE_SOURCE_MANIFEST:JSON.stringify(value)});
const name = (value:string)=>f.db.update(systemConfig).set({value}).where(eq(systemConfig.menuName,'routine_name'));
const revoke = ()=>f.db.update(systemRole).set({rules:viewer}).where(eq(systemRole.id,8100));

beforeAll(async ()=>{
  vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('Unexpected provider I/O'));
  f = await adminLegacyHttp([systemConfig,systemLog],[full,viewer,other,...denied]);
  open.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({divisionId:3}).where(eq(systemAdmin.id,8103+denied.indexOf(division)));
  await f.db.insert(systemMenus).values([{...WECHAT_ROUTINE_VIEW_SEED,menuName:'小程序配置'},
    {id:1347,authType:2,apiUrl:'app/routine/info',methods:'GET',uniqueAuth:view},
    {id:1348,authType:2,apiUrl:'app/routine/download',methods:'POST',uniqueAuth:grant}]);
  await f.db.insert(systemConfig).values(Object.entries({
    routine_appId:appId,routine_appsecret:'private-secret',routine_name:'合成小程序',routine_auth_type:['1','2'],
    routine_contact_type:0,store_user_avatar:'1',
  }).map(([menuName,value])=>({menuName,value:JSON.stringify(value),isStore:0})));
  await f.db.insert(systemConfig).values({menuName:'routine_appId',value:'private-other',isStore:1});
},30000);
beforeEach(async ()=>{
  get.mockReset(); head.mockReset();
  setManifest(manifest);
  Object.assign(f.env,{ROUTINE_SOURCE_PACKAGES:{get,head}});
  await f.db.delete(systemLog);
  await name('"合成小程序"');
  await f.db.update(systemRole).set({rules:full}).where(eq(systemRole.id,8100));
});
afterAll(async ()=>{
  try {expect(fetch).not.toHaveBeenCalled();} finally {vi.restoreAllMocks();await f?.close();}
});
async function json(path=info,role:string|null=full,body?:unknown,headers?:Record<string,string>) {
  const response = await f.request(path,role,body===undefined?'GET':'POST',
    typeof body==='string'?body:body===undefined?undefined:JSON.stringify(body),headers);
  expect(response.headers.get('cache-control')).toContain('private, no-store');
  const raw = await response.text();
  expect(raw).not.toMatch(/private-|routine-source|secret|SELECT |system_config|Bearer|PK\x03/i);
  return JSON.parse(raw);
}
it('binds the separate old page and download calls and requires the exact view menu plus independent grants',async ()=>{
  const source = JSON.parse(readFileSync('audit/wechat-menu-author-source-binding-20261027.json','utf8'))
    .PHP_sources.find((row:{file:string})=>row.file==='view/admin/src/api/app.js').raw_utf8;
  expect(digest(source)).toBe('4920b8753ee5d840462a9187a846fd48131064a8bec504c91ea9773c3e0bd4ba');
  expect(source.split('\n').slice(155,175).join('\n')).toMatch(/routineDownload \(data\)[\s\S]+app\/routine\/download[\s\S]+routineInfo \(\)[\s\S]+app\/routine\/info/);
  expect(requiredAdminPermission('GET',info)).toBe(view);
  expect(requiredAdminPermission('POST',download)).toBe(grant);
  expect(requiredAdminPermission('GET',download)).toBeNull();
  expect(requiredAdminPermission('POST',info)).toBeNull();
  expect(requiredAdminPermission('GET',root+'11')).toBe('routine_template.view');
  for (const role of [null,'customer',...denied]) {
    expect((await json(info,role)).status,role ?? 'anonymous').not.toBe(200);
    expect((await json(download,role,{revision:'0'.repeat(64),live:0})).status).not.toBe(200);
  }
  expect(head).not.toHaveBeenCalled();
  const response = await json(info,viewer);
  expect(response).toMatchObject({status:200,data:{...manifest,routine_name:'合成小程序',routine_contact_type:0,
    store_user_avatar:1,routine_auth_type:[1,2],revision:expect.stringMatching(/^[a-f0-9]{64}$/)}});
  expect(head.mock.calls).toEqual(keys.map(key=>[key]));
  expect((await json(download,viewer,{revision:response.data.revision,live:0})).status).not.toBe(200);
  expect(get).not.toHaveBeenCalled();
  expect(await logs()).toEqual([]);
});
it('rejects cross-site, stale, substituted, duplicated and out-of-scope requests without fetching bytes',async ()=>{
  for (const key of ['x-supplier-id','x-admin-id','sec-fetch-site','range','purpose','x-http-method-override','origin'])
    expect((await json(info,full,undefined,{[key]:'other'})).status).toBe(400);
  expect((await json(info+'?live=1')).status).toBe(400);
  const {revision} = (await json()).data;
  const body = {revision,live:1};
  for (const bad of [{...body,key:keys[0]},{...body,app_id:appId},{...body,live:'1'}, {revision}, {live:1},
    '{"live":0,"live":1,"revision":"'+revision+'"}','x'.repeat(513)])
    expect((await json(download,full,bad)).status).toBe(400);
  expect((await json(download,other,body)).status).toBe(409);
  await name('"合成小程序"');
  expect((await json(download,full,body)).status).toBe(409);
  setManifest({...manifest,packages:[manifest.packages[0]]});
  expect((await json(download,full,{revision:(await json()).data.revision,live:1})).status).toBe(400);
  expect(get).not.toHaveBeenCalled();
});
it('refuses foreign accounts, shared or missing storage, ambiguous variants and unavailable objects',async ()=>{
  for (const bad of [{...manifest,app_id:'wxaaaaaaaaaaaaaaaa'},{...manifest,version:'../bad'},
    {...manifest,packages:[manifest.packages[0],manifest.packages[0]]},{...manifest,token:'private-token'},{}]) {
    setManifest(bad);
    expect((await json()).status).toBe(503);
  }
  setManifest(manifest);
  Object.assign(f.env,{ROUTINE_SOURCE_PACKAGES:undefined});
  expect((await json()).status).toBe(503);
  const bucket = {get,head};
  Object.assign(f.env,{ROUTINE_SOURCE_PACKAGES:bucket,ASSETS_BUCKET:bucket});
  expect((await json()).status).toBe(503);
  expect(head).not.toHaveBeenCalled();
  Object.assign(f.env,{ASSETS_BUCKET:undefined});
  head.mockResolvedValueOnce({key:keys[1],size:files[0].length});
  expect((await json()).status).toBe(503);
  head.mockRejectedValueOnce(Error('private-bucket'));
  expect((await json()).status).toBe(503);
  expect(get).not.toHaveBeenCalled();
});
it('checks content digest, length, active configuration and live access after storage I/O before allowing delivery',async ()=>{
  const body = {revision:(await json()).data.revision,live:0};
  for (const bytes of [files[1],files[0].slice(1),new Uint8Array(files[0].length+1)]) {
    get.mockResolvedValueOnce(file(keys[0],bytes));
    expect((await json(download,full,body)).status).toBe(503);
  }
  get.mockImplementationOnce(async key=>{await name('"改名"');return file(key);});
  expect((await json(download,full,body)).status).toBe(409);
  body.revision = (await json()).data.revision;
  get.mockImplementationOnce(async key=>{await revoke();return file(key);});
  expect((await json(download,full,body)).status).not.toBe(200);
  expect(await logs()).toEqual([]);
});
it('cancels pending object reads on deadline and never logs a delivery',async ()=>{
  const body = {revision:(await json()).data.revision,live:0};
  const cancel = vi.fn();
  const schedule = globalThis.setTimeout;
  const timer = vi.spyOn(globalThis,'setTimeout').mockImplementation(((callback:()=>void,wait:number,...args:unknown[]) =>
    Reflect.apply(schedule,globalThis,[callback,wait===15000 ? 10 : wait,...args])) as typeof setTimeout);
  try {
    get.mockImplementationOnce(async key=>({key,size:files[0].length,body:new ReadableStream({cancel})}));
    expect((await json(download,full,body)).status).toBe(503);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(await logs()).toEqual([]);
  } finally {timer.mockRestore();}
});
it('withholds bytes when the delivery audit cannot commit',async ()=>{
  const body = {revision:(await json()).data.revision,live:1};
  await f.exec(`CREATE FUNCTION lose_package_log() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END $$;
    CREATE TRIGGER lose_package_log BEFORE INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION lose_package_log();`);
  try {expect((await json(download,full,body)).status).not.toBe(200);}
  finally {await f.exec('DROP TRIGGER lose_package_log ON system_log; DROP FUNCTION lose_package_log()');}
  expect(get).toHaveBeenCalledTimes(1);
  expect(await logs()).toEqual([]);
});
it('delivers both approved ZIPs via the Admin client and rejects switched responses and late sessions',async ()=>{
  const bundle = await build({entryPoints:['../view/admin-ts/src/api/routinePackage.ts'],bundle:true,
    external:['@/utils/request','@/utils/auth'],write:false,platform:'node',format:'cjs'});
  const module = {exports:{} as {routineInfo():Promise<unknown>;routineDownload(page:unknown,live:number):Promise<{name:string;blob:Blob}>}};
  let session='one', swap=false, corrupt=false;
  vi.stubGlobal('localStorage',{getItem:()=>session});
  try {
    new Function('module','require',bundle.outputFiles[0].text)(module,(name:string)=>{
      if (name==='@/utils/auth') return {getToken:()=>session};
      expect(name).toBe('@/utils/request');
      return {get:(url:string)=>json('/adminapi'+url),getData:async (promise:Promise<{status:number;data:unknown}>)=>{
        const result = await promise;
        expect(result.status).toBe(200);
        return result.data;
      },post:async (url:string,body:{live:number},options:{transformResponse:((value:ArrayBuffer,headers:Record<string,string>)=>unknown)[]})=>{
        const resp = await f.request('/adminapi'+url,full,'POST',JSON.stringify(body));
        expect(resp.headers.get('cache-control')).toContain('private, no-store');
        expect(resp.headers.get('content-type')).toBe('application/zip');
        expect(resp.headers.get('content-disposition')).toContain(body.live ? 'live.zip' : 'standard.zip');
        const data = await resp.arrayBuffer();
        if (swap) session = 'two';
        if (corrupt) new Uint8Array(data)[0] = 1;
        return options.transformResponse[0](data,{'content-type':'application/zip'});
      }};
    });
    const page = await module.exports.routineInfo();
    for (const live of [0,1]) {
      const result = await module.exports.routineDownload(page,live);
      expect(result.name).toBe('routine-2.1.0-'+(live?'live':'standard')+'.zip');
      expect(new Uint8Array(await result.blob.arrayBuffer())).toStrictEqual(files[live]);
    }
    expect(get.mock.calls).toEqual(keys.map(key=>[key]));
    const rows = await logs();
    expect(rows).toHaveLength(2);
    expect(rows.every(r=>r.type==='routine_package' && r.adminId===8100)).toBe(true);
    expect(JSON.stringify(rows)).not.toContain(appId);
    corrupt = true;
    await expect(module.exports.routineDownload(page,0)).rejects.toThrow('小程序包校验失败');
    corrupt = false; swap = true;
    await expect(module.exports.routineDownload(page,1)).rejects.toThrow('登录状态已变化');
  } finally {vi.unstubAllGlobals();}
});
