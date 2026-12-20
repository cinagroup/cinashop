import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { afterAll,beforeAll,beforeEach,expect,it,vi } from 'vitest';
import { sql } from 'drizzle-orm';
import type { Env, ScheduledMaintenanceMessage, ProductAutoShelfScanMessage, ProductAutoShelfMessage } from '@/env';
import { systemLog,systemMenus,systemTimer,storeProduct } from '@/models/schema';
import { ADMIN_SHELF_TIMER_SQL } from '@/migrations/adminShelfTimer';
import { ADMIN_TIMER_DELETE_SQL } from '@/migrations/adminLegacyTimerDeletion';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ProductAutoShelfService } from '@/services/product/ProductAutoShelfService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const {open}=vi.hoisted(()=>({open:vi.fn()}));
vi.mock('@/lib/di',async orig=>({...await orig<typeof import('@/lib/di')>(),createAdminDatabaseSession:open}));
const base='/adminapi/system/timer/set_show/', path=base+'3/0';
const grant='shelf_timer.manage', view='legacy_runtime.view', both=view+',system.manage,product.manage', full=both+','+grant;
const denied=[view,grant,both,both+',992',view+','+grant,'system.manage,'+grant,full+',config.view',view+',system.manage,'+grant];
const deletion=both+',timer_delete.manage';
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async()=>{
  vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('Unexpected external request'));
  f=await adminLegacyHttp([systemTimer,systemLog,storeProduct],[full,...denied,deletion,full+',product.view']);
  open.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values({id:992,apiUrl:'system/timer/set_show/:id/:is_show',access:1,authType:2,methods:'GET',uniqueAuth:grant});
  const [db]=await f.db.execute(sql`select current_database() as name`);
  await f.exec(`update system_admin set division_id=1 where id=8107;
    create role shelf_owner nologin; create role timer_owner nologin; create role shelf_admin nologin;
    grant create on database "${db.name}" to shelf_owner,timer_owner;
    grant select,update(is_open) on system_timer to shelf_owner;
    grant select,update(is_del) on system_timer to timer_owner;
    grant select,update on system_admin,system_role to shelf_admin;
    grant select on system_timer,system_menus to shelf_admin;
    grant select,insert on system_log to shelf_admin;
    grant usage on sequence system_log_id_seq to shelf_admin;
    set role timer_owner;
    ${ADMIN_TIMER_DELETE_SQL}
    grant usage on schema cinashop_timer to shelf_admin;
    grant execute on function cinashop_timer.remove_closed_v1(integer,text,jsonb) to shelf_admin;
    reset role; set role shelf_owner;
    ${ADMIN_SHELF_TIMER_SQL}
    grant usage on schema cinashop_shelf_timer to shelf_admin;
    grant execute on function cinashop_shelf_timer.set_open_v1(integer,text,jsonb) to shelf_admin;
    grant select on cinashop_shelf_timer.binding to shelf_admin;
    reset role;`);
},30000);
afterAll(async()=>{try{expect(fetch).not.toHaveBeenCalled();}finally{vi.restoreAllMocks();await f?.close();}});
beforeEach(async()=>{
  await f.exec(`reset role; truncate system_timer,system_log,store_product restart identity;
    update cinashop_shelf_timer.binding set timer=null,changed_ms=0;
    update system_role set rules='${full}' where id=8100;
    insert into system_timer(id,name,mark,is_open,is_del,cycle) values
      (3,'自动上下架商品','auto_show',1,0,'1'),(4,'自动确认收货','auto_take',1,0,'30'),(5,'旧目录','auto_show',0,1,'1');`);
  await f.db.insert(storeProduct).values({id:77,isShow:0,autoOnTime:5});
});
function headers(key:string,revision?:string,target=0,id=3) {
  return {'Idempotency-Key':key,'X-Admin-Confirmed':['shelf-timer',id,target,revision??'preview',key].join(':'),
    ...(revision?{'If-Match':'"'+revision+'"'}:{})};
}
async function call(url=path,h:Record<string,string>=headers(crypto.randomUUID()),role:string|null=full) {
  await f.exec('set role shelf_admin');
  try {
    const response=await f.request(url,role,'GET',undefined,h);
    expect(response.headers.get('cache-control')).toContain('private, no-store');
    const result=await response.text();
    expect(result).not.toMatch(/cinashop_shelf_timer|system_log|system_timer|shelf_owner/i);
    return JSON.parse(result);
  } finally {await f.exec('reset role');}
}
async function preview(target=0,managed=false) {
  const key=crypto.randomUUID(), r=await call(base+'3/'+target,headers(key,undefined,target));
  expect(r).toMatchObject({status:200,data:{preview:true,request_id:key,id:3,name:'自动上下架商品',mark:'auto_show',
    managed,was_open:1-target,is_open:target,revision:expect.stringMatching(/^[a-f0-9]{64}$/)}});
  return headers(key,r.data.revision,target);
}
const rows=()=>f.db.select().from(systemTimer).orderBy(systemTimer.id);
const logs=()=>f.db.select().from(systemLog);
const read=async()=>({timers:await rows(),logs:await logs(),binding:await f.db.execute(sql`select * from cinashop_shelf_timer.binding`)});
it('pauses the live root, scan and product writer, then accepts only new roots after resuming',async()=>{
  const scheduledAt=Date.now()-4000, runId='scheduled:'+scheduledAt, job='product_auto_shelf' as const;
  const root:ScheduledMaintenanceMessage={action:'runScheduledMaintenance',job,scheduledAt,runId,cursor:0,threshold:null};
  const scan:ProductAutoShelfScanMessage={action:'scanProductAutoShelf',job,scheduledAt,runId,phase:'on',maximumId:77,cursorTime:0,cursorId:0};
  const work:ProductAutoShelfMessage={action:'processProductAutoShelf',job,scheduledAt,runId,productId:77};
  const queue={sendBatch:vi.fn()};
  const service=new ProductAutoShelfService(f.session.container,{ORDER_QUEUE:queue as unknown as Env['ORDER_QUEUE']});
  expect(await service.start(root)).toMatchObject({scans:2});
  expect(await service.scan(scan)).toMatchObject({candidates:1});
  expect(queue.sendBatch).toHaveBeenCalledTimes(2);
  const initial=await read(), commit=await preview();
  expect(await read()).toEqual(initial);
  for(const replayed of [false,true])expect(await call(path,commit)).toMatchObject({status:200,data:{preview:false,managed:true,is_open:0,replayed}});
  expect(await rows()).toEqual([{...initial.timers[0],isOpen:0},...initial.timers.slice(1)]);
  expect(await logs()).toMatchObject([{adminId:8100,path:'/system/timer/set_show/3/0',method:'GET',type:'shelf_timer_switch'}]);
  for(const check of [()=>service.start(root),()=>service.scan(scan),()=>service.process(work)])
    expect(await check()).toMatchObject({reason:'timer'});
  expect(queue.sendBatch).toHaveBeenCalledTimes(2);
  const key=crypto.randomUUID();
  expect((await call('/adminapi/system/timer/del/3',{'Idempotency-Key':key,'X-Admin-Confirmed':'timer-delete:3:preview:'+key},deletion)).status).toBe(409);
  const resume=await preview(1,true);
  const result=await call(base+'3/1',resume);
  expect(result).toMatchObject({status:200,data:{managed:true,is_open:1,replayed:false}});
  expect((await call(path,commit)).status).toBe(409);
  expect(await service.process(work)).toMatchObject({reason:'timer'});
  expect(await f.db.select().from(storeProduct)).toMatchObject([{isShow:0}]);
  const later=result.data.changed_ms+1;
  expect(await service.process({...work,scheduledAt:later,runId:'scheduled:'+later})).toMatchObject({isShow:1,transitions:['on']});
  expect(await f.db.select().from(storeProduct)).toMatchObject([{isShow:1}]);
  expect(await logs()).toHaveLength(2);
});

it('requires same-origin confirmation and live platform authority independent of menu grants',async()=>{
  expect(requiredAdminPermission('GET',path)).toBe(grant);
  const original=await read();
  for(const role of [...denied,'customer',null]) expect((await call(path,undefined,role)).status).not.toBe(200);
  const h=headers(crypto.randomUUID());
  for(const url of [base+'03/0',base+'%33/0',base+'3/00',path+'?is_show=1'])
    expect((await call(url,h)).status).toBe(400);
  for(const [name,value] of [['X-Admin-Confirmed',''],['Sec-Fetch-Dest','document'],['Sec-Purpose','prefetch'],
    ['Origin','https://other.invalid'],['Range','bytes=1-2'],['X-Store-Id','8'],['If-Match','*']])
    expect((await call(path,{...h,[name]:value})).status).toBe(400);
  expect((await f.request(path,full,'HEAD',undefined,h)).status).toBe(405);
  expect((await call(base+'3/2',headers(crypto.randomUUID(),undefined,2))).status).toBe(400);
  for(const id of [4,5,6]) expect((await call(base+id+'/0',headers(crypto.randomUUID(),undefined,0,id))).status).toBe(409);
  const commit=await preview();
  await f.exec(`update system_role set rules='${both}' where id=8100`);
  expect((await call(path,commit)).status).toBe(400011);
  expect(await read()).toEqual(original);
});
it('rejects changed identities, stale versions, ambiguous marks and unsupported schedules',async()=>{
  const h=await preview(), revision=h['If-Match']!.slice(1,-1);
  expect((await call(path,h,full+',product.view')).status).toBe(409);
  expect((await call(base+'3/1',headers(h['Idempotency-Key'],revision,1))).status).toBe(409);
  expect((await call(path,headers(crypto.randomUUID(),revision))).status).toBe(409);
  for(const change of ["cycle='30'","cycle='1',type=2","type=1,mark='auto_take'"]){
    await f.exec('update system_timer set '+change+' where id=3');
    expect((await call()).status).toBe(409);
  }
  await f.exec("update system_timer set mark='auto_show' where id=3");
  expect((await call(path,h)).status).toBe(409);
  await f.exec("update system_timer set mark=' AUTO_SHOW ' where id=4");
  expect((await call()).status).toBe(409);
  expect(await logs()).toHaveLength(0);
});
it('refuses broad grants and rolls back the binding, timer and audit if the postimage changes',async()=>{
  const h=await preview(), original=await read();
  await f.exec('grant update(cycle) on system_timer to shelf_owner');
  try {expect((await call(path,h)).status).not.toBe(200);}
  finally {await f.exec('revoke update(cycle) on system_timer from shelf_owner');}
  await f.exec(`create function shelf_audit_drift() returns trigger language plpgsql security definer as $$
    begin update system_timer set name='changed' where id=3; return new; end $$;
    create trigger shelf_drift after insert on system_log for each row execute function shelf_audit_drift();`);
  try {expect((await call(path,h)).status).toBe(409);}
  finally {await f.exec('drop trigger shelf_drift on system_log; drop function shelf_audit_drift()');}
  expect(await read()).toEqual(original);
  expect((await call(path,h)).status).toBe(200);
  await f.exec("update system_timer set is_open=1 where id=3");
  const service=new ProductAutoShelfService(f.session.container,{ORDER_QUEUE:{sendBatch:vi.fn()} as unknown as Env['ORDER_QUEUE']});
  const scheduledAt=Date.now();
  await expect(service.process({action:'processProductAutoShelf',job:'product_auto_shelf',scheduledAt,
    runId:'scheduled:'+scheduledAt,productId:77})).rejects.toThrow('Product timer binding inconsistent');
  expect(await f.db.select().from(storeProduct)).toMatchObject([{isShow:0}]);
  expect((await call(path,h)).status).toBe(409);
});

it('adopts an initially closed directory row only by confirmation and fails closed on audit refusal',async()=>{
  await f.exec("update system_timer set is_open=0 where id=3");
  const key=crypto.randomUUID(), initial=await read();
  const offer=await call(path,headers(key));
  expect(offer).toMatchObject({status:200,data:{managed:false,was_open:0,is_open:0,preview:true}});
  expect(await read()).toEqual(initial);
  const commit=headers(key,offer.data.revision);
  await f.exec('alter table system_log add constraint refuse_audit check(false)');
  try {expect((await call(path,commit)).status).not.toBe(200);}
  finally {await f.exec('alter table system_log drop constraint refuse_audit');}
  expect(await read()).toEqual(initial);
  expect(await call(path,commit)).toMatchObject({status:200,data:{managed:true,is_open:0}});
  expect((await call()).status).toBe(409);
  expect(await logs()).toHaveLength(1);
});

it('refuses a missing installation and a missing binding without touching the catalog',async()=>{
  const initial=await read();
  await f.exec('alter schema cinashop_shelf_timer rename to held_shelf_timer');
  try {expect((await call()).status).not.toBe(200);}
  finally {await f.exec('alter schema held_shelf_timer rename to cinashop_shelf_timer');}
  await f.exec('delete from cinashop_shelf_timer.binding');
  try {expect((await call()).status).toBe(409);}
  finally {await f.exec('insert into cinashop_shelf_timer.binding values(true,null,0)');}
  expect(await read()).toEqual(initial);
});

it('protects a renamed bound ID while preserving receipts for a different deleted auto_show row',async()=>{
  const url='/adminapi/system/timer/del/3', key=crypto.randomUUID();
  const request=(revision?:string)=>call(url,{'Idempotency-Key':key,
    'X-Admin-Confirmed':'timer-delete:3:'+(revision??'preview')+':'+key,
    ...(revision?{'If-Match':'"'+revision+'"'}:{})},deletion);
  await f.exec('update system_timer set is_open=0 where id=3');
  const review=await request();
  expect(review).toMatchObject({status:200,data:{preview:true,id:3}});
  expect(await request(review.data.revision)).toMatchObject({status:200,data:{replayed:false}});
  await f.exec("update system_timer set is_del=0,is_open=1 where id=5");
  const switchKey=crypto.randomUUID(), pause=base+'5/0';
  const offer=await call(pause,headers(switchKey,undefined,0,5));
  expect(offer).toMatchObject({status:200,data:{id:5,managed:false}});
  expect(await call(pause,headers(switchKey,offer.data.revision,0,5))).toMatchObject({status:200,data:{managed:true}});
  expect(await request(review.data.revision)).toMatchObject({status:200,data:{replayed:true}});
  await f.exec("update system_timer set mark='renamed' where id=5");
  const before=await read(), next=crypto.randomUUID();
  expect((await call('/adminapi/system/timer/del/5',{'Idempotency-Key':next,
    'X-Admin-Confirmed':'timer-delete:5:preview:'+next},deletion)).status).toBe(409);
  expect(await read()).toEqual(before);
});

it('mounts the admin form, requires the exact task mark and retries a lost receipt once',async()=>{
  const record={id:3,mark:'auto_show',name:'自动上下架商品',is_open:1,type:1,cycle:'1',worker_job:'product_auto_shelf'};
  const admin = resolve(import.meta.dirname, '../../view/admin-ts');
  const require = createRequire(resolve(admin, 'package.json'));
  const { parse, compileScript, compileTemplate } = require('@vue/compiler-sfc');
  const filename = resolve(admin, 'src/components/ShelfTimerSwitch.vue');
  const { descriptor, errors } = parse(readFileSync(filename, 'utf8'), { filename });
  expect(errors).toEqual([]);
  const script = compileScript(descriptor, { id: 'shelf-switch' });
  expect(compileTemplate({ source: descriptor.template.content, filename, id: 'shelf-switch',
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
  let token = 'fixture-session';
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
    await view.prepare(0);
    expect(view.review.value.mark).toBe(record.mark);
    view.typed.value='wrong';
    await view.submit();
    expect(sent).toHaveLength(1);
    view.typed.value=record.mark;
    token='different-session';
    await view.submit();
    expect(sent).toHaveLength(1);
    token='fixture-session';
    await Promise.all([view.submit(),view.submit()]);
    expect(view.error.value).toContain('未确认');
    expect(emit).not.toHaveBeenCalled();
    expect(await logs()).toHaveLength(1);
    await view.submit();
    expect(emit).toHaveBeenCalledWith('changed');
    expect(sent).toEqual([sent[0],sent[0],sent[0]]);
    expect(await logs()).toHaveLength(1);
    app.unmount();
    await view.submit();
    expect(sent).toHaveLength(3);
  } finally {vi.unstubAllGlobals();}
});
