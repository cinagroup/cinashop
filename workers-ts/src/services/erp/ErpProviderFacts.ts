import { erpBinding, erpConflict } from './ErpConnectionPolicy';
import { ServiceUnavailableException } from '@/utils/errors';
import { erpInteger,erpObject,erpText,type ErpCallbackInput,type ErpItem } from './ErpInput';
import { erpCanonical } from './ErpProtocol';
import { ErpProviderClient } from './ErpProviderPolicy';
import type { ErpRuntimeSnapshot } from './ErpOperationService';

export interface ErpObservedOrder {providerOrderId:number;orderId:string;shopId:number;status:string;version:string;
  logisticsId:string;logisticsCompany:string;logisticsCode:string;items:Array<ErpItem&{status:string;skuUnique:string}>}
export interface ErpObservedStock {code:string;quantity:number;orderLock:number;version:string;extras:Record<string,number|null>;supported:boolean;available:number}
export interface ErpObservedReturn {receiptId:number;providerOrderId:number;orderId:string;shopId:number;afterSaleId:number;status:string;version:string;items:ErpItem[]}
const unavailable=()=>new ServiceUnavailableException('ERP 供应商事实不完整，请稍后核对');
const now=()=>Math.floor(Date.now()/1000);
function boundedRows(value:unknown,max:number):unknown[]{if(!Array.isArray(value)||!value.length||value.length>max)throw unavailable();return value;}
function checkApplication(row: Record<string,unknown>, appKey: string) {
  if (Object.hasOwn(row,'app_key') && row.app_key !== appKey) throw mismatch();
}

// Each query asks for the first and only page. Older responses omit counts.
// A last page is not necessarily the whole result, even with has_next=false.
function completePage(data: Record<string,unknown>, rows: unknown, limit: number, appKey: string) {
  const records = boundedRows(rows,limit);
  checkApplication(data,appKey);
  const size = data.page_size;
  if (data.has_next !== false ||
      (Object.hasOwn(data,'page_index') && data.page_index !== 1) ||
      (Object.hasOwn(data,'page_count') && data.page_count !== 1) ||
      (Object.hasOwn(data,'data_count') && data.data_count !== records.length) ||
      (Object.hasOwn(data,'page_size') && (typeof size !== 'number' || !Number.isSafeInteger(size) ||
        size < records.length || size > limit))) throw unavailable();
  return records.map(value => {
    const row = erpObject(value);
    checkApplication(row,appKey);
    return row;
  });
}
function version(row:Record<string,unknown>):string{
  if(typeof row.ts==='number'&&Number.isSafeInteger(row.ts)&&row.ts>0)return String(row.ts);
  return erpText(row.modified,'ERP 事实版本',64);
}
function checkEcho(row:Record<string,unknown>,parent:Record<string,unknown>,fields:string[]){
  if(fields.some(key=>Object.hasOwn(row,key) && row[key]!==parent[key]))throw mismatch();
}
// A row may describe a merged shipment even when its visible so_id
// matches. Neither a merge target nor a different raw order may disappear
// during projection and accidentally match a whole-parcel receipt.
function singleSource(row:Record<string,unknown>,orderId:string){
  if ((row.merge_so_id!=null && row.merge_so_id!=='') ||
    (row.raw_so_id!=null && row.raw_so_id!=='' && row.raw_so_id!==orderId))throw mismatch();
}
function projectedItem(value:unknown,orderId:string,appKey:string):ErpItem{
  const row=erpObject(value);
  checkApplication(row,appKey);
  singleSource(row,orderId);
  // A supplied line identity must agree even when raw_so_id is also
  // present. Keep the canonical projection stable for matching retries.
  if(row.so_id!=null && row.so_id!==orderId)throw mismatch();
  return {code:erpText(row.sku_id,'ERP SKU',50),quantity:erpInteger(row.qty,'ERP 商品数量',1,32767),
    externalRowId:row.outer_oi_id===null||row.outer_oi_id===undefined?'':erpText(row.outer_oi_id,'ERP 商品来源',50,true),
    sourceOrderId:row.raw_so_id===null||row.raw_so_id===undefined?'':erpText(row.raw_so_id,'ERP 来源订单',128,true)};
}
export function projectErpOrders(data:Record<string,unknown>,expectedOrderId:string,appKey:string):ErpObservedOrder[]{
  const rows=completePage(data,data.orders,100,appKey).map(row=>{
    const status=erpText(row.status,'ERP 订单状态',32),orderId=erpText(row.so_id,'ERP 订单标识',128);
    if(orderId!==expectedOrderId)throw unavailable();
    singleSource(data,orderId);
    singleSource(row,orderId);
    checkEcho(data,row,['shop_id','so_id','o_id']);
    const items=boundedRows(row.items,200).map(item=>{const raw=erpObject(item),projected=projectedItem(item,orderId,appKey);
      checkEcho(raw,row,['o_id','shop_id']);return {...projected,
      status:raw.item_status===null||raw.item_status===undefined?status:erpText(raw.item_status,'ERP 商品状态',32),skuUnique:projected.externalRowId};});
    if(new Set(items.map(item=>erpCanonical([item.code,item.externalRowId]))).size!==items.length)throw unavailable();
    return {providerOrderId:erpInteger(row.o_id,'ERP 内部订单'),orderId,shopId:erpInteger(row.shop_id,'ERP 店铺'),status,version:version(row),
      logisticsId:row.l_id===null||row.l_id===undefined?'':erpText(row.l_id,'ERP 物流单号',64,true),
      logisticsCompany:row.logistics_company===null||row.logistics_company===undefined?'':erpText(row.logistics_company,'ERP 物流公司',64,true),
      logisticsCode:row.lc_id===null||row.lc_id===undefined?'':erpText(row.lc_id,'ERP 物流编码',50,true),items};
  });
  if(new Set(rows.map(row=>row.providerOrderId)).size!==rows.length)throw unavailable();return rows.sort((a,b)=>a.providerOrderId-b.providerOrderId);
}
export function projectErpStocks(data:Record<string,unknown>,expectedCodes:readonly string[],shopId:number,appKey:string):ErpObservedStock[]{
  // Inventory is scoped by the default connection binding. A supplied shop
  // must corroborate it, without changing receipt identity for older replies.
  function checkShop(value:Record<string,unknown>){
    if(Object.hasOwn(value,'shop_id') && value.shop_id!==shopId)throw mismatch();
  }
  checkShop(data);
  const rows=completePage(data,data.inventorys,100,appKey).map(row=>{
    const code=erpText(row.sku_id,'ERP SKU',50),quantity=erpInteger(row.qty,'ERP 实物库存',0),orderLock=erpInteger(row.order_lock,'ERP 订单锁库存',0);
    checkShop(row);
    if(!expectedCodes.includes(code))throw unavailable();
    const extras:Record<string,number|null>={};
    for(const key of ['virtual_qty','purchase_qty','in_qty','return_qty','lock_qty','customize_qty_1','customize_qty_2','customize_qty_3']){
      extras[key]=typeof row[key]==='number'&&Number.isSafeInteger(row[key])&&Math.abs(row[key])<=2147483647?row[key] as number:null;
    }
    return {code,quantity,orderLock,version:version(row),extras,supported:Object.values(extras).every(value=>value===0)&&quantity>=orderLock,available:quantity-orderLock};
  });
  if(new Set(rows.map(row=>row.code)).size!==rows.length||expectedCodes.some(code=>!rows.some(row=>row.code===code)))throw unavailable();
  return rows.sort((a,b)=>a.code<b.code?-1:a.code>b.code?1:0);
}
export function projectErpReturns(data:Record<string,unknown>,expected:{orderId:string;providerOrderId:number;shopId:number;afterSaleId:number;refundNo:string},appKey:string):ErpObservedReturn[]{
  const rows=completePage(data,data.datas,50,appKey).map(row=>{
    const result={receiptId:erpInteger(row.io_id,'ERP 退仓标识'),providerOrderId:erpInteger(row.o_id,'ERP 内部订单'),orderId:erpText(row.so_id,'ERP 订单标识',128),
      shopId:erpInteger(row.shop_id,'ERP 店铺'),afterSaleId:erpInteger(row.as_id,'ERP 售后标识'),status:erpText(row.status,'ERP 退仓状态',32),version:version(row),items:boundedRows(row.items,200).map(item=>{
        checkEcho(erpObject(item),row,['o_id','shop_id','as_id','io_id','outer_as_id']);
        return projectedItem(item,expected.orderId,appKey);
      })};
    singleSource(data,expected.orderId);
    singleSource(row,expected.orderId);
    checkEcho(data,row,['o_id','shop_id','as_id','io_id','so_id','outer_as_id']);
    if(row.outer_as_id!=null && row.outer_as_id!==expected.refundNo)throw mismatch();
    if(result.orderId!==expected.orderId||result.providerOrderId!==expected.providerOrderId||result.shopId!==expected.shopId||result.afterSaleId!==expected.afterSaleId)throw unavailable();
    return result;
  });
  if(new Set(rows.map(row=>row.receiptId)).size!==rows.length)throw unavailable();return rows.sort((a,b)=>a.receiptId-b.receiptId);
}
const mismatch = () => erpConflict('ERP 回调与已授权的供应商记录不一致');

// Item codes can be shared across split lines. Missing row IDs are safe only
// when the code resolves to one row, and each observation can be used once.
function matchLines(orderId:string, claims:ErpItem[], observed:ErpItem[], receipt=false) {
  const seen=new Set<ErpItem>();
  const resolved:ErpItem[]=[];
  if (receipt && claims.length!==observed.length) throw mismatch();
  for (const claim of claims) {
    const matches=observed.filter(row=>row.code===claim.code &&
      (!claim.externalRowId || row.externalRowId===claim.externalRowId));
    const item=matches[0];
    if (matches.length!==1 || seen.has(item) || (item.sourceOrderId && item.sourceOrderId!==orderId)
      || (receipt ? item.quantity!==claim.quantity : item.quantity<claim.quantity)) throw mismatch();
    seen.add(item);
    resolved.push({...claim,externalRowId:item.externalRowId});
  }
  return resolved;
}

export class ErpProviderFactsService {
  constructor(private readonly provider:ErpProviderClient){}
  async observe(snapshot:ErpRuntimeSnapshot,input:ErpCallbackInput):Promise<{observedAt:number;confirmedRefundNo?:boolean;orders?:ErpObservedOrder[];stocks?:ErpObservedStock[];returns?:ErpObservedReturn[]}>{
    const credentials={...snapshot.config,accessToken:snapshot.accessToken},observedAt=now();
    if(input.kind==='stock'){
      if (input.items.some(item=>item.shopId!==snapshot.config.defaultShopId)) throw mismatch();
      erpBinding(snapshot.connection,snapshot.config.defaultShopId,0,0);
      const codes=[...new Set(input.items.map(item=>item.code))],stocks:ErpObservedStock[]=[];
      for(let offset=0;offset<codes.length;offset+=100){const selected=codes.slice(offset,offset+100);
        stocks.push(...projectErpStocks(await this.provider.query('inventory',credentials,{sku_ids:selected.join(','),page_index:1,page_size:100,has_lock_qty:true},now()),selected,snapshot.config.defaultShopId,credentials.appKey));}
      return {observedAt,stocks};
    }
    const allowed=new Set(snapshot.connection.bindings.map(binding=>binding.providerShopId));
    if ((input.kind==='refund-receive' && !allowed.has(input.shopId))
      || (input.kind!=='cancel' && input.items.some(item=>item.sourceOrderId && item.sourceOrderId!==input.orderId)))
      throw mismatch();
    const orders=projectErpOrders(await this.provider.query('order',credentials,{so_ids:[input.orderId],page_index:1,page_size:100},now()),input.orderId,credentials.appKey);
    // The complete page goes into the observation. A single foreign sibling
    // must reject the page, even when the claimed order itself belongs here.
    if (orders.some(row=>!allowed.has(row.shopId) || row.items.some(item=>item.sourceOrderId && item.sourceOrderId!==input.orderId)))
      throw mismatch();
    if (input.kind==='cancel') {
      // Cancellation identifies only so_id. Even in a single authorized shop,
      // a split order has no unambiguous target in this callback.
      if (orders.length!==1) throw mismatch();
      return {observedAt,orders};
    }
    const order=orders.find(row=>row.providerOrderId===input.providerOrderId);
    if (!order) throw mismatch();
    const resolved=matchLines(input.orderId,input.items,order.items);
    if(input.kind==='refund-receive'){
      if (order.shopId!==input.shopId) throw mismatch();
      const page=await this.provider.query('received',credentials,{as_ids:[input.afterSaleId],o_ids:[input.providerOrderId],so_ids:[input.orderId],shop_id:String(input.shopId),page_index:1,page_size:50},now());
      const returns=projectErpReturns(page,input,credentials.appKey);
      // A callback has no warehouse receipt ID. Never join quantities across
      // several receipts or infer which of several matching receipts was meant.
      if (returns.length!==1) throw mismatch();
      matchLines(input.orderId,resolved,returns[0].items,true);
      // A missing external number can support an observation only. A local
      // claim requires the warehouse itself to echo the refund identity.
      const confirmedRefundNo=erpObject(boundedRows(page.datas,50)[0]).outer_as_id===input.refundNo;
      return {observedAt,orders,returns,confirmedRefundNo};
    }
    if (input.logisticsId!==order.logisticsId || input.logisticsCode!==order.logisticsCode
      || input.logisticsCompany!==order.logisticsCompany) throw mismatch();
    return {observedAt,orders};
  }
}
