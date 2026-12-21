import { afterAll,beforeAll,beforeEach,expect,it,vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { user,userRecharge,userBill,userMoney,userBrokerage,userExtract,systemMenus,systemLog } from '@/models/schema';
import { ADMIN_RECHARGE_DELETION_SQL } from '@/migrations/adminRechargeDeletion';
import { requiredAdminPermission,assertDelegablePermissions,AdminPermissionService } from '@/services/admin/AdminPermissionService';
import { UserFinanceService,applyBrokerageToBalance } from '@/services/user/UserFinanceService';
import { assertRechargeIdentity } from '@/services/payment/RechargeIdentity';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const {open}=vi.hoisted(()=>({open:vi.fn()}));
vi.mock('@/lib/di',async original=>({...await original<typeof import('@/lib/di')>(),createAdminDatabaseSession:open}));
const path='/adminapi/finance/recharge/71',grant='recharge_order.delete',view='recharge_order.view';
const all=view+','+grant,numeric=view+',909050',other=all+',user.view';
const partial=[view,numeric,grant,'recharge_order.refund','recharge_order.export','bill.manage,refund.manage'];
const evidence=[
  ['payment_callback_event','order_no text'],['payment_reconciliation_case','order_no text'],
  ['routine_payment_attempt','order_no text'],['routine_original_payment_evidence','order_no text'],
  ['native_app_payment_evidence','order_no text'],['recharge_refund_operation','recharge_id int,order_no text'],
  ['capital_flow','order_id text'],['store_order','order_id text'],['other_order','order_id text'],
  ['store_order_outbox','aggregate_id int,aggregate_type text,event_key text'],
  ['order_notification_delivery','subject_id int,subject_domain text'],
];
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async()=>{
  vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('No provider access'));
  f=await adminLegacyHttp([user,userRecharge,userBill,userMoney,userBrokerage,userExtract,systemLog],[all,other,...partial]);
  open.mockReturnValue(f.session);
  await f.db.insert(systemMenus).values({id:909050,apiUrl:'finance/recharge/:id',access:1,authType:2,
    methods:'DELETE',uniqueAuth:grant});
  await f.db.insert(user).values({uid:612,account:'synthetic',nowMoney:'40.00',status:1,isDel:0});
  const db=(await f.db.execute(sql`select current_database() as name`))[0].name;
  await f.exec(`create role fixture_owner nologin;create role fixture_admin nologin;create role fixture_store nologin;
    grant create on database "${db}" to fixture_owner;
    grant select,update on system_admin,system_role to fixture_admin;
    grant select on system_menus,user_recharge to fixture_admin;
    grant select,insert on system_log to fixture_admin;
    grant usage on sequence system_log_id_seq to fixture_admin;
    grant select on "user",user_recharge to fixture_store;
    grant update on "user" to fixture_store;
    grant select,insert on user_money,user_extract,user_brokerage to fixture_store;
    grant usage on sequence user_money_id_seq,user_extract_id_seq,user_brokerage_id_seq to fixture_store;
    grant insert on user_recharge to fixture_store;
    grant usage on sequence user_recharge_id_seq to fixture_store;
    create unique index if not exists ur_order_id_idx on user_recharge(order_id);
    ${evidence.map(([name,columns])=>'create table '+name+'('+columns+');').join('\n')}
    ${['user_recharge','user_bill','user_money',...evidence.map(([name])=>name)].map(name=>'alter table '+name+' owner to fixture_owner;').join('\n')}
    set role fixture_owner;
    ${ADMIN_RECHARGE_DELETION_SQL}
    grant usage on schema cinashop_recharge to fixture_admin,fixture_store;
    grant execute on function cinashop_recharge.remove_v1(uuid,integer,integer,text,integer,text,text,integer,text) to fixture_admin;
    grant execute on function cinashop_recharge.available_v1(integer,text) to fixture_admin,fixture_store;
    reset role;`);
},30000);
beforeEach(async()=>{
  await f.exec(`reset role;truncate cinashop_recharge.approval,user_recharge,user_bill,user_money,user_brokerage,user_extract,system_log,
    ${evidence.map(([name])=>name).join(',')} restart identity;`);
  await f.db.insert(userRecharge).values([
    {id:71,uid:612,orderId:'czSingle71',price:'48.01',givePrice:'2.50',rechargeType:'weixin',addTime:1700000000,remarks:'private-marker'},
    {id:72,uid:612,orderId:'czPaid72',price:'88.00',paid:1,rechargeType:'weixin',addTime:1700000001},
  ]);
});
afterAll(async()=>{try{expect(fetch).not.toHaveBeenCalled();}finally{vi.restoreAllMocks();await f?.close();}});
async function approve(expired=false) {
  const id=crypto.randomUUID();
  await f.exec(`insert into cinashop_recharge.approval(id,actor,recharge_id,order_no,original,source_xmin,proof,
    no_payment_initiated,issued,expires)
    select '${id}',8100,id,order_id,to_jsonb(r),xmin::text,repeat('b',64),true,
    now()-interval '2 minutes',now()+interval '${expired?'-1':'5'} minutes' from user_recharge r where id=71`);
  return id;
}
function headers(key:string) {
  return {'X-Recharge-Delete-Scope':'v1:admin:8100','Idempotency-Key':key,
    'X-Admin-Confirmed':'recharge-delete:71:czSingle71:612:48.01:2.50:1700000000:weixin:'+key};
}
async function send(key:string,role:string|null=all,extra:Record<string,string>={},address=path,body?:string) {
  await f.exec('set role fixture_admin');
  try {
    const response=await f.request(address,role,'DELETE',body,{...headers(key),...extra});
    expect(response.headers.get('cache-control')).toContain('no-store');
    const raw=await response.text();
    expect(raw).not.toMatch(/private-marker|czSingle71|cinashop_recharge|system_log|user_recharge|48\.01|DELETE FROM/iu);
    expect(raw).not.toContain(key);
    return JSON.parse(raw);
  } finally {await f.exec('reset role');}
}
const rows=async()=>f.db.select().from(userRecharge).orderBy(userRecharge.id);
const logs=async()=>f.db.select().from(systemLog);
it('atomically archives the exact unpaid row, removes it, and replays only its receipt',async()=>{
  const key=await approve(),before=await rows(),accounts=await f.db.select().from(user);
  expect(await send(key)).toMatchObject({status:200,data:{id:71,deleted:true,replayed:false}});
  expect(await rows()).toEqual([before[1]]);
  expect(await send(key)).toMatchObject({status:200,data:{id:71,deleted:true,replayed:true}});
  expect((await send(crypto.randomUUID())).status).toBe(409);
  expect(await f.db.select().from(user)).toEqual(accounts);
  expect(await f.db.select().from(userBill)).toEqual([]);
  expect(await f.db.select().from(userMoney)).toEqual([]);
  expect(await logs()).toHaveLength(1);
  expect(JSON.stringify(await logs())).not.toContain(key);
  const [receipt]=await f.db.execute(sql`select original->>'remarks' as memo,completed is not null as done
    from cinashop_recharge.approval`);
  expect(receipt).toEqual({memo:'private-marker',done:true});
});
it('requires separate direct grants, actor scope, approval, exact amount, path and confirmation',async()=>{
  const key=await approve(),before=await rows();
  expect(requiredAdminPermission('DELETE',path)).toBe(grant);
  expect(requiredAdminPermission('PUT',path)).toBe('recharge_order.refund');
  expect(()=>assertDelegablePermissions(new Set([view]),[grant])).toThrow();
  expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys(numeric)).not.toContain(grant);
  for (const role of [null,'customer',other,...partial]) expect((await send(key,role)).status).not.toBe(200);
  for (const h of ['purpose','x-store-id','x-admin-id','x-method-override','origin','Idempotency-Key','X-Admin-Confirmed'])
    expect((await send(key,all,{[h]:'bad'})).status).toBe(400);
  expect((await send(key,all,{'X-Recharge-Delete-Scope':'v1:admin:8101'})).status).toBe(412);
  for (const bad of [path+'?paid=0',path.replace('71','071'),path.replace('71','72')])
    expect((await send(key,all,{},bad)).status).toBe(400);
  expect((await send(key,all,{},path,'{}')).status).toBe(400);
  expect((await send(key,all,{'X-Admin-Confirmed':headers(key)['X-Admin-Confirmed'].replace('48.01','48.00')})).status).toBe(409);
  expect((await send(await approve(true))).status).toBe(409);
  expect(await rows()).toEqual(before);
  expect(await logs()).toEqual([]);
});
it('refuses provider, ledger, refund, cross-domain and fulfillment evidence',async()=>{
  const key=await approve(),before=await rows();
  for (const [name] of evidence) {
    const values=name==='recharge_refund_operation'?"71,null":name==='order_notification_delivery'?"71,'recharge'":
      name==='store_order_outbox'?"71,'recharge','event'":"'czSingle71'";
    await f.exec(`insert into ${name} values(${values})`);
    expect((await send(key)).status,name).toBe(409);
    await f.exec(`truncate ${name}`);
  }
  for (const table of ['user_bill','user_money']) {
    await f.exec(`insert into ${table}(uid,link_id,type) values(612,'71','recharge')`);
    expect((await send(key)).status,table).toBe(409);
    await f.exec(`truncate ${table}`);
  }
  expect(await rows()).toEqual(before);
  expect(await logs()).toEqual([]);
});
it('rejects changed rows even after a revert and blocks non-pristine orders even with approval',async()=>{
  const key=await approve();
  await f.exec("update user_recharge set price=1 where id=71;update user_recharge set price=48.01 where id=71");
  expect((await send(key)).status).toBe(409);
  for (const field of ['paid=1','refund_price=1','pay_time=123','store_id=2','staff_id=4',"trade_no='txn'","auth_code='a'"]){
    await f.exec("update user_recharge set paid=0,refund_price=0,pay_time=0,store_id=0,staff_id=0,trade_no='',auth_code='' where id=71");
    await f.exec('update user_recharge set '+field+' where id=71');
    expect((await send(await approve())).status,field).toBe(409);
  }
  expect(await rows()).toHaveLength(2);
  expect(await logs()).toEqual([]);
});
it('rolls deletion and retention back on audit failure and rejects reused order IDs in new transactions',async()=>{
  const key=await approve(),before=await rows();
  await f.exec("alter table system_log add constraint no_deletion check(type<>'recharge_delete')");
  try {
    expect((await send(key)).status).toBe(503);
    expect(await rows()).toEqual(before);
  } finally {await f.exec('alter table system_log drop constraint no_deletion');}
  expect((await send(key)).status).toBe(200);
  await f.exec("select setval('user_recharge_id_seq',70,true);set role fixture_store");
  try {
    const service=new UserFinanceService(f.session.container);
    await expect(service.recharge(612,50,'weixin')).rejects.toThrow('身份已使用');
    await expect(f.db.transaction(async tx=>{
      const [inserted]=await tx.insert(userRecharge).values({id:81,uid:612,orderId:'czSingle71'}).returning({id:userRecharge.id});
      await assertRechargeIdentity(tx as unknown as typeof f.db,inserted.id,'czSingle71');
    })).rejects.toThrow('身份已使用');
  } finally {await f.exec('reset role');}
  expect(await rows()).toEqual([before[1]]);
  await f.exec("select setval('user_recharge_id_seq',100,true);set role fixture_store");
  try {
    expect(await new UserFinanceService(f.session.container).recharge(612,50,'weixin')).toMatchObject({price:'50.00'});
  } finally {await f.exec('reset role');}
  expect(await rows()).toMatchObject([before[1],{id:101,uid:612,price:'50.00',paid:0}]);
});

it('rolls back when the identity guard cannot run or callback rows could be hidden',async()=>{
  const key=await approve(),before=await rows();
  for (const [change,restore] of [
    ['revoke execute on function cinashop_recharge.available_v1(integer,text) from fixture_admin',
     'grant execute on function cinashop_recharge.available_v1(integer,text) to fixture_admin'],
    ['alter table user_recharge alter column trade_no drop not null','alter table user_recharge alter column trade_no set not null'],
    ['alter table user_recharge drop constraint user_recharge_pkey','alter table user_recharge add primary key(id)'],
    ['alter table payment_callback_event enable row level security','alter table payment_callback_event disable row level security'],
  ]) {
    await f.exec(change);
    try {
      expect((await send(key)).status,change).toBe(503);
      expect(await rows()).toEqual(before);
      expect(await logs()).toEqual([]);
    } finally {await f.exec(restore);}
  }
  expect((await send(key)).status).toBe(200);
});

it('keeps the three commission ledgers atomic across a retained ID collision and a fresh transfer',async()=>{
  expect((await send(await approve())).status).toBe(200);
  const transfer=()=>applyBrokerageToBalance(f.session.container,{uid:612,amountCents:325,orderId:'wxBrokerage1'});
  await f.exec(`update "user" set brokerage_price=12.00,now_money=40.00 where uid=612;
    select setval('user_recharge_id_seq',70,true);set role fixture_store`);
  try {
    await expect(transfer()).rejects.toThrow('身份已使用');
    expect(await rows()).toHaveLength(1);
    expect(await f.db.select().from(userMoney)).toEqual([]);
    expect(await f.db.select().from(userExtract)).toEqual([]);
    expect(await f.db.select().from(userBrokerage)).toEqual([]);
    expect(await f.db.select().from(user)).toMatchObject([{uid:612,nowMoney:'40.00',brokeragePrice:'12.00'}]);
  } finally {await f.exec('reset role');}
  await f.exec("select setval('user_recharge_id_seq',100,true);set role fixture_store");
  try {
    expect(await transfer()).toMatchObject({nowMoney:'43.25',brokeragePrice:'8.75'});
    expect((await rows())[1]).toMatchObject({id:101,orderId:'wxBrokerage1',paid:1,price:'3.25'});
    expect(await f.db.select().from(userMoney)).toMatchObject([{uid:612,linkId:'101',balance:'43.25'}]);
    expect(await f.db.select().from(userExtract)).toMatchObject([{uid:612,extractPrice:'3.25',balance:'8.75'}]);
    expect(await f.db.select().from(userBrokerage)).toMatchObject([{uid:612,linkId:'101',balance:'8.75'}]);
  } finally {await f.exec('reset role');}
});
