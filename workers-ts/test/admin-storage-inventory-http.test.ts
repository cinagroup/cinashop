import { sql } from 'drizzle-orm';
import { INSTALL_INVENTORY } from '@/migrations/adminStorageInventory';
import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { afterAll,afterEach,beforeAll,beforeEach,expect,it,vi } from 'vitest';
import { systemAttachment,systemLog,systemMenus,systemStorage } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const {open}=vi.hoisted(()=>({open:vi.fn()}));
vi.mock('@/lib/di',async original=>({...await original<typeof import('@/lib/di')>(),createAdminDatabaseSession:open}));
const path='/adminapi/setting/config/storage/synch/';
const grant='storage_sync.manage',manager='attachment.manage',full=manager+','+grant;
const denied=[manager,grant,manager+',9193',manager+',storage_create.manage,storage_status.manage',full+',user.view'];
const bindings={QINIU_INVENTORY_ACCESS_KEY:'SyntheticKey123',QINIU_INVENTORY_SECRET_KEY:'SyntheticQiniu',
  OSS_INVENTORY_ACCESS_KEY:'SyntheticOss123',OSS_INVENTORY_SECRET_KEY:'SyntheticSecret',
  COS_INVENTORY_ACCESS_KEY:'SyntheticCos123',COS_INVENTORY_SECRET_KEY:'SyntheticSecret'};
const bucket={get:vi.fn(),put:vi.fn(),delete:vi.fn(),list:vi.fn()};
const remote=vi.fn<typeof fetch>();
const qiniu=(name='new-space')=>Response.json([{name,info:{region:'z0',private:1}},{name:'a-space',info:{region:'z1'}}]);
const xml=(cos:boolean)=>new Response('<ListAllMyBucketsResult><Owner><ID>'+
  (cos?'qcs::cam::uin/100000000001:uin/100000000001':'100000000001')+
  '</ID></Owner><IsTruncated>false</IsTruncated><Buckets><Bucket><Name>'+
  (cos?'cos-data-1250000000':'oss-data')+'</Name><Location>'+(cos?'ap-beijing':'oss-cn-beijing')+
  '</Location></Bucket></Buckets></ListAllMyBucketsResult>');
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async()=>{
  f=await adminLegacyHttp([systemStorage,systemAttachment,systemLog],[full,...denied]);
  open.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values({id:9193,type:1,authType:2,access:1,methods:'PUT',
    apiUrl:'setting/config/storage/synch/:type',uniqueAuth:grant});
  await f.exec('update system_admin set division_id=1 where id=8105');
},30000);
beforeEach(async()=>{
  Object.assign(f.env,bindings,{ASSETS_BUCKET:bucket});
  vi.stubGlobal('fetch',remote.mockReset().mockImplementation(async input=>{
    if(String(input)==='https://uc.qiniuapi.com/v2/bucketInfos')return qiniu();
    if(String(input)==='https://oss-cn-hangzhou.aliyuncs.com/')return xml(false);
    if(String(input)==='https://service.cos.myqcloud.com/?max-keys=1000')return xml(true);
    throw Error('unexpected request');
  }));
  await f.exec(`truncate system_storage,system_attachment,system_log restart identity;
    update system_role set rules='${full}' where id=8100;
    insert into system_storage(name,type,domain,access_key) values('old-space',2,'private.example.com','LegacyKey');
    insert into system_attachment(name,image_type) values('not touched',8)`);
});
afterEach(()=>{vi.unstubAllGlobals();for(const fn of Object.values(bucket))expect(fn).not.toHaveBeenCalled();});
afterAll(async()=>{await f?.close();});
function headers(type:string,key:string,tag?:string) {
  return {'Idempotency-Key':key,'X-Admin-Confirmed':['storage-sync',type,tag??'preview',key].join(':'),
    ...(tag?{'If-Match':'"'+tag+'"'}:{})};
}
async function call(type='2',key:string=crypto.randomUUID(),tag?:string,role:string|null=full,extra:Record<string,string>={},body?:string){
  expect(globalThis.fetch).toBe(remote);
  const res=await f.request(path+type,role,'PUT',body,{...headers(type,key,tag),...extra});
  expect(res.headers.get('cache-control')).toContain('no-store');
  const text=await res.text();
  expect(text).not.toMatch(/Synthetic|LegacyKey|private.example|secret_key|access_key|INSERT INTO|system_storage|100000000001/iu);
  return JSON.parse(text);
}
async function state(){
  return [await f.db.select().from(systemStorage).orderBy(systemStorage.id),
    await f.db.select().from(systemAttachment),await f.db.select().from(systemLog)] as const;
}

it.each(['2','3','4'])('synchronizes only verified space names and regions for type %s and never changes R2',async type=>{
  const key=crypto.randomUUID(),before=await state();
  const items=type==='2'?[{name:'a-space',region:'z1'},{name:'new-space',region:'z0'}]:
    type==='3'?[{name:'oss-data',region:'oss-cn-beijing'}]:[{name:'cos-data-1250000000',region:'ap-beijing'}];
  const preview=await call(type,key);
  expect(preview).toMatchObject({status:200,data:{preview:true,request_id:key,type:Number(type),runtime_authority:false,
    total:items.length,additions:items}});
  expect(await state()).toEqual(before);
  const tag=preview.data.revision;
  const saved=await call(type,key,tag);
  expect(saved).toMatchObject({status:200,data:{preview:false,request_id:key,runtime_authority:false,
    added:items.length,total:items.length,replayed:false}});
  const after=await state();
  expect(after[0][0]).toEqual(before[0][0]);
  expect(after[1]).toEqual(before[1]);
  expect(after[2]).toHaveLength(1);
  expect(JSON.stringify(after[2])).not.toMatch(/Synthetic|LegacyKey|a-space|oss-data|cos-data/);
  expect(after[0].slice(1)).toMatchObject(items.map(row=>({...row,type:Number(type),status:0,isDelete:0,accessKey:'',
    domain:'',cname:'',acl:'unknown',isSsl:0})));
  expect(await call(type,key,tag)).toMatchObject({status:200,data:{replayed:true,added:items.length}});
  expect(await state()).toEqual(after);
  expect(remote).toHaveBeenCalledTimes(2);
  expect(await call(type)).toMatchObject({status:200,data:{additions:[]}});
  await f.exec("update system_storage set region='changed' where id=2");
  expect((await call(type,key,tag)).status).toBe(409);
});
it('requires the named grant, current platform actor, exact empty PUT and trusted account',async()=>{
  expect(requiredAdminPermission('PUT',path+'2')).toBe(grant);
  expect(requiredAdminPermission('GET',path+'2')).toBeNull();
  for(const role of denied)expect((await call('2',undefined,undefined,role)).status).toBe(ApiErrorCode.ERR_AUTH);
  expect((await call('2',undefined,undefined,null)).status).not.toBe(200);
  for(const type of ['1','02','%32','5','2?tenant=4'])expect((await call(type)).status).toBe(400);
  for(const extra of [{'x-admin-id':'3'},{'x-store-id':'1'},{'If-Match':'*'},{Origin:'https://elsewhere.example'},
    {'X-Admin-Confirmed':'yes'},{'x-http-method-override':'GET'}] as Record<string,string>[])
    expect((await call('2',undefined,undefined,full,extra)).status).toBe(400);
  expect((await call('2',undefined,undefined,full,{},'{}')).status).toBe(400);
  Object.assign(f.env,{QINIU_INVENTORY_ACCESS_KEY:''});
  expect((await call()).status).toBe(503);
  expect(remote).not.toHaveBeenCalled();
});
it('rejects partial inventories, stale local/remote versions, references and removed names',async()=>{
  remote.mockResolvedValueOnce(qiniu('a-space'));
  expect((await call()).status).toBe(503);
  const key=crypto.randomUUID(),tag=(await call('2',key)).data.revision;
  remote.mockResolvedValueOnce(qiniu('changed'));
  expect((await call('2',key,tag)).status).toBe(409);
  await f.exec("update system_storage set name=name");
  expect((await call('2',key,tag)).status).toBe(409);
  await f.exec("insert into system_storage(type,name,region,is_delete) values(2,'a-space','z1',1)");
  expect((await call()).status).toBe(409);
  await f.exec("insert into system_attachment(name,image_type) values('legacy',2)");
  const count=remote.mock.calls.length;
  expect((await call()).status).toBe(409);
  expect(remote).toHaveBeenCalledTimes(count);
  expect((await state())[2]).toHaveLength(0);
});
it('rechecks authority and account outside the network call and rolls back a failed audit',async()=>{
  const key=crypto.randomUUID(),tag=(await call('2',key)).data.revision;
  remote.mockImplementationOnce(async()=>{await f.exec("update system_role set rules='' where id=8100");return qiniu();});
  expect((await call('2',key,tag)).status).toBe(ApiErrorCode.ERR_AUTH);
  await f.exec("update system_role set rules='"+full+"' where id=8100");
  remote.mockImplementationOnce(async()=>{Object.assign(f.env,{QINIU_INVENTORY_SECRET_KEY:'rotated-secret'});return qiniu();});
  expect((await call()).status).toBe(409);
  Object.assign(f.env,bindings);
  const before=await state();
  await f.exec(`create function stop_inventory() returns trigger language plpgsql as $$
    begin raise exception 'private.example.com'; end $$;
    create trigger test_inventory before insert on system_log for each row execute function stop_inventory()`);
  try{expect((await call('2',key,tag)).status).toBe(503);}
  finally{await f.exec('drop trigger test_inventory on system_log;drop function stop_inventory()');}
  expect(await state()).toEqual(before);
});

it('reuses the reviewed request after a lost receipt and prevents confirmation across sessions',async()=>{
  const admin = resolve(import.meta.dirname, '../../view/admin-ts');
  const require = createRequire(resolve(admin, 'package.json'));
  const { parse, compileScript, compileTemplate } = require('@vue/compiler-sfc');
  const filename = resolve(admin, 'src/components/StorageInventory.vue');
  const { descriptor, errors } = parse(readFileSync(filename, 'utf8'), { filename });
  expect(errors).toEqual([]);
  const script = compileScript(descriptor, { id: 'inventory' });
  expect(compileTemplate({ source: descriptor.template.content, filename, id: 'inventory',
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

const sent:Record<string,string>[]=[];
  http.defaults.adapter=async config=>{
    expect(globalThis.fetch).toBe(remote);
    expect(config.data).toBeUndefined();
    expect(config.method).toBe('put');
    expect(http.getUri(config)).toBe(path+'2');
    const headers:Record<string,string>={};
    for(const name of ['Idempotency-Key','X-Admin-Confirmed','If-Match']){
      const value=config.headers.get(name);
      if(value)headers[name]=value;
    }
    sent.push(headers);
    const data=await (await f.request(http.getUri(config),full,'PUT',undefined,headers)).json();
    if(sent.length===2)throw Error('lost confirmation');
    return {config,data,status:200,headers:{}};
  };
  try {
    app.mount({});
    await view.load();
    expect(view.review.value?.additions.map((row:{name:string})=>row.name)).toEqual(['a-space','new-space']);
    await view.submit();
    expect(view.retry.value).toBe(true);
    expect(emit).not.toHaveBeenCalled();
    const committed=await state();
    expect(committed[0]).toHaveLength(3);
    expect(committed[2]).toHaveLength(1);
    await view.submit();
    expect(emit).toHaveBeenCalledWith('changed');
    expect(view.review.value).toBeUndefined();
    expect(sent).toHaveLength(3);
    expect(sent[1]).toEqual(sent[2]);
    expect(sent[1]['Idempotency-Key']).toBe(sent[0]['Idempotency-Key']);
    expect(remote).toHaveBeenCalledTimes(2);
    expect(await state()).toEqual(committed);
    remote.mockResolvedValueOnce(qiniu('additional-space'));
    await view.load();
    expect(view.review.value?.additions).toEqual([{name:'additional-space',region:'z0'}]);
    token='another-session';
    await view.submit();
    expect(sent).toHaveLength(4);
    expect(emit).toHaveBeenCalledTimes(1);
    expect(await state()).toEqual(committed);
  } finally {app.unmount();}
});
it('allows a read-only catalog role to append only through the exact restricted routine',async()=>{
  const [db]=await f.db.execute(sql`select current_database() as name`);
  await f.exec(`create role inventory_owner nologin;
    create role inventory_runtime nologin;
    grant create on database "${db.name}" to inventory_owner;
    grant select,insert,update on system_storage to inventory_owner;
    grant usage on sequence system_storage_id_seq to inventory_owner;
    grant select on system_attachment to inventory_owner;
    grant select,update on system_admin,system_role,system_attachment to inventory_runtime;
    grant select on system_storage,system_menus to inventory_runtime;
    grant select,insert on system_log to inventory_runtime;
    grant usage on sequence system_log_id_seq to inventory_runtime;`);
  const key=crypto.randomUUID();
  async function attempt(tag?:string){
    await f.exec('set role inventory_runtime');
    try {return await call('2',key,tag);}
    finally {await f.exec('reset role');}
  }
  const before=await state();
  expect((await attempt()).status).toBe(503);
  expect(remote).not.toHaveBeenCalled();
  await f.exec(`begin; set local role inventory_owner;
    ${INSTALL_INVENTORY}
    grant usage on schema cinashop_inventory to inventory_runtime;
    grant execute on function cinashop_inventory.append_v1(integer,jsonb,integer) to inventory_runtime;
    commit;`);
  await f.exec('set role inventory_runtime');
  try{
    await expect(f.exec("insert into system_storage(name) values('fake-space')")).rejects.toThrow();
    await expect(f.exec('update system_storage set status=1')).rejects.toThrow();
    await expect(f.exec("select cinashop_inventory.append_v1(2,'[]',0)")).rejects.toThrow();
  }finally{await f.exec('reset role');}
  const item={name:'allowed-space',region:'z0'};
  for(const rows of [[{...item,access_key:'never'}],[{...item,status:1}],[item,item],
    [{...item,name:'old-space'}],[{...item,name:'Bad'}],[{name:'some-name'}]]) {
    await f.exec(`begin;set local role inventory_runtime;
      lock table only public.system_admin, only public.system_role in share row exclusive mode nowait;
      lock table only public.system_attachment in share mode nowait`);
    try {
      await expect(f.db.execute(sql`select cinashop_inventory.append_v1(
        2,${JSON.stringify(rows)}::jsonb,floor(extract(epoch from clock_timestamp()))::integer)`)).rejects.toThrow();
    } finally {await f.exec('rollback');}
  }
  const preview=await attempt();
  expect(preview.status).toBe(200);
  const tag=preview.data.revision;
  const signature='cinashop_inventory.append_v1(integer,jsonb,integer)';
  for(const [change,restore] of [
    ['grant execute on function '+signature+' to public','revoke execute on function '+signature+' from public'],
    ['grant delete on system_storage to inventory_owner','revoke delete on system_storage from inventory_owner'],
    ['grant update(status) on system_storage to inventory_runtime','revoke update(status) on system_storage from inventory_runtime'],
    ['alter function '+signature+' security invoker','alter function '+signature+' security definer'],
    ['alter function '+signature+' reset search_path','alter function '+signature+' set search_path=pg_catalog,pg_temp'],
  ]){
    await f.exec(change);
    try {expect((await attempt(tag)).status,change).toBe(503);}
    finally {await f.exec(restore);}
  }
  expect(remote).toHaveBeenCalledTimes(1);
  expect(await state()).toEqual(before);
  await f.exec('revoke insert on system_log from inventory_runtime');
  try{expect((await attempt(tag)).status).toBe(503);}
  finally{await f.exec('grant insert on system_log to inventory_runtime');}
  expect(await state()).toEqual(before);
  expect(await attempt(tag)).toMatchObject({status:200,data:{added:2,replayed:false}});
  const saved=await state();
  expect(saved[0].slice(1)).toMatchObject(['a-space','new-space'].map(name=>({
    name,status:0,accessKey:'',domain:'',acl:'unknown',type:2,isDelete:0,
  })));
  expect(saved[2]).toHaveLength(1);
  const calls=remote.mock.calls.length;
  expect(await attempt(tag)).toMatchObject({status:200,data:{added:2,replayed:true}});
  expect(remote).toHaveBeenCalledTimes(calls);
  expect(await state()).toEqual(saved);
});
