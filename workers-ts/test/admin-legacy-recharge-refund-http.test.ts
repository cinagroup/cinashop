import { eq } from 'drizzle-orm';
import { afterAll,afterEach,beforeAll,beforeEach,expect,it,vi } from 'vitest';
import { systemAdmin,systemMenus,systemRole,user,userRecharge } from '@/models/schema';
import { AdminPermissionService, requiredAdminPermission } from '@/services/admin/AdminPermissionService';
import { RECHARGE_REFUND_VERSION } from '@/services/payment/RechargeRefundRequest';
import { ApiErrorCode } from '@/utils/errors';
import { adminLegacyHttp } from './helpers/adminLegacyHttp';

const { session, execute } = vi.hoisted(() => ({ session:vi.fn(), execute:vi.fn() }));
vi.mock('@/lib/di',async original => ({...await original<typeof import('@/lib/di')>(),createAdminDatabaseSession:session}));
vi.mock('@/services/admin/AdminRechargeRefundExecutionService',async original => ({
  ...await original<typeof import('@/services/admin/AdminRechargeRefundExecutionService')>(),executeAdminRechargeRefund:execute,
}));
const root='/adminapi/finance/recharge/', target=root+'81', form=target+'/refund_edit';
const refund='recharge_order.refund', view='recharge_order.view', full=view+','+refund;
const other='refund.manage,order.manage', numeric='7101,7102', divided=full+',bill.view';
const roles=[full,view,refund,other,numeric,divided];
const key='00000000-0000-4000-8000-000000000001', fingerprint='a'.repeat(64);
const version=RECHARGE_REFUND_VERSION;
const data={version,rechargeId:81,recoverGift:false,quoteFingerprint:fingerprint};
const scope = 'X-Recharge-Refund-Scope';
const confirmation = `recharge-refund:81:${key}:retain:${fingerprint}`;
const write={'Content-Type':'application/json','Idempotency-Key':key,'X-Admin-Confirmed':confirmation};
let f:Awaited<ReturnType<typeof adminLegacyHttp>>;
beforeAll(async()=>{
  vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('No external calls'));
  f=await adminLegacyHttp([user,userRecharge],roles);
  session.mockReturnValue(f.session);
  await f.db.update(systemAdmin).set({divisionId:1}).where(eq(systemAdmin.id,8105));
  await f.db.insert(systemMenus).values([
    {id:7101,type:1,authType:2,access:1,methods:'GET',apiUrl:root+':id/refund_edit'},
    {id:7102,type:1,authType:2,access:1,methods:'PUT',apiUrl:root+':id'},
  ]);
  await f.db.insert(user).values({uid:78,account:'private-user',nowMoney:'12.35'});
},30000);
beforeEach(async()=>{
  session.mockClear(); f.session.close.mockClear(); execute.mockReset();
  await f.db.update(systemRole).set({rules:full}).where(eq(systemRole.id,8100));
  await f.db.delete(userRecharge);
  await f.db.insert(userRecharge).values({
    id:81,uid:78,orderId:'czDemo81',rechargeType:'weixin',price:'12.34',givePrice:'2.01',refundPrice:'0.00',
    paid:1,tradeNo:'private-trade',authCode:'private-code',remarks:'private-note',
  });
});
afterEach(()=>{
  expect(fetch).not.toHaveBeenCalled();
  expect(f.session.close).toHaveBeenCalledTimes(session.mock.calls.length);
});
afterAll(async()=>{await f?.close();vi.restoreAllMocks();});
async function call(path:string, role:string|null=full, body?:string, headers:Record<string,string>={}){
  const writing=body!==undefined;
  const response=await f.request(path,role,writing?'PUT':'GET',body,{
    [scope]:'v1:admin:'+(8100+roles.indexOf(role??'')),...(writing?write:{}),...headers,
  });
  expect(response.headers.get('cache-control')).toContain('no-store');
  const result=await response.json<{status:number;msg:string;data:unknown}>();
  expect(JSON.stringify(result)).not.toMatch(/private-|SELECT |walletBefore|now_money|trade_no|auth_code/u);
  if(result.status!==200)expect(result.data).toBeNull();
  return result;
}
const put=(headers:Record<string,string>={}, body=JSON.stringify(data))=>call(target,full,body,headers);

it('separates the two verbs and requires explicit refund and list grants in the platform session',async()=>{
  expect(requiredAdminPermission('GET',form)).toBe(refund);
  expect(requiredAdminPermission('PUT',target)).toBe(refund);
  expect(requiredAdminPermission('DELETE',target)).toBe('recharge_order.delete');
  expect(requiredAdminPermission('DELETE',form)).toBeNull();
  for(const path of [target,form]) {
    for(const method of ['POST','HEAD','PATCH',path===target?'GET':'PUT'])
      expect(requiredAdminPermission(method,path)).toBeNull();
    for(const bad of ['0','01','%38%31','2147483648','81/extra'])
      expect(requiredAdminPermission(path===form?'GET':'PUT',path.replace('81',bad))).toBeNull();
  }
  expect(await new AdminPermissionService(f.session.container).resolveRulePermissionKeys(numeric)).toEqual([]);
  for(const role of [null,'customer',view,refund,other,numeric,divided]){
    const code=role===null?ApiErrorCode.ERR_LOGIN:ApiErrorCode.ERR_AUTH;
    for(const result of [await call(form,role),await call(target,role,JSON.stringify(data))])
      if(role==='customer')expect(result.status).not.toBe(200);else expect(result.status,String(role)).toBe(code);
  }
  expect(execute).not.toHaveBeenCalled();
});
it('reads a form without reserving, authorizing a quote or disclosing wallet/payment evidence',async()=>{
  const before=await f.db.select().from(userRecharge);
  const result=await call(form);
  expect(result.status,result.msg).toBe(200);
  expect(result.data).toEqual({version,rechargeId:81,orderNo:'czDemo81',buyerUid:78,principal:'12.34',gift:'2.01',
    action:target,method:'PUT',quoteRequired:true,choices:[
      {recoverGift:false,walletDebitCents:1234,sufficient:true},
      {recoverGift:true,walletDebitCents:1435,sufficient:false},
    ]});
  expect(await f.db.select().from(userRecharge)).toEqual(before);
  expect((await f.db.select().from(user))[0].nowMoney).toBe('12.35');
  expect(execute).not.toHaveBeenCalled();
});
it('refuses stale roles, historical refunds, inactive wallets, unsupported channels and unpaid orders',async()=>{
  for(const change of [{paid:0},{rechargeType:'balance'},{rechargeType:'routine'},{refundPrice:'12.34'},
    {refundPrice:'0.01'},{uid:5000},{price:'0.00'},{orderId:'invalid'}]){
    const [row]=await f.db.select().from(userRecharge);
    await f.db.update(userRecharge).set(change);
    try { expect([400,404]).toContain((await call(form)).status); }
    finally {await f.db.update(userRecharge).set(row);}
  }
  await f.db.update(user).set({isDel:1});
  try { expect((await call(form)).status).toBe(400); }
  finally { await f.db.update(user).set({isDel:0}); }
  await f.db.update(systemRole).set({rules:view}).where(eq(systemRole.id,8100));
  expect((await put()).status).toBe(ApiErrorCode.ERR_AUTH);
  expect(execute).not.toHaveBeenCalled();
});
it('rejects ambiguous identities, unconfirmed GET data and cross-site requests',async()=>{
  for(const h of ['Idempotency-Key','X-Admin-Confirmed','purpose','X-Supplier-Id','X-Store-Id','X-Http-Method-Override',
    'sec-fetch-site','content-length','X-Tenant-Id','Origin','Referer'])expect((await call(form,full,undefined,{[h]:'1'})).status,h).not.toBe(200);
  for(const path of [form+'?price=1',form.replace('81','081'),form.replace('81','%38%31')])expect((await call(path)).status).not.toBe(200);
  expect((await call(form,full,undefined,{[scope]:'v1:admin:8101'})).status).toBe(412);
  expect(execute).not.toHaveBeenCalled();
});
it('rejects guessed amounts, duplicate JSON, altered confirmation, invalid scope or a different quote before execution',async()=>{
  for(const change of [{rechargeId:82},{version:'old'},{amount:1},{uid:78},{recoverGift:true},{recoverGift:1},
    {quoteFingerprint:'b'.repeat(64)},{quoteFingerprint:''}])
    expect((await put({},JSON.stringify({...data,...change}))).status).not.toBe(200);
  for(const body of ['{}','null','[]','{"recoverGift":true,'+JSON.stringify(data).slice(1), ' '.repeat(4100)+JSON.stringify(data)])
    expect((await put({},body)).status).not.toBe(200);
  for(const h of ['Idempotency-Key','X-Admin-Confirmed','Content-Type',scope,'Origin','Content-Encoding','X-Method-Override'])
    expect((await put({[h]:'other'})).status,h).not.toBe(200);
  expect(execute).not.toHaveBeenCalled();
});
it('passes exact original operations to the existing engine, including after a prior refund settled',async()=>{
  execute.mockResolvedValue({replayed:true,receipt:{rechargeId:81}});
  for(const price of ['0.00','12.34']){
    await f.db.update(userRecharge).set({refundPrice:price});
    const result=await put();
    expect(result.status,result.msg).toBe(200);
    expect(result.data).toEqual({replayed:true,receipt:{rechargeId:81}});
    const [container,env,actor,id,uuid,request]=execute.mock.calls.at(-1)!;
    expect(container).toBe(f.session.container); expect(env.APP_KEY).toBe(f.env.APP_KEY);
    expect(actor.id).toBe(8100); expect([id,uuid,request]).toEqual([81,key,data]);
  }
  const recover={...data,recoverGift:true};
  await put({'X-Admin-Confirmed':confirmation.replace('retain','recover')},JSON.stringify(recover));
  expect(execute.mock.calls.at(-1)![5]).toEqual(recover);
  expect(execute).toHaveBeenCalledTimes(3);
});

it.each(['role','division','relation'])('rechecks a changed %s in the actual admission transaction before touching payment data',async change=>{
  const actual=await vi.importActual<typeof import('@/services/admin/AdminRechargeRefundExecutionService')>(
    '@/services/admin/AdminRechargeRefundExecutionService');
  execute.mockImplementationOnce(async (...args: Parameters<typeof actual.executeAdminRechargeRefund>)=>{
    if(change==='role')await f.db.update(systemRole).set({rules:refund}).where(eq(systemRole.id,8100));
    else await f.db.update(systemAdmin).set(change==='division'?{divisionId:9}:{relationId:9}).where(eq(systemAdmin.id,8100));
    return actual.executeAdminRechargeRefund(...args);
  });
  try {
    const result=await put();
    expect(execute).toHaveBeenCalledOnce();
    expect(result.status,result.msg).toBe(ApiErrorCode.ERR_AUTH);
    expect((await f.db.select().from(user))[0].nowMoney).toBe('12.35');
    expect((await f.db.select().from(userRecharge))[0].refundPrice).toBe('0.00');
  } finally {
    await f.db.update(systemAdmin).set({divisionId:0,relationId:0}).where(eq(systemAdmin.id,8100));
    await f.db.update(systemRole).set({rules:full}).where(eq(systemRole.id,8100));
  }
});
