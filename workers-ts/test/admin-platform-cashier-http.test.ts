import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { offlineOrderBalance } from '@/models/candidates/offline_order_balance';
import { offlineOrderExternalPayment } from '@/models/candidates/offline_order_external_payment';
import { offlineOrderPaymentDispatch } from '@/models/candidates/offline_order_payment_dispatch';
import { offlineOrderPaymentSelection } from '@/models/candidates/offline_order_payment_selection';
import { otherOrder, paymentReconciliationCase, storeOrderEconomize, systemAdmin, systemConfig, systemMenus, systemRole, user, userBill, userMoney } from '@/models/schema';
import { offlineOrderAdmission } from '@/models/candidates/offline_order_admission';
import { requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { WechatMiniProgramCodeService } from '@/services/wechat/WechatMiniProgramCodeService';
import { parseOfflineScan } from '../../view/admin-ts/src/utils/offlineScan';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session } = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock('@/lib/di', async original => ({ ...await original<typeof import('@/lib/di')>(), createAdminDatabaseSession:session }));
const prefix = '/adminapi/supplier/order/', list = prefix+'scan_list', scan = prefix+'offline_scan';
const order = 'order.view', stats = 'supplier_order_statistics.view', base = order+','+stats;
const records = 'platform_cashier_records.view', code = 'platform_cashier_code.view';
const reader = base+','+records, printer = base+','+code, all = reader+','+code, division = all+',product.view';
const denied = [base,order,stats,records,code,base+',761,801',order+','+records+','+code,stats+','+records+','+code];
let f: Awaited<ReturnType<typeof adminLegacyHttp>>;
const headers = {'X-Admin-Cashier-Scope':'platform'};
const start = Date.parse('2026-03-01T00:00:00+08:00')/1000;
const fetcher = vi.fn<typeof fetch>();

beforeAll(async () => {
  vi.stubGlobal('fetch',fetcher.mockRejectedValue(Error('unexpected external call')));
  f = await adminLegacyHttp([user,otherOrder,offlineOrderAdmission,systemConfig,
    offlineOrderBalance, offlineOrderExternalPayment, offlineOrderPaymentSelection, offlineOrderPaymentDispatch,
    paymentReconciliationCase, storeOrderEconomize, userBill, userMoney],[all,division,reader,printer,...denied]);
  session.mockReturnValue(f.session);
  f.env.OFFLINE_H5_RETURN_ORIGIN = 'https://checkout.example.test';
  await f.db.update(systemAdmin).set({divisionId:9}).where(eq(systemAdmin.id,8101));
  await f.db.insert(systemMenus).values([list,scan].map((path,i)=>({id:i?801:761,type:1,authType:2,access:1,
    methods:'GET',apiUrl:path.slice(10),uniqueAuth:i?code:records})));
  await f.db.insert(user).values([{uid:9,nickname:'用户_甲',phone:'13912345678'},{uid:10,nickname:'用户乙'}]);
  const common = { type:3,paid:1,uid:9,money:'15.50',payPrice:'12.40',tradeNo:'PRIVATE',addTime:start };
  await f.db.insert(otherOrder).values([
    {id:1,orderId:'before',...common,addTime:start-1},
    {id:2,orderId:'first',...common},
    {id:3,orderId:'last',...common,uid:10,addTime:start+86399},
    {id:4,orderId:'after',...common,uid:10,addTime:start+86400},
    {id:5,orderId:'STORE',...common,storeId:9},
    {id:6,orderId:'STAFF',...common,staffId:9},
    {id:7,orderId:'MEMBER',...common,type:1},
    {id:8,orderId:'UNPAID',...common,paid:0},
  ]);
},30000);
afterAll(async () => { vi.unstubAllGlobals(); await f?.close(); });

async function get(path:string, role:string|null = all, h:Record<string,string> = headers) {
  const reply = await f.request(path,role,'GET',undefined,h);
  expect(reply.headers.get('cache-control')).toContain('no-store');
  const body = await reply.json<{status:number;data:Record<string,unknown>}>();
  expect(JSON.stringify(body)).not.toMatch(/PRIVATE|13912345678|STORE|STAFF|MEMBER|UNPAID/);
  return body;
}
it('requires platform scope and separate non-numeric grants on top of both original admin roles',async () => {
  for (const path of [list,scan]) {
    expect(requiredAdminPermission('GET',path)).toBe(path===list?records:code);
    expect(requiredAdminPermission('POST',path)).toBeNull();
    for (const role of [null,'customer',division,path===list?printer:reader,...denied])
      expect((await get(path,role)).status,String(role)).not.toBe(200);
    for (const h of [{},{...headers,'X-Supplier-Id':'9'},{...headers,'X-Store-Id':'9'},
      {...headers,'Origin':'https://else.test'},{...headers,'Purpose':'prefetch'},{...headers,'X-Admin-Id':'1'}])
      expect((await get(path,all,h)).status).not.toBe(200);
    for (const q of ['supplier_id=9','store_id=9','scope=platform','type=1&type=0','uid=9'])
      expect((await get(path+'?'+q)).status).not.toBe(200);
  }
  expect(fetcher).not.toHaveBeenCalled();
});
it('counts only platform rows, keeps unverified payments distinct and does not mutate the ledger',async () => {
  const snapshot = () => f.db.select().from(otherOrder).orderBy(otherOrder.id);
  const before = await snapshot();
  expect(await get(list+'?limit=1&page=2',reader)).toMatchObject({status:200,data:{scope:'platform',page:2,limit:1,count:4,list:[
    {order_id:'last',recorded_paid:1,paid:null,state:'UNVERIFIED',reason:'MISSING_ADMISSION',money:'15.50',pay_price:'12.40',true_price:'3.10'},
  ]}});
  expect(await get(list+'?add_time=2026-03-01')).toMatchObject({status:200,data:{count:2,list:[{id:3},{id:2}]}});
  expect(await get(list+'?name=_&add_time=2026/03/01%20-%202026/03/01')).toMatchObject({status:200,data:{count:1,list:[{id:2,phone:''}]}});
  for (const q of ['name=%25','order_id=first&name=missing','order_id=STORE','order_id=UNPAID','page=9&name=nope'])
    expect(await get(list+'?'+q)).toMatchObject({status:200,data:{count:0,list:[]}});
  for (const q of ['page=01','limit=21','page=10001','add_time=2026-02-29','add_time=2026-02-12~2026-02-11','name=%20','paid=0'])
    expect((await get(list+'?'+q)).status).not.toBe(200);
  expect(await snapshot()).toEqual(before);
});
it('returns validated H5 raw code or poster for the configured platform only',async () => {
  for (const type of [0,1] as const) {
    const reply = await get(scan+'?type='+type,printer);
    expect(reply.status).toBe(200);
    const {scope,...data} = reply.data;
    expect(scope).toBe('platform');
    expect(parseOfflineScan(data,type)).toMatchObject({wechatUrl:'https://checkout.example.test/#/pages/annex/offline_pay/index',
      routineStatus:'not_configured'});
  }
  expect((await get(scan+'?type=2')).status).not.toBe(200);
  expect(fetcher).not.toHaveBeenCalled();
});
it('does not disclose a delayed image after only the dedicated cashier grant is revoked',async () => {
  const issue = vi.spyOn(WechatMiniProgramCodeService.prototype,'createOfflineCashierDataUrl').mockImplementationOnce(async () => {
    await f.db.update(systemRole).set({rules:reader}).where(eq(systemRole.id,8100));
    return null;
  });
  try {
    const reply = await get(scan);
    expect(issue).toHaveBeenCalledOnce();
    expect(reply.status).not.toBe(200);
    expect(JSON.stringify(reply)).not.toContain('checkout.example.test');
  } finally {
    issue.mockRestore();
    await f.db.update(systemRole).set({rules:all}).where(eq(systemRole.id,8100));
  }
});

it('requires a complete wallet trail for a paid projection and detects a changed ledger amount on the next snapshot',async () => {
  const uid = 9, orderId = 90, orderNo = 'xx'+'c'.repeat(30), payPrice = '12.40', paidAt = start+8;
  await f.db.insert(otherOrder).values({id:orderId,orderId:orderNo,uid,type:3,paid:1,money:payPrice,memberPrice:payPrice,
    payPrice,payType:'yue',payTime:paidAt,channelType:'h5',addTime:start});
  await f.db.insert(offlineOrderAdmission).values({uid,orderId,orderNo,requestKey:crypto.randomUUID(),requestHash:'a'.repeat(64),
    rawPrice:payPrice,payPrice,memberActive:false,discountPercent:0,channel:'h5',createdAt:start});
  await f.db.insert(offlineOrderPaymentSelection).values({orderId,selectionKey:crypto.randomUUID(),uid,orderNo,
    rail:'yue',profile:'',transactionType:'',appId:'',merchantId:'',payerId:'',payPrice,createdAt:paidAt});
  await f.db.insert(userMoney).values({id:55,uid,linkId:orderNo,type:'offline_scan',pm:0,status:1,
    number:payPrice,balance:'87.60',addTime:paidAt});
  await f.db.insert(offlineOrderBalance).values({orderId,orderNo,uid,payPrice,balanceBefore:'100.00',balanceAfter:'87.60',moneyId:55,
    integralBefore:0,integralAfter:0,integralReward:0,integralRate:'0',memberBonus:0,memberActive:false,promoted:false,
    policy:{balance:'1',yue:'1',member:'0',rate:'0',brokerage:'0',mode:'1',threshold:'0'},paidAt});
  const path = list+'?order_id='+orderNo;
  const proved = await get(path);
  expect(proved).toMatchObject({status:200,data:{count:1,list:[{order_id:orderNo,paid:true,paid_at:paidAt,state:'PAID',pay_type:'yue'}]}});
  expect(JSON.stringify(proved)).not.toMatch(/87\.60|100\.00|requestKey|selectionKey/);
  await f.db.update(userMoney).set({number:'12.39'}).where(eq(userMoney.id,55));
  expect(await get(path)).toMatchObject({status:200,data:{count:1,list:[
    {recorded_paid:1,paid:null,paid_at:null,state:'UNVERIFIED',reason:'EVIDENCE_MISMATCH'},
  ]}});
});
