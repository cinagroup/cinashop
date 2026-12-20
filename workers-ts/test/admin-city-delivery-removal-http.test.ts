import { build } from 'esbuild';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { afterAll,beforeAll,beforeEach,expect,it,vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { storeDeliveryOrder,storeOrder,systemStore,systemSupplier,systemMenus,systemLog,
  customerCityDeliveryJob,customerCityDeliveryAttempt,customerCityDeliveryBinding,cityDeliveryCallbackEvent,cityDeliveryCallbackWatermark,cityDeliveryCallbackOutbox,
  cityDeliveryReconciliationCase } from '@/models/schema';
import { ADMIN_CITY_DELIVERY_REMOVAL_SQL } from '@/migrations/adminCityDeliveryRemoval';
import { cityDeliverySubjectHash } from '@/services/delivery/DadaCityDeliveryCallback';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const {open}=vi.hoisted(()=>({open:vi.fn()}));
vi.mock('@/lib/di',async orig=>({...await orig<typeof import('@/lib/di')>(),createAdminDatabaseSession:open}));
const base='/adminapi/order/delivery_order/', path=base+'3', modern='/adminapi/city_delivery/records';
const grant='city_delivery_archive.manage', view='city_delivery_record.view', both=view+',order.manage', full=both+','+grant;
const denied=[view,grant,both,both+',1491,998',view+','+grant,'order.manage,'+grant,full+',config.view'];
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async()=>{
  vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('Unexpected external request'));
  f=await adminLegacyHttp([storeDeliveryOrder,storeOrder,systemStore,systemSupplier,systemLog,customerCityDeliveryJob,customerCityDeliveryAttempt,customerCityDeliveryBinding,
    cityDeliveryCallbackEvent,cityDeliveryCallbackWatermark,cityDeliveryCallbackOutbox,cityDeliveryReconciliationCase],[full,...denied]);
  open.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values({id:998,apiUrl:'order/delivery_order/:id',access:1,authType:2,methods:'DELETE',uniqueAuth:grant});
  const [db]=await f.db.execute(sql`select current_database() as name`);
  await f.exec(`update system_admin set division_id=1 where id=8107;
    create unique index if not exists fixture_delivery_id on store_delivery_order(id);
    create role archive_owner nologin; create role city_admin nologin;
    grant create on database "${db.name}" to archive_owner;
    grant references on store_delivery_order to archive_owner;
    grant select,update on system_admin,system_role,store_order,system_store,system_supplier,store_delivery_order,
      city_delivery_callback_event,city_delivery_callback_outbox,city_delivery_reconciliation_case to city_admin;
    grant select,update(last_rank) on city_delivery_callback_watermark to city_admin;
    grant select on customer_city_delivery_binding,system_menus to city_admin;
    grant select,insert on system_log to city_admin;
    grant usage on sequence system_log_id_seq to city_admin;
    set role archive_owner;
    ${ADMIN_CITY_DELIVERY_REMOVAL_SQL}
    grant usage on schema cinashop_city_archive to city_admin;
    grant select,insert on cinashop_city_archive.removal to city_admin;
    reset role;`);
},30000);
afterAll(async()=>{try{expect(fetch).not.toHaveBeenCalled();}finally{vi.restoreAllMocks();await f?.close();}});

async function seed(uu=false) {
  const p=uu?'uu':'dada', hash=cityDeliverySubjectHash(p,'SYN-3');
  await f.exec(`reset role; truncate store_order,store_delivery_order,customer_city_delivery_binding,city_delivery_callback_event,
    city_delivery_callback_watermark,city_delivery_callback_outbox,city_delivery_reconciliation_case,cinashop_city_archive.removal,system_log restart identity;
    insert into store_order(id,uid,order_id) values(8,41,'ORIGIN');
    insert into store_delivery_order(id,oid,uid,order_id,station_type,status,fee,deduct_fee,receiver_phone)
      values(3,8,41,'SYN-3',${uu?2:1},4,9.70,1.20,'13511122222'),(4,8,41,'SYN-4',1,1,5,0,'');
    insert into city_delivery_callback_event(id,provider,source,event_key,replay_key,payload_hash,subject_key_hash,client_id,
      provider_order_id,provider_status,provider_update_time,payload,status)
      values(1,'${p}','callback',repeat('a',64),'${crypto.randomUUID()}',repeat('b',64),'${hash}','test','SYN-3','${uu?'10':'4'}',100,'{}','APPLIED');
    insert into city_delivery_callback_watermark(provider,subject_key_hash,last_event_id,last_event_key,last_state,last_rank,provider_update_time,terminal)
      values('${p}','${hash}',1,repeat('a',64),'DELIVERED',60,100,1);
    insert into city_delivery_callback_outbox(event_id,replay_key,status) select id,replay_key,'COMPLETED' from city_delivery_callback_event;`);
}
beforeEach(async()=>{await seed();});
function headers(key:string,revision?:string) {
  return {'Idempotency-Key':key,'X-Admin-Confirmed':['city-record',3,revision??'preview',key].join(':'),
    ...(revision?{'If-Match':'"'+revision+'"'}:{})};
}
async function call(url=path,h:Record<string,string>=headers(crypto.randomUUID()),role:string|null=full,method='DELETE',body?:string) {
  await f.exec('set role city_admin');
  try {
    const response=await f.request(url,role,method,body,h);
    expect(response.headers.get('cache-control')).toContain('private, no-store');
    const result=await response.text();
    expect(result).not.toMatch(/13511122222|system_log|city_delivery_callback|cinashop_city_archive/i);
    return JSON.parse(result);
  } finally {await f.exec('reset role');}
}
async function preview() {
  const key=crypto.randomUUID(), r=await call(path,headers(key));
  expect(r).toMatchObject({status:200,data:{preview:true,request_id:key,id:3,order_id:'SYN-3',status:4,fee:'9.70',deduct_fee:'1.20',revision:expect.stringMatching(/^[a-f0-9]{64}$/)}});
  return headers(key,r.data.revision);
}
async function counts(n:number) {
  const [r]=await f.db.execute(sql`select (select count(*)::int from cinashop_city_archive.removal) as receipts,
    (select count(*)::int from system_log) as logs`);
  expect(r).toEqual({receipts:n,logs:n});
}

it.each([false,true])('archives only the reviewed terminal attempt and preserves provider evidence (UU %s)',async uu=>{
  if(uu) await seed(true);
  const evidence=async()=>Promise.all([storeDeliveryOrder,storeOrder,cityDeliveryCallbackEvent,cityDeliveryCallbackWatermark,
    cityDeliveryCallbackOutbox].map(table=>f.db.select().from(table)));
  const original=await evidence();
  const h=await preview();
  await counts(0);
  for (const url of [base+'list',modern]) expect((await call(url,{},view,'GET')).data.total).toBe(2);
  for (const replayed of [false,true]) expect(await call(path,h)).toMatchObject({status:200,data:{preview:false,id:3,removed:true,replayed}});
  await counts(1);
  expect(await evidence()).toEqual(original);
  for (const url of [base+'list',modern]) expect((await call(url,{},view,'GET')).data).toMatchObject({total:1,items:[{id:4}]});
  for (const url of [base+'info/3',modern+'/3']) expect((await call(url,{},view,'GET')).status).toBe(404);
  expect((await call()).status).toBe(409);
  await f.exec('update store_delivery_order set fee=10 where id=3');
  expect((await call(path,h)).status).toBe(409);
  expect((await call(modern,{},view,'GET')).data.total).toBe(2);
});
it('requires all live platform permissions, exact path, confirmation and empty body',async()=>{
  expect(requiredAdminPermission('DELETE',path)).toBe(grant);
  for (const role of [...denied,'customer',null]) expect((await call(path,undefined,role)).status).not.toBe(200);
  for (const url of [base+'03',path+'?uid=41',base+'%33']) expect((await call(url)).status).toBe(400);
  expect((await call(path,{})).status).toBe(400);
  for (const [name,value] of [['If-Match','*'],['X-Store-Id','1'],['X-HTTP-Method-Override','GET']])
    expect((await call(path,{...headers(crypto.randomUUID()),[name]:value})).status).toBe(400);
  expect((await call(path,undefined,full,'DELETE','{}')).status).toBe(400);
  await counts(0);
});
it('rejects stale review, mismatched owners, ambiguous status and unresolved callbacks',async()=>{
  for(const change of [
    'update store_delivery_order set fee=10','update store_delivery_order set status=1','update store_order set uid=99',
    'update store_order set store_id=2',"update city_delivery_callback_event set status='CONFLICT'",
    "update city_delivery_callback_outbox set status='PENDING'",'update city_delivery_callback_watermark set terminal=0',
    'update city_delivery_callback_watermark set last_rank=90',
    "insert into city_delivery_reconciliation_case(provider,subject_key_hash,delivery_order_id) select provider,subject_key_hash,3 from city_delivery_callback_watermark",
    "insert into customer_city_delivery_binding(job_id,attempt_id,delivery_order_id,order_id,root_order_id,customer_uid,store_id,supplier_id,provider,provider_order_id,add_time,update_time) values(1,1,3,8,8,41,0,0,'dada','SYN-3',1,1)",
  ]) {
    const h=await preview();
    await f.exec(change);
    expect((await call(path,h)).status,change).toBe(409);
    await counts(0);
    await seed();
  }
});
it('keeps reviewed reads closed when archive access changes and rejects a revoked permission',async()=>{
  const h=await preview();
  await f.exec(`update system_role set rules='${both}' where id=8100`);
  try {expect((await call(path,h)).status).toBe(400011);}
  finally {await f.exec(`update system_role set rules='${full}' where id=8100`);}
  await counts(0);
  expect((await call(path,h)).status).toBe(200);
  await f.exec('revoke select on cinashop_city_archive.removal from city_admin');
  try {
    for(const url of [base+'list',modern]) expect((await call(url,{},view,'GET')).status).not.toBe(200);
  } finally {await f.exec('grant select on cinashop_city_archive.removal to city_admin');}
  await counts(1);
});
it('rolls back the log and receipt together on either storage failure',async()=>{
  for(const table of ['system_log','cinashop_city_archive.removal']) {
    const h=await preview();
    await f.exec(`alter table ${table} add constraint fixture_error check(false)`);
    try {expect((await call(path,h)).status).not.toBe(200);await counts(0);}
    finally {await f.exec(`alter table ${table} drop constraint fixture_error`);}
  }
});

it('mounts the admin form, requires the provider order number and retries a lost receipt once',async()=>{
  const record={id:3,order_id:'SYN-3',status:4,fee:'9.70',deduct_fee:'1.20'};
  const admin = resolve(import.meta.dirname, '../../view/admin-ts');
  const require = createRequire(resolve(admin, 'package.json'));
  const { parse, compileScript, compileTemplate } = require('@vue/compiler-sfc');
  const filename = resolve(admin, 'src/components/CityDeliveryRemoval.vue');
  const { descriptor, errors } = parse(readFileSync(filename, 'utf8'), { filename });
  expect(errors).toEqual([]);
  const script = compileScript(descriptor, { id: 'city-record' });
  expect(compileTemplate({ source: descriptor.template.content, filename, id: 'city-record',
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
  const app = renderer.createApp({ setup() { view = component.setup({record}, { expose() {}, emit }); return () => null; } });
  const token = 'fixture-session';
  vi.stubGlobal('localStorage',{ getItem:(key:string) => key==='admin_token' ? token : JSON.stringify({
    userInfo:{ id:8100, level:1, division_id:0 }, uniqueAuth:full.split(','), menus:[],
  }) });

  vi.stubGlobal('window',new EventTarget());
  const sent:string[]=[];
  http.defaults.adapter=async config=>{
    const h=config.headers;
    expect(config.method).toBe('delete');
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
    expect(view.review.value.order_id).toBe(record.order_id);
    view.typed.value='wrong';
    await view.submit();
    expect(sent).toHaveLength(1);
    view.typed.value=record.order_id;
    await Promise.all([view.submit(),view.submit()]);
    expect(view.error.value).toContain('暂未确认');
    expect(emit).not.toHaveBeenCalled();
    await counts(1);
    await view.submit();
    expect(emit).toHaveBeenCalledWith('removed');
    expect(sent).toEqual([sent[0],sent[0],sent[0]]);
    await counts(1);
    app.unmount();
    await view.submit();
    expect(sent).toHaveLength(3);
  } finally {vi.unstubAllGlobals();}
});
