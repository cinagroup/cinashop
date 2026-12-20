import { createHash } from 'node:crypto';
import { parseLevelActivationJson } from '@/services/admin/AdminLevelActivationInput';

const maximum = 32 * 1024;
const invalid = () => new Error('dada_order_response_invalid');

function object(value:unknown):Record<string,unknown> {
  if (!value || typeof value!=='object' || Array.isArray(value)) throw invalid();
  return value as Record<string,unknown>;
}

// The document uses Double for cancellation and BigDecimal for the order
// query. Preserve the original decimal token, including fractions that would
// round to a different value if converted to binary floating point first.
function exactNumbers(raw:string):Record<string,unknown> {
  return object(JSON.parse(raw.replace(/"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/gu,
    token=>token.startsWith('"')?token:JSON.stringify(token))));
}

function amount(value:unknown):string|null {
  if(value==null)return null;
  if(typeof value!=='string' || !/^(?:0|[1-9]\d{0,5})(?:\.\d{1,2}0*)?$/u.test(value)) throw invalid();
  const [units,fraction='']=value.split('.');
  return units+'.'+fraction.padEnd(2,'0').slice(0,2);
}

export async function readDadaOrderResponse(response:Response, operation:'query'|'cancel') {
  const size=response.headers.get('content-length');
  if(!response.ok || response.redirected || !response.body ||
    (size!==null && (!/^\d+$/u.test(size) || Number(size)>maximum))) throw invalid();
  const reader=response.body.getReader(), decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
  let raw='',total=0;
  try {
    for (;;) {
      const chunk=await reader.read();
      if(chunk.done)break;
      total+=chunk.value.byteLength;
      if(total>maximum)throw invalid();
      raw+=decoder.decode(chunk.value,{stream:true});
    }
    raw+=decoder.decode();
  } finally {await reader.cancel().catch(()=>{});}
  const body=object(parseLevelActivationJson(raw));
  const exact=exactNumbers(raw);
  if(body.status!=='success' || exact.code!=='0' ||
    (exact.errorCode!==undefined && exact.errorCode!=='0'))throw invalid();
  const result=object(body.result), tokens=object(exact.result);
  for(const key of ['statusCode','order_status','status','update_time','repeat_reason_type','cancel_from']){
    const value=result[key];
    if(typeof value==='number' && (!Number.isSafeInteger(value) || String(value)!==tokens[key]))throw invalid();
  }
  const chargeField=operation==='query'?'deductFee':'deduct_fee';
  if(Object.hasOwn(result,operation==='query'?'deduct_fee':'deductFee'))throw invalid();
  return { result, fee:amount(tokens[chargeField]), digest:createHash('sha256').update(raw).digest('hex') };
}

/** Require an actual provider echo. Conflicting old/new aliases cannot
 * independently select different orders, riders or terminal statuses. */
export function dadaOrderDetail(data:Record<string,unknown>,orderId:string) {
  const ids=['orderId','order_id','origin_id'].filter(key=>Object.hasOwn(data,key));
  if(!ids.length || ids.some(key=>data[key]!==orderId))throw Error('dada_query_order_mismatch');
  const aliases=(...keys:string[])=>{
    const entries=keys.filter(key=>Object.hasOwn(data,key)).map(key=>data[key]);
    if(entries.some(value=>value!==null && typeof value!=='string' && typeof value!=='number') ||
      entries.some(value=>String(value)!==String(entries[0])))throw invalid();
    return entries[0];
  };
  const status=aliases('statusCode','order_status','status');
  if(typeof status==='string' && !/^(?:[1-9]\d{0,2}|1000)$/u.test(status))throw invalid();
  if((String(status)==='5' && data.finishTime!=null && data.finishTime!=='') ||
     (String(status)==='4' && data.cancelTime!=null && data.cancelTime!==''))throw invalid();
  const uncollected=data.fetchTime==='' && data.finishTime==='' && data.cancelTime==='';
  if((status===1 || status===2 || status==='1' || status==='2') &&
     ['fetchTime','finishTime','cancelTime'].some(key=>data[key]!=null && data[key]!==''))throw invalid();
  return {
    // Only the current response contract gives the explicit pre-pickup checks.
    cancellable:uncollected && data.orderId===orderId && (data.statusCode===1 || data.statusCode===2),
    fields:{
      order_status:status,update_time:data.update_time,repeat_reason_type:data.repeat_reason_type,
      cancel_from:data.cancel_from,finish_code:aliases('orderFinishCode','finish_code'),
      dm_name:aliases('transporterName','dm_name'),dm_mobile:aliases('transporterPhone','dm_mobile'),
      cancel_reason:data.cancel_reason,
    },
  };
}
