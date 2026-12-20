import { createHash } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Env } from '@/env';
import { DadaCityDeliveryProvider, dadaApiSignature } from '@/services/delivery/DadaCityDeliveryProvider';

const credentials={appKey:'test-merchant',sourceId:'test-source',clientId:'test-client',appSecret:'test-secret'};
const provider=new DadaCityDeliveryProvider({} as Env, async()=>credentials);
const network=vi.fn<typeof fetch>();
const id='synthetic-D23', now=1800000000;
const current={orderId:id,statusCode:2,fetchTime:'',finishTime:'',cancelTime:'',
  transporterName:'合成骑手',transporterPhone:'13300000000',orderFinishCode:'5541'};
const ok=(result:unknown)=>Response.json({status:'success',code:0,errorCode:0,result});
beforeEach(()=>{network.mockReset();vi.stubGlobal('fetch',network);});
afterEach(()=>{vi.unstubAllGlobals();});

function checkRequest(suffix:string,params:object){
  expect(network).toHaveBeenCalledTimes(1);
  const [url,init]=network.mock.calls[0];
  expect(url).toBe('https://newopen.imdada.cn/api/order/'+suffix);
  expect(init).toMatchObject({method:'POST',redirect:'error',signal:expect.any(AbortSignal)});
  const {signature,...fields}=JSON.parse(String(init?.body));
  expect(fields).toEqual({app_key:credentials.appKey,source_id:credentials.sourceId,format:'json',v:'1.0',
    timestamp:expect.any(Number),body:JSON.stringify(params)});
  expect(signature).toBe(dadaApiSignature(fields,credentials.appSecret));
}
it('normalizes the detail contract into the query event used by reconciliation',async()=>{
  network.mockResolvedValueOnce(ok(current));
  const event=await provider.query(id,now);
  expect(event).toMatchObject({source:'query',providerOrderId:id,clientId:credentials.clientId,providerStatus:'2',
    riderName:current.transporterName,riderMobile:current.transporterPhone,finishCode:'5541',providerUpdateTime:now,
    state:{state:'WAITING_PICKUP',terminal:false}});
  expect(JSON.stringify(event.payload)).not.toMatch(/合成骑手|13300000000|5541|test-secret/);
  checkRequest('status/query',{order_id:id});
});
it('requires a pre-pickup provider status and explicit empty timestamps for cancellation',async()=>{
  for(const [result,eligible] of [
    [current,true],[{...current,statusCode:"2"},false],[{...current,statusCode:1},true],[{...current,finishTime:undefined},false],
    [{...current,statusCode:3},false],[{...current,statusCode:8},false],[{...current,statusCode:100},false],
    [{order_id:id,status:2},false],[{origin_id:id,order_status:'1'},false],
  ] as const){
    network.mockResolvedValueOnce(ok(result));
    expect(await provider.queryDetail(id,now)).toMatchObject({cancellable:eligible,cancellationFee:null});
  }
});
it.each([
  {orderId:undefined},{orderId:'other'},{order_id:'other'},{origin_id:'other'},{orderId:' '+id},{orderId:[id]},
  {status:5},{order_status:4},{statusCode:[]},{fetchTime:'2026-10-01'},{finishTime:'2026-10-02'},{cancelTime:'2026-10-02'},
  {statusCode:5,finishTime:'2026-10-02'},{statusCode:4,cancelTime:'2026-10-02'},{statusCode:' 5'},
  {dm_mobile:'13300000001'},{finish_code:'5542'},
])('refuses contradictory or unbound evidence %j',async change=>{
  network.mockResolvedValueOnce(ok({...current,...change}));
  await expect(provider.query(id,now)).rejects.toThrow(/dada/);
  expect(network).toHaveBeenCalledTimes(1);
});
it('separates a cancellation result, confirmation of the terminal status, and the fee',async()=>{
  const raw='{"status":"success","code":0,"result":{"deduct_fee":2.1000,"private":"not-returned"}}';
  network.mockResolvedValueOnce(new Response(raw));
  const receipt=await provider.cancelOnce(id,5,'顾客修改地址');
  expect(receipt).toEqual({fee:'2.10',digest:createHash('sha256').update(raw).digest('hex')});
  checkRequest('formalCancel',{order_id:id,cancel_reason_id:5,cancel_reason:'顾客修改地址'});
  for(const [amount,fee] of [[undefined,null],[null,null],[0,'0.00'],['999999.99','999999.99'],[2.1,'2.10']] as const) {
    network.mockResolvedValueOnce(ok({orderId:id,statusCode:5,deductFee:amount}));
    expect(await provider.queryDetail(id,now)).toMatchObject({cancellable:false,cancellationFee:fee,
      event:{providerStatus:'5',state:{state:'CANCELLED',cancelsDelivery:true}}});
    network.mockResolvedValueOnce(ok({deduct_fee:amount}));
    expect((await provider.cancelOnce(id,5,'顾客修改地址')).fee).toBe(fee);
  }
});
it.each(['-1','1e-12','1.0000000000000000001','1000000','"0.005"','" 0"','false','[]',
  '2,"deduct_fee":0','1,"deduct\\u005ffee":2','0,"deductFee":1','0,"order_id":"wrong"'])(
  'never rounds, rebinds or resubmits a disputed charge %s',async amount=>{
    network.mockResolvedValueOnce(new Response('{"status":"success","code":0,"result":{"deduct_fee":'+amount+'}}'));
    await expect(provider.cancelOnce(id,1,'地址修改')).rejects.toThrow('dada_cancel_unknown');
    expect(network).toHaveBeenCalledTimes(1);
  });
it('fails privately on ambiguous transport and envelope failures with no automatic retry',async()=>{
  for(const response of [new Response(null,{status:302}),new Response('x'.repeat(32769)),
    new Response('{"code":0,"status":"success","result":{},"result":{}}'),
    Response.json({code:0,status:'success',errorCode:19,result:{}}),
    Response.json({code:[0],status:'success',result:{}}),new Response(new Uint8Array([255]))]){
    network.mockResolvedValueOnce(response);
    await expect(provider.cancelOnce(id,1,'用户取消')).rejects.toThrow('dada_cancel_unknown');
  }
  network.mockRejectedValueOnce(Error('test-secret'));
  await expect(provider.cancelOnce(id,1,'用户取消')).rejects.toThrow('dada_cancel_unknown');
  expect(network).toHaveBeenCalledTimes(7);
});
it('never contacts Dada for malformed references and invalid reasons',async()=>{
  await expect(provider.query('bad/id')).rejects.toThrow();
  await expect(provider.cancelOnce(id,0,'用户取消')).rejects.toThrow();
  for(const reason of ['','\n',' a','x'.repeat(256)]) await expect(provider.cancelOnce(id,1,reason)).rejects.toThrow();
  expect(network).not.toHaveBeenCalled();
});

it.each(['"code":1e-999','"errorCode":1e-999,"code":0','"code":0,"statusCode":2.00000000000000000001'])(
  'rejects numeric tokens that would round to a trusted code in JS %s',async fragment=>{
    const [codes,status='2']=fragment.split(',"statusCode":');
    network.mockResolvedValueOnce(new Response('{'+codes+',"status":"success","result":{"orderId":"'+id+'","statusCode":'+status+'}}'));
    await expect(provider.queryDetail(id,now)).rejects.toThrow('dada_query_unverified');
  });
