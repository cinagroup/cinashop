import { describe,expect,it } from 'vitest';
import { erpReadJson,erpUniqueJson,parseErpCallback } from '@/services/erp/ErpInput';
describe('bounded ERP callback JSON and exact legacy business selectors',()=>{
  it.each(['{"so_id":"A","so_id":"B"}','{"a":{"x":1,"x":2}}','{"a":[{"x":1,"\\u0078":2}]}','{"__proto__":{}}','{"a":1,}','{"a":-0}','{"x":"\\ud800"}'])('rejects ambiguous JSON %s',raw=>expect(()=>erpUniqueJson(raw)).toThrow());
  it('retains zero and escaped values without accepting duplicate escaped keys',()=>expect(erpUniqueJson('{"qty":0,"text":"雪\\/\\ud83d\\ude00"}')).toEqual({qty:0,text:'雪/😀'}));
  it('rejects an oversized/deep body and missing JSON content type',async()=>{
    expect(()=>erpUniqueJson('['.repeat(21)+'0'+']'.repeat(21))).toThrow();expect(()=>erpUniqueJson(' '.repeat(262145))).toThrow();
    await expect(erpReadJson(new Request('https://erp.invalid',{method:'POST',body:'{}'}))).rejects.toThrow('JSON');
  });
  it('rejects invalid UTF-8 instead of silently replacing signed input bytes',async()=>{
    await expect(erpReadJson(new Request('https://erp.invalid',{method:'POST',body:new Uint8Array([0xff]),headers:{'content-type':'application/json'}}))).rejects.toThrow('UTF-8');
  });
  it('projects inventory by real SKU code and shop with zero valid',()=>expect(parseErpCallback('stock',{datas:[{sku_id:'SKU-A',shop_id:12,qty:0}]})).toEqual({kind:'stock',items:[{code:'SKU-A',shopId:12,quantity:0,modified:'',sourceId:''}]}));
  it.each([{datas:[{sku_id:'SKU-A',shop_id:12,qty:0},{sku_id:'SKU-A',shop_id:12,qty:3}]},{datas:[{sku_id:'SKU-A',shop_id:12,qty:-1}]},{datas:[{sku_id:'SKU-A',shop_id:12,qty:1.5}]},{datas:[],admin_id:1}])('rejects ambiguous or invalid stock rows',value=>expect(()=>parseErpCallback('stock',value)).toThrow());
  it('uses full ERP order string, retaining underscores rather than guessing local base IDs',()=>expect(parseErpCallback('cancel',{so_id:'actual_local_root_2',remark:'取消'})).toEqual({kind:'cancel',orderId:'actual_local_root_2',remark:'取消'}));
  it('projects real express and immutable row selectors',()=>expect(parseErpCallback('deliver',{o_id:11,so_id:'root_2',l_id:'TRACK',lc_id:'SF',logistics_company:'顺丰',items:[{sku_id:'SKU-A',qty:2,outer_oi_id:'row-1'}]})).toMatchObject({kind:'deliver',providerOrderId:11,items:[{code:'SKU-A',quantity:2,externalRowId:'row-1'}]}));
  it('does not silently approve cancel-receive action or caller actor fields',()=>{
    expect(()=>parseErpCallback('refund-receive',{action_name:'取消收货'})).toThrow('尚不支持');expect(()=>parseErpCallback('cancel',{so_id:'A',admin_id:1})).toThrow('未知');
  });
});

describe('ERP exact numeric fields', () => {
  it.each(['1e-400','0.999999999999999999999','1.00000000000000001','100000000000000001e-17','-2.00000000000000001'])(
    'refuses a fractional token before conversion to the integer %s', token => {
      expect(() => erpUniqueJson('{"items":[{"qty":' + token + '}]}')).toThrow();
    });
  it('keeps valid decimals and exact integer scales', () => {
    expect(erpUniqueJson('[0.00,6.000,0.001e3,60e-1,1.24e2,0.25,1.5e-1,0e-400,"1e-400"]'))
      .toEqual([0,6,1,6,124,0.25,0.15,0,'1e-400']);
  });
  it.each(['application/json','application/json;charset=UTF-8','Application/JSON ; charset = "utf-8"'])(
    'accepts UTF-8 JSON with %s', async contentType => {
      const request = new Request('https://erp.invalid',{ method:'POST', body:'{"id":2}', headers:{ 'content-type':contentType } });
      expect(await erpReadJson(request)).toEqual({id:2});
    });
});

it('enforces cent precision on selected JSON keys without rounding or changing unrelated numbers', () => {
  const amounts = new Set(['price']);
  expect(erpUniqueJson('{"price":12300e-4,"weight":0.125,"rows":[{"price":0.01000}]}', amounts))
    .toEqual({price:1.23, weight:0.125, rows:[{price:0.01}]});
  expect(erpUniqueJson('{"price":0.125}')).toEqual({price:0.125});
  for (const value of ['0.001','1.23000000000000000001','1231e-3','1e-400','0.0099999999999999999']) {
    expect(() => erpUniqueJson('{"rows":[{"pr\\u0069ce":' + value + '}]}', amounts)).toThrow();
  }
});
