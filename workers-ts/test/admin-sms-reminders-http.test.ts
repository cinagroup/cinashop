import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { withTx } from '@/lib/di';
import { notificationTemplate, orderNotificationDelivery, storeOrder, storeOrderCartInfo, storeOrderOutbox,
  systemAdmin, systemConfig, systemConfigTab, systemLog, systemMessage, systemNotification, user, wechatUser } from '@/models/schema';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { ORDER_DELIVERY_NOTICE_EVENT, processOrderNotificationOutboxEvent } from '@/services/order/OrderNotificationOutboxService';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const {session} = vi.hoisted(() => ({session:vi.fn()}));
vi.mock('@/lib/di',async original => ({...await original<typeof import('@/lib/di')>(),createAdminDatabaseSession:session}));
const grant='sms_reminders.manage', full=grant+',notification.manage', second=full+',order.view';
const denied=['notification.manage',grant,'notification.view,'+grant,'3',full+',3',full+',config.view'];
const base='/adminapi/serve/sms_config/', edit=base+'edit_basics', save=base+'save_basics';
const cache=vi.fn(async (_key:string)=>{});
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async()=>{
  vi.stubGlobal('fetch',vi.fn().mockRejectedValue(Error('Network forbidden')));
  f=await adminLegacyHttp([systemNotification,systemLog,systemMessage,notificationTemplate,orderNotificationDelivery,
    storeOrderOutbox,systemConfig,systemConfigTab,user,wechatUser,storeOrder,storeOrderCartInfo],
    [full,second,...denied],undefined,{configDelete:cache});
  session.mockReturnValue(f.session);
  await f.exec('CREATE UNIQUE INDEX sms_delivery_test ON order_notification_delivery(event_key,channel)');
  await f.db.update(systemAdmin).set({divisionId:5}).where(eq(systemAdmin.id,8107));
  await f.db.insert(storeOrder).values({id:42,uid:32,orderId:'ORDER42',paid:1,status:1,userPhone:'13800111111'});
  await f.db.insert(user).values({uid:32,nickname:'合成用户'});
},30000);
afterAll(async()=>{try{expect(fetch).not.toHaveBeenCalled();}finally{await f?.close();vi.unstubAllGlobals();}});
const legacy=['lower_order_switch','deliver_goods_switch','confirm_take_over_switch','admin_lower_order_switch',
  'admin_pay_success_switch','admin_refund_switch','admin_confirm_take_over_switch','price_revision_switch','unpid_order_switch'];
beforeEach(async()=>{
  cache.mockClear();
  await f.exec('TRUNCATE system_notification,system_log,system_config,system_config_tab,order_notification_delivery RESTART IDENTITY');
  await f.db.insert(systemConfigTab).values([{id:18,engTitle:'system_sms'},{id:20,engTitle:'short_letter_switch'}]);
  await f.db.insert(systemConfig).values(legacy.map((menuName,i)=>({menuName,configTabId:20,status:1,type:'radio',value:i%2?'0':'"0"'})));
  await f.db.insert(systemConfig).values([{menuName:'sms_token',configTabId:18,value:'PRIVATE-account'},
    {menuName:legacy[0],isStore:1,configTabId:20,value:'PRIVATE-store'}]);
  await f.db.insert(systemNotification).values(['order_pay_success','order_postage_success','order_deliver_success',
    'price_revision','verification_code_time','order_fictitious_success'].map(mark=>({mark,isSms:2,
    smsId:'55123',smsText:'PRIVATE-content',systemTitle:'PRIVATE-title'})));
});
async function form(query='',who:string|null=full,headers={}) {
  const response=await f.request(edit+query,who,'GET',undefined,headers);
  expect(response.headers.get('cache-control')).toContain('no-store');
  const result=await response.json<{status:number;data:{revision:string;tab_id:number|null;rules:{field:string;value:number|null}[]}}>();
  if(result.status===200) expect(response.headers.get('etag')).toBe('"'+result.data.revision+'"');
  expect(JSON.stringify(result)).not.toMatch(/PRIVATE|sms_token|55123|verification_code_time/);
  return result;
}
async function write(body:unknown,rev:string,key:string=crypto.randomUUID(),who=full,headers={}) {
  const response=await f.request(save,who,'POST',typeof body==='string'?body:JSON.stringify(body),{
    'If-Match':'"'+rev+'"','Idempotency-Key':key,'X-Admin-Confirmed':'sms-reminders-save',...headers});
  expect(response.headers.get('cache-control')).toContain('no-store');
  return response.json<{status:number;data:{revision:string;cache_status:string;replayed:boolean}}>();
}
const state=async()=>({
  config:await f.db.select().from(systemConfig).orderBy(systemConfig.id),
  catalog:await f.db.select().from(systemNotification).orderBy(systemNotification.id),
  logs:await f.db.select().from(systemLog), deliveries:await f.db.select().from(orderNotificationDelivery),
});
it('maps all nine historical switches, never account settings or unrelated notifications',async()=>{
  const before=await state(),{data}=await form('?tab_id=20');
  expect(data).toMatchObject({title:'平台短信提醒开关',method:'POST',action:'serve/sms_config/save_basics',tab_id:20});
  expect(data.rules.map(x=>x.field)).toEqual(legacy);
  const saved=await write(Object.fromEntries(legacy.map(k=>[k,'1'])),data.revision);
  expect(saved).toMatchObject({status:200,data:{committed:true,cache_status:'cleared',replayed:false}});
  const after=await state();
  expect(after.config).toEqual(before.config.map((r,i)=>i<9?{...r,value:i%2?'1':'"1"'}:r));
  expect(after.catalog).toEqual(before.catalog.map((r,i)=>i<4?{...r,isSms:1}:r));
  expect(after.logs).toHaveLength(1);
  expect(JSON.stringify(after.logs)).not.toMatch(/PRIVATE|55123/);
  expect(after.deliveries).toEqual([]);
  expect(cache.mock.calls.map(([k])=>k)).toEqual(legacy.map(k=>'cfg_'+k));
  expect((await form()).data.revision).toBe(saved.data.revision);
});
it('requires direct grants, matching methods and the reminder tab',async()=>{
  const before=await state(),version=(await form()).data.revision;
  expect(requiredAdminPermission('HEAD',edit)).toBe(grant);
  expect(requiredAdminPermission('POST',edit)).toBeNull();
  expect(requiredAdminPermission('GET',save)).toBeNull();
  for(const role of denied) {
    expect((await form('',role)).status).not.toBe(200);
    expect((await write({lower_order_switch:1},version,undefined,role)).status).not.toBe(200);
  }
  for(const query of ['?tab_id=18','?tab_id=020','?tab_id=20&tab_id=20','?store_id=0'])
    expect((await form(query)).status).not.toBe(200);
  expect((await form('',full,{'x-supplier-id':'7'})).status).not.toBe(200);
  for(const bad of [{},{sms_token:'PRIVATE'},{sms_account:'123'},{tab_id:20},{price_revision_switch:2},
    {lower_order_switch:true},{lower_order_switch:0},'{"lower_order_switch":0,"lower_order_switch":1}'])
    expect((await write(bad,version)).status).not.toBe(200);
  for(const h of [{'X-Admin-Confirmed':'no'},{'If-Match':'*'},{Origin:'https://other.invalid'},{'x-store-id':'2'}])
    expect((await write({lower_order_switch:1},version,undefined,full,h)).status).not.toBe(200);
  expect(await state()).toEqual(before);
  expect(cache).not.toHaveBeenCalled();
});
it('binds review and replay to the actor, rolls back stale catalog edits and retries lost invalidation only',async()=>{
  const before=(await form()).data.revision,body={price_revision_switch:1};
  expect((await write(body,before,undefined,second)).status).toBe(409);
  await f.db.update(systemNotification).set({systemTitle:'new'}).where(eq(systemNotification.id,4));
  expect((await write(body,before)).status).toBe(409);
  const version=(await form()).data.revision,key=crypto.randomUUID();
  cache.mockRejectedValueOnce(Error('offline'));
  expect(await write(body,version,key)).toMatchObject({status:200,data:{cache_status:'pending'}});
  const saved=await state();
  expect(await write(body,version,key)).toMatchObject({status:200,data:{replayed:true,cache_status:'cleared'}});
  expect((await write({price_revision_switch:0},version,key)).status).toBe(409);
  expect((await write(body,version,key,second)).status).toBe(409);
  expect(await state()).toEqual(saved);
});
it('handles a current-only catalog and dispatches only from the real order notification consumer',async()=>{
  await f.exec('DELETE FROM system_config WHERE config_tab_id=20; DELETE FROM system_config_tab WHERE id=20; UPDATE system_notification SET is_sms=1 WHERE id=3');
  const data=(await form()).data;
  expect(data.tab_id).toBeNull();
  expect(data.rules.map(r=>r.value)).toEqual([0,null,0]);
  expect((await form('?tab_id=18')).status).not.toBe(200);
  expect((await write({unpid_order_switch:1},data.revision)).status).not.toBe(200);
  const event={id:1,aggregateId:42,eventKey:ORDER_DELIVERY_NOTICE_EVENT+':42',eventType:ORDER_DELIVERY_NOTICE_EVENT,
    payload:{orderId:42,orderNo:'ORDER42',userId:32,deliveryType:'express' as const,deliveryName:'快递',deliveryId:'SF42',userAddress:'模拟收货地'}};
  const consume=()=>withTx(f.session.container,tx=>processOrderNotificationOutboxEvent(tx,event,100));
  await consume();
  expect((await state()).deliveries).toEqual([]);
  const result=await write({deliver_goods_switch:1},data.revision);
  expect(result.status).toBe(200);
  expect((await state()).deliveries).toEqual([]);
  await consume();
  const after=await state();
  expect(after.deliveries).toMatchObject([{channel:'sms',target:'13800111111',templateCode:'55123',noticeMark:'order_postage_success',eventKey:event.eventKey}]);
  expect((await write({deliver_goods_switch:0},result.data.revision)).status).toBe(200);
  await consume();
  expect((await state()).deliveries).toEqual(after.deliveries);
});
it('rejects duplicate, unavailable, hidden, misplaced or unconfigured sources',async()=>{
  for (const smsId of ['', ' ', '0', ' 0 ']) {
    await f.db.update(systemNotification).set({smsId}).where(eq(systemNotification.id,4));
    const before=await state();
    expect((await write({price_revision_switch:1},(await form()).data.revision)).status).not.toBe(200);
    expect(await state()).toEqual(before);
  }
  await f.exec("UPDATE system_notification SET is_sms=0 WHERE id=1; UPDATE system_config SET status=0 WHERE id=2");
  expect((await form()).status).toBe(409);
  await f.exec("UPDATE system_config SET status=1,config_tab_id=18 WHERE id=2");
  expect((await form()).status).toBe(409);
  await f.exec("UPDATE system_config SET config_tab_id=20 WHERE id=2; INSERT INTO system_notification(mark) VALUES ('order_pay_success')");
  expect((await form()).status).toBe(409);
  await f.exec("TRUNCATE system_notification,system_config");
  expect((await form()).status).not.toBe(200);
});
it('rolls back config, templates and log when an audit trigger changes a template',async()=>{
  const before=await state();
  await f.exec(`CREATE FUNCTION damage_sms() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN UPDATE system_notification SET sms_id='changed' WHERE id=2; RETURN NEW; END $$;
    CREATE TRIGGER damage_sms AFTER INSERT ON system_log FOR EACH ROW EXECUTE FUNCTION damage_sms()`);
  try {
    expect((await write({deliver_goods_switch:1},(await form()).data.revision)).status).toBe(409);
    expect(await state()).toEqual(before);
    expect(cache).not.toHaveBeenCalled();
  }finally{await f.exec('DROP TRIGGER damage_sms ON system_log');}
});
