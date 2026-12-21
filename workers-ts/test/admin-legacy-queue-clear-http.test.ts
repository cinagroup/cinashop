import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { afterAll,beforeAll,beforeEach,expect,it,vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { queueList,queueAuxiliary,storeOrder,systemLog,systemMenus } from '@/models/schema';
import { ADMIN_QUEUE_CLEAR_SQL } from '@/migrations/adminLegacyQueueClear';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const {open}=vi.hoisted(()=>({open:vi.fn()}));
vi.mock('@/lib/di',async orig=>({...await orig<typeof import('@/lib/di')>(),createAdminDatabaseSession:open}));
const base='/adminapi/queue/', path=base+'del/wrong_queue/8/7', grant='queue_clear.manage';
const view='legacy_runtime.view', manage=view+',system.manage', basic=manage+','+grant, full=basic+',order.manage';
const denied=[view,grant,manage,manage+',899,order.manage',view+','+grant,'system.manage,'+grant,full+',config.view'];
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async()=>{
  vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('Unexpected external access'));
  f=await adminLegacyHttp([queueList,queueAuxiliary,storeOrder,systemLog],[full,...denied,basic]);
  open.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values({id:899,apiUrl:'queue/del/wrong_queue/:id/:type',access:1,authType:2,methods:'GET',uniqueAuth:grant});
  const [db]=await f.db.execute(sql`select current_database() as name`);
  await f.exec(`update system_admin set division_id=1 where id=8107;
    create unique index if not exists fixture_job_pk on queue_list(id,type,status);
    create role queue_owner nologin; create role queue_admin nologin;
    grant create on database "${db.name}" to queue_owner;
    grant select,update(status) on queue_list to queue_owner;
    grant select,update on system_admin,system_role,store_order to queue_admin;
    grant select on queue_list,queue_auxiliary,system_menus to queue_admin;
    grant select,insert on system_log to queue_admin;
    grant usage on sequence system_log_id_seq to queue_admin;
    set role queue_owner;
    ${ADMIN_QUEUE_CLEAR_SQL}
    grant usage on schema cinashop_queue to queue_admin;
    grant execute on function cinashop_queue.clear_failed_v1(integer,integer,text,text) to queue_admin;
    reset role;`);
},30000);
afterAll(async()=>{try{expect(fetch).not.toHaveBeenCalled();}finally{vi.restoreAllMocks();await f?.close();}});
async function seed(){
  await f.exec(`reset role; truncate queue_list,queue_auxiliary,system_log,store_order restart identity;
    update system_role set rules='${full}' where id=8100;
    insert into queue_list(id,type,status,total_num,surplus_num,finish_time,execute_key,queue_in_value)
      values(8,7,3,2,1,20,'3','PRIVATE_PAYLOAD'),(9,3,3,120,18,0,'DrivingUserLabel-ADMIN','PRIVATE_PAYLOAD');
    insert into queue_auxiliary(id,binding_id,type,relation_id,status,add_time,other) values
      (10,8,3,14,1,10,'detail-a'),(11,8,3,15,2,11,'detail-b');
    insert into store_order(id,uid,order_id) values(14,1,'ORDER_A'),(15,2,'ORDER_B');`);
}
beforeEach(seed);
function headers(key:string,revision?:string,id=8,kind=7) {
  return {'Idempotency-Key':key,'X-Admin-Confirmed':['queue-clear',id,kind,revision??'preview',key].join(':'),
    ...(revision?{'If-Match':'"'+revision+'"'}:{})};
}
async function call(url=path,h:Record<string,string>=headers(crypto.randomUUID()),role:string|null=full) {
  await f.exec('set role queue_admin');
  try {
    const response=await f.request(url,role,'GET',undefined,h);
    const result=await response.text();
    if(url.includes('/del/')) {
      expect(response.headers.get('cache-control')).toContain('private, no-store');
      expect(result).not.toMatch(/detail-|DrivingUserLabel|execute_key|queue_in_value|ORDER_A/);
    }
    expect(result).not.toMatch(/PRIVATE_PAYLOAD|system_log|cinashop_queue|queue_owner/i);
    return JSON.parse(result);
  } finally {await f.exec('reset role');}
}
async function preview() {
  const key=crypto.randomUUID(), r=await call(path,headers(key));
  expect(r).toMatchObject({status:200,data:{preview:true,request_id:key,id:8,type:7,total_num:2,surplus_num:1,finish_time:20,revision:expect.stringMatching(/^[a-f0-9]{64}$/)}});
  return headers(key,r.data.revision);
}
const jobs=()=>f.db.select().from(queueList).orderBy(queueList.id);
const logs=()=>f.db.select().from(systemLog);
const details=()=>f.db.select().from(queueAuxiliary).orderBy(queueAuxiliary.id);

it('clears only the failed admin header, retaining item history, parameters and counters across retries',async()=>{
  const original=await jobs(), lines=await details(), h=await preview();
  expect(await jobs()).toEqual(original);
  expect(await logs()).toHaveLength(0);
  for(const replayed of [false,true]) expect(await call(path,h)).toMatchObject({status:200,data:{preview:false,id:8,type:7,status:4,replayed}});
  expect(await jobs()).toEqual([{...original[0],status:4},original[1]]);
  expect(await details()).toEqual(lines);
  expect(await logs()).toMatchObject([{path:'/queue/del/wrong_queue/8/7',adminId:8100,type:'legacy_queue_clear',method:'GET'}]);
  for(const api of [base,'/api/admin/queue/']) {
    expect((await call(api+'index?status=3',{},view)).data).toMatchObject({count:1,list:[{id:9}]});
    expect((await call(api+'index?status=4',{},view)).data).toMatchObject({count:1,list:[{id:8,status_cn:'已删除'}]});
    expect((await call(api+'delivery/log/8/3',{},view)).data.count).toBe(2);
  }
  expect((await call()).status).toBe(409);
  await f.exec("update queue_list set queue_in_value='changed' where id=8");
  expect((await call(path,h)).status).toBe(409);
});
it('uses task type rather than a cache key and accepts a failed non-delivery job with no completion timestamp',async()=>{
  const url=base+'del/wrong_queue/9/3',key=crypto.randomUUID();
  const r=await call(url,headers(key,undefined,9,3),basic);
  expect(r.data).toMatchObject({id:9,type:3,finish_time:0,preview:true});
  expect((await call(url,headers(key,r.data.revision,9,3),basic)).data.status).toBe(4);
  expect((await call(base+'del/wrong_queue/8/3',headers(crypto.randomUUID(),undefined,8,3))).status).toBe(409);
});
it('requires independent platform authority, a canonical route and explicit same-origin confirmation',async()=>{
  expect(requiredAdminPermission('GET',path)).toBe(grant);
  for(const role of [...denied,basic,'customer',null]) expect((await call(path,undefined,role)).status).not.toBe(200);
  const h=headers(crypto.randomUUID());
  for(const url of [path+'?uid=1',path.slice(0,-1)+'07',path.slice(0,-1)+'%37',path.replace('/8/','/08/')])
    expect((await call(url,h)).status).toBe(400);
  for(const [name,value] of [['X-Admin-Confirmed',''],['Sec-Fetch-Dest','document'],['Sec-Purpose','prefetch'],
    ['Origin','https://other.invalid'],['Range','bytes=1-2'],['X-Store-Id','8'],['If-Match','*']])
    expect((await call(path,{...h,[name]:value})).status).toBe(400);
  expect((await f.request(path,full,'HEAD',undefined,h)).status).toBe(405);
  const commit=await preview();
  await f.exec(`update system_role set rules='${manage}' where id=8100`);
  expect((await call(path,commit)).status).toBe(400011);
  expect(await logs()).toHaveLength(0);
});
it('rejects ambiguous composite keys, active jobs, modified details and other tenants',async()=>{
  for(const change of [
    'insert into queue_list(id,type,status) values(8,7,4)','insert into queue_list(id,type,status) values(8,3,3)',
    "update queue_list set source='home' where id=8",'update queue_list set status=1 where id=8',
    'update queue_list set is_del=1 where id=8','update queue_list set total_num=3 where id=8',
    "update queue_auxiliary set other='changed'",'update queue_auxiliary set type=4','update queue_auxiliary set status=0',
    'update store_order set supplier_id=9 where id=15','update store_order set store_id=1','delete from store_order where id=14',
  ]) {
    const h=await preview();
    await f.exec(change);
    expect((await call(path,h)).status,change).toBe(409);
    await expect(logs()).resolves.toHaveLength(0);
    await seed();
  }
});
it('fails closed on owner privilege drift and reverts the status when audit insertion fails',async()=>{
  const commit=await preview(), original=await jobs();
  await f.exec('grant update(is_del) on queue_list to queue_owner');
  try {expect((await call(path,commit)).status).not.toBe(200);}
  finally {await f.exec('revoke update(is_del) on queue_list from queue_owner');}
  await f.exec('alter table system_log add constraint deny_clear check(false)');
  try {expect((await call(path,commit)).status).not.toBe(200);}
  finally {await f.exec('alter table system_log drop constraint deny_clear');}
  expect(await logs()).toHaveLength(0);
  expect(await jobs()).toEqual(original);
  expect((await call(path,commit)).status).toBe(200);
});

it('mounts the admin form, requires the exact queue id and retries a lost receipt once',async()=>{
  const record={id:8,type:7,status:3,is_del:0,total_num:2,surplus_num:1,finish_time:20,source:'admin',runtime_authority:'legacy_history_only'};
  const admin = resolve(import.meta.dirname, '../../view/admin-ts');
  const require = createRequire(resolve(admin, 'package.json'));
  const { parse, compileScript, compileTemplate } = require('@vue/compiler-sfc');
  const filename = resolve(admin, 'src/components/LegacyQueueClear.vue');
  const { descriptor, errors } = parse(readFileSync(filename, 'utf8'), { filename });
  expect(errors).toEqual([]);
  const script = compileScript(descriptor, { id: 'queue-clear' });
  expect(compileTemplate({ source: descriptor.template.content, filename, id: 'queue-clear',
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
  const app = renderer.createApp({ setup() { view = component.setup({row:record}, { expose() {}, emit }); return () => null; } });
  const token = 'fixture-session';
  vi.stubGlobal('localStorage',{ getItem:(key:string) => key==='admin_token' ? token : JSON.stringify({
    userInfo:{ id:8100, level:1, division_id:0 }, uniqueAuth:full.split(','), menus:[],
  }) });

  vi.stubGlobal('window',new EventTarget());
  const sent:string[]=[];
  http.defaults.adapter=async config=>{
    const h=config.headers;
    expect(config.method).toBe('get');
    expect(config.data).toBeUndefined();
    expect(http.getUri(config)).toBe(path);
    sent.push(h['Idempotency-Key']);
    const data=await call(path,{
      'Idempotency-Key':h['Idempotency-Key'],'X-Admin-Confirmed':h['X-Admin-Confirmed'],
      ...(h['If-Match']?{'If-Match':h['If-Match']}:{}),
    });
    if(sent.length===2) throw Error('simulated lost receipt');
    return {config,data,status:200,headers:{}};
  };
  try {
    app.mount({});
    await view.submit();
    expect(view.review.value.type).toBe(record.type);
    view.typed.value='wrong';
    await view.submit();
    expect(sent).toHaveLength(1);
    view.typed.value=String(record.id);
    await Promise.all([view.submit(),view.submit()]);
    expect(view.error.value).toContain('暂未确认');
    expect(emit).not.toHaveBeenCalled();
    expect(await logs()).toHaveLength(1);
    await view.submit();
    expect(emit).toHaveBeenCalledWith('cleared');
    expect(sent).toEqual([sent[0],sent[0],sent[0]]);
    expect(await logs()).toHaveLength(1);
    app.unmount();
    await view.submit();
    expect(sent).toHaveLength(3);
  } finally {vi.unstubAllGlobals();}
});
